/**
 * Sesiones para las pruebas. El tiempo no se espera: una sesión vencida o inactiva se siembra, como migrador, con
 * fechas pasadas. Las huellas son bytes al azar; nada de esto es un token real.
 */
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

type Consulta = PrismaClient | Prisma.TransactionClient;

export const BYTES_DE_HUELLA = 32;
export const huellaAlAzar = (): Buffer => randomBytes(BYTES_DE_HUELLA);

export type Siembra = {
  usuario: string;
  huella?: Buffer;
  cliente?: string | null;
  /** Hace cuántos minutos se creó. */
  creadaHace?: number;
  vida?: number;
  /** Hace cuántos minutos fue el último uso; por omisión, al crearse. */
  usoHace?: number;
  inactividad?: number;
  cerrada?: boolean;
};

export const VIDA_MAXIMA_MIN = 480;
export const INACTIVIDAD_MAXIMA_MIN = 30;
const SEGUNDOS_POR_MINUTO = 60;

export async function sembrarSesion(db: Consulta, siembra: Siembra): Promise<Buffer> {
  const { usuario, huella = huellaAlAzar(), cliente = null, creadaHace = 0, vida = VIDA_MAXIMA_MIN } = siembra;
  const { usoHace = creadaHace, inactividad = INACTIVIDAD_MAXIMA_MIN, cerrada = false } = siembra;
  const [creada, uso, dura] = [creadaHace, usoHace, vida].map((minutos) => minutos * SEGUNDOS_POR_MINUTO);
  await db.$executeRaw`
    INSERT INTO sesion (usuario_id, huella, cliente_activo, creada_en, ultimo_uso, vence_en, inactividad_min, cerrada_en)
    VALUES (${usuario}::uuid, ${huella}, ${cliente}::uuid,
            now() - make_interval(secs => ${creada}), now() - make_interval(secs => ${uso}),
            now() - make_interval(secs => ${creada}) + make_interval(secs => ${dura}),
            ${inactividad}::int, CASE WHEN ${cerrada} THEN now() END)`;
  return huella;
}

export type FilaDeSesion = {
  id: string;
  usuario: string;
  huella: Buffer;
  cliente: string | null;
  creada: Date;
  uso: Date;
  vence: Date;
  cerrada: Date | null;
};

/** Las sesiones guardadas, leídas por el superusuario (la app no puede). */
export const sesionesDe = (arranque: Consulta, usuario: string): Promise<FilaDeSesion[]> =>
  arranque.$queryRaw<FilaDeSesion[]>`
    SELECT id::text AS id, usuario_id::text AS usuario, huella, cliente_activo::text AS cliente, creada_en AS creada,
           ultimo_uso AS uso, vence_en AS vence, cerrada_en AS cerrada
    FROM sesion WHERE usuario_id = ${usuario}::uuid ORDER BY creada_en, id`;

export const huellasDeCuenta = (arranque: Consulta) =>
  arranque.$queryRaw<Array<{ usuario: string; sesion: string | null; accion: string }>>`
    SELECT usuario_id::text AS usuario, sesion_id::text AS sesion, accion FROM auditoria_cuenta ORDER BY en, accion`;

/** La función es interna desde el PR 1b: se llama como migrador, y el usuario tiene que tener sembrada una llave. */
export const abrir = async (
  db: Consulta,
  usuario: string,
  huella: Buffer = huellaAlAzar(),
  vida: number | null = VIDA_MAXIMA_MIN,
  inactividad: number | null = INACTIVIDAD_MAXIMA_MIN,
): Promise<Date> => {
  const [fila] = await db.$queryRaw<Array<{ vence: Date }>>`
    SELECT public.vs010_sesion_abrir(${usuario}::uuid,
      (SELECT id FROM llave_acceso WHERE usuario_id = ${usuario}::uuid LIMIT 1),
      ${huella}, ${vida}::int, ${inactividad}::int) AS vence`;
  return fila!.vence;
};

export type Validacion = { motivo: string | null; usuario: string | null; cliente: string | null; vence: Date | null };

export const validar = (db: Consulta, huella: Buffer) =>
  db.$queryRaw<Validacion[]>`SELECT * FROM public.vs010_sesion_validar(${huella})`;

export const cerrar = async (db: Consulta, huella: Buffer): Promise<boolean> => {
  const [fila] = await db.$queryRaw<Array<{ hecho: boolean }>>`SELECT public.vs010_sesion_cerrar(${huella}) AS hecho`;
  return fila!.hecho;
};

const PAUSA_MS = 20;
const INTENTOS = 200;

/**
 * Para las carreras: espera a que la otra conexión quede esperando un candado o a que termine. Solo observa el estado;
 * no depende de cuánto tarde nada.
 */
export async function hastaBloqueadaOTerminada(
  arranque: PrismaClient,
  rol: string,
  pedido: Promise<unknown>,
): Promise<"bloqueada" | "terminada"> {
  let terminada = false;
  const marcar = (): void => {
    terminada = true;
  };
  void pedido.then(marcar, marcar);
  for (let intento = 0; intento < INTENTOS; intento += 1) {
    if (terminada) return "terminada";
    const [fila] = await arranque.$queryRaw<Array<{ esperando: number }>>`
      SELECT count(*)::int AS esperando FROM pg_stat_activity
      WHERE datname = current_database() AND usename = ${rol} AND wait_event_type = 'Lock'`;
    if (fila!.esperando > 0) return "bloqueada";
    await new Promise((seguir) => setTimeout(seguir, PAUSA_MS));
  }
  throw new Error(`${rol} no se bloqueó ni terminó.`);
}

/** El valor o el error de un pedido, sin dejar un rechazo sin atender mientras otra transacción sigue abierta. */
export const desenlace = <T>(pedido: Promise<T>): Promise<{ valor?: T; error: string }> =>
  pedido.then(
    (valor) => ({ valor, error: "" }),
    (error: unknown) => ({ error: String(error) }),
  );

export const fijar = async (db: Consulta, huella: Buffer, nueva: Buffer | null, cliente: string | null): Promise<boolean> => {
  const [fila] = await db.$queryRaw<Array<{ hecho: boolean }>>`
    SELECT public.vs010_sesion_fijar_cliente(${huella}, ${nueva}, ${cliente}::uuid) AS hecho`;
  return fila!.hecho;
};
