/**
 * Enviar: las funciones de la base con el rol real del agente, y lo que hace falta sembrar. El paso del tiempo se hace
 * moviendo las horas guardadas, no el reloj. Datos inventados.
 */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { conClienteDeAgente, type Transaccion } from "@/db/con-cliente";
import { A, B, comoAgente, consultar, cruzar, forzar, HUELLA, type Quien, type Roles, SOBRE, uuid } from "./avisos";
import { conectar } from "./conexiones";

export const CANAL = "simulado";

/** Una zona donde ahora es cerca del mediodía: ni el horario ni el día cambian a media prueba. */
const desfase = 12 - new Date().getUTCHours();
// En los nombres Etc/GMT el signo va al revés.
export const ZONA = `Etc/GMT${desfase > 0 ? "-" : "+"}${Math.abs(desfase)}`;

export interface Topes {
  readonly alerta: number;
  readonly corte: number;
  readonly totalAlerta: number;
  readonly totalCorte: number;
  readonly reserva: number;
}
export const TOPES: Topes = { alerta: 60, corte: 10, totalAlerta: 300, totalCorte: 100, reserva: 5 };

export interface Tomado {
  sale: boolean;
  motivo: string | null;
  cambio: boolean;
  envio: string | null;
  intento: number | null;
  tipo: string | null;
  desde: Date | null;
  dice_tope: string | null;
  sobre: unknown;
  llave_version: number | null;
}

/** Vacía lo de enviar y lo que lo alimenta, y deja el canal encendido hace una hora. */
export async function limpiar(roles: Roles): Promise<void> {
  await forzar(roles.arranque,
    ...["mensaje", "envio", "encendido", "cola", "pico", "intento", "solicitud", "destino", "despedida", "aceptacion", "tope"]
      .map((t) => `DELETE FROM aviso_${t}`),
    ...["x_autorizacion", "x_intento", "x_cuenta", "auditoria_cuenta", "auditoria"].map((t) => `DELETE FROM ${t}`),
    "UPDATE usuario SET estado = 'activo'", "UPDATE cliente SET estado = 'activo', baja_en = NULL",
    `INSERT INTO aviso_encendido (canal, en) VALUES ('${CANAL}', now() - interval '1 hour')`);
}

const hace = (cuanto: string) => `clock_timestamp() - interval '${cuanto}'`;

/** Un destino confirmado, sin pasar por el código. */
export async function destino({ cliente, usuario }: Quien, confirmadoHace = "2 hours"): Promise<string> {
  const aceptacion = randomUUID();
  return `INSERT INTO aviso_destino (cliente_id, usuario_id, numero_sobre, llave_version, ultimos, numero_huella,
    aceptacion_id, confirmado_en)
    VALUES ('${cliente}', '${usuario}', ${SOBRE}, 1, '12', ${HUELLA("a")}, '${aceptacion}', ${hace(confirmadoHace)})`;
}

export async function destinosPara(roles: Roles, ...quienes: Quien[]): Promise<void> {
  await forzar(roles.arranque, ...(await Promise.all(quienes.map((q) => destino(q)))));
}

let serie = 500;

/** Un pico y su alerta en la cola. Devuelve el id del aviso, que es también el del pico. */
export async function alerta(
  roles: Roles,
  cliente: string = A.id,
  { abiertoHace = "10 minutes", confirmadaHace = "5 seconds" } = {},
): Promise<string> {
  const id = uuid((serie += 1));
  await forzar(roles.arranque,
    `UPDATE aviso_pico SET cerrado_en = greatest(clock_timestamp(), abierto_en) WHERE cliente_id = '${cliente}' AND cerrado_en IS NULL`,
    `INSERT INTO aviso_pico (id, cliente_id, abierto_en, ultima_alerta_en)
      VALUES ('${id}', '${cliente}', ${hace(abiertoHace)}, ${hace(confirmadaHace)})`,
    `INSERT INTO aviso_cola (id, cliente_id, tipo, pico_id, en)
      VALUES ('${id}', '${cliente}', 'alerta', '${id}', ${hace(abiertoHace)})`);
  return id;
}

export async function corte(roles: Roles, cliente: string = A.id, encoladoHace = "10 minutes"): Promise<string> {
  const id = uuid((serie += 1));
  await forzar(roles.arranque,
    `INSERT INTO aviso_cola (id, cliente_id, tipo, en) VALUES ('${id}', '${cliente}', 'corte', ${hace(encoladoHace)})`);
  return id;
}

/**
 * El reloj de un servidor en máquina virtual puede retroceder unas décimas, y lo que tocaba «ahora mismo» deja de tocar.
 * Lo que toca a menos de medio segundo se da por llegado. No espera las filas que otra transacción tenga tomadas.
 */
const absorberSalto = (roles: Roles) =>
  forzar(roles.arranque, `UPDATE aviso_envio SET proximo_en = proximo_en - interval '1 second' WHERE id IN (
    SELECT id FROM aviso_envio WHERE abs(extract(epoch FROM proximo_en - clock_timestamp())) < 0.5
    FOR UPDATE SKIP LOCKED)`);

const llamar = <T>(roles: Roles, cliente: string, sql: string) =>
  comoAgente(roles, cliente, (tx) => tx.$queryRawUnsafe<T[]>(sql));

export interface Revisada {
  aviso: string;
  tipo: string;
  usuario: string | null;
  motivo: string | null;
}

/** Todo lo que devuelve: las parejas que tocan y las razones que esa llamada escribió. */
export const revisarTodo = async (roles: Roles, cliente: string = A.id, zona = ZONA) => {
  await absorberSalto(roles);
  return llamar<Revisada>(roles, cliente,
    `SELECT aviso::text AS aviso, tipo, usuario::text AS usuario, motivo
     FROM public.vs010_aviso_envio_revisar('${CANAL}', '${zona}')`);
};

/** Solo las parejas que tocan. */
export const revisar = async (roles: Roles, cliente: string = A.id, zona = ZONA) =>
  (await revisarTodo(roles, cliente, zona)).filter((f) => f.motivo === null)
    .map(({ aviso, tipo, usuario }) => ({ aviso, tipo, usuario }));

export async function tomarEn(tx: Transaccion, aviso: string, usuario: string, topes: Partial<Topes> = {},
  zona = ZONA): Promise<Tomado> {
  const t = { ...TOPES, ...topes };
  const filas = await tx.$queryRawUnsafe<Tomado[]>(
    `SELECT sale, motivo, cambio, envio::text AS envio, intento, tipo, desde, dice_tope, sobre, llave_version
     FROM public.vs010_aviso_envio_tomar('${aviso}', '${usuario}', '${CANAL}', '${zona}', ${t.alerta}, ${t.corte},
       ${t.totalAlerta}, ${t.totalCorte}, ${t.reserva})`);
  expect(filas).toHaveLength(1);
  return filas[0]!;
}

export const tomar = async (roles: Roles, quien: Quien, aviso: string, topes: Partial<Topes> = {}, zona = ZONA) => {
  await absorberSalto(roles);
  return comoAgente(roles, quien.cliente, (tx) => tomarEn(tx, aviso, quien.usuario, topes, zona));
};

export type Resultado = "enviado" | "fallo" | "incierto";

export async function cerrar(roles: Roles, cliente: string, t: Tomado, resultado: Resultado,
  definitivo = false): Promise<boolean> {
  const [fila] = await llamar<{ hecho: boolean }>(roles, cliente,
    `SELECT public.vs010_aviso_envio_cerrar('${t.envio}', ${t.intento}, '${resultado}', ${definitivo}) AS hecho`);
  return fila!.hecho;
}

/** Toma y cierra. Falla si no salió. */
export async function enviar(roles: Roles, quien: Quien, aviso: string, resultado: Resultado = "enviado",
  topes: Partial<Topes> = {}): Promise<Tomado> {
  const t = await tomar(roles, quien, aviso, topes);
  expect(t, JSON.stringify(t)).toMatchObject({ sale: true });
  expect(await cerrar(roles, quien.cliente, t, resultado)).toBe(true);
  return t;
}

export interface Envio {
  estado: string;
  motivo: string | null;
  intento: number;
  fallas: number;
  inciertos: number;
  /** Segundos hasta el próximo intento, redondeados a minutos. */
  en_min: number | null;
}

export const envios = (roles: Roles, aviso: string, usuario: string | null) =>
  consultar<Envio>(roles.arranque, `SELECT estado, motivo, intento, fallas, inciertos,
    round(extract(epoch FROM proximo_en - cambiado_en) / 60)::int AS en_min FROM aviso_envio
    WHERE aviso_id = '${aviso}' AND usuario_id IS NOT DISTINCT FROM ${usuario === null ? "NULL::uuid" : `'${usuario}'`}`);

export const envio = async (roles: Roles, aviso: string, usuario: string | null) => (await envios(roles, aviso, usuario))[0];

/** Como si hubiera pasado ese tiempo para lo guardado de enviar. */
export const pasar = (roles: Roles, cuanto: string) =>
  forzar(roles.arranque,
    `UPDATE aviso_envio SET proximo_en = proximo_en - interval '${cuanto}', cambiado_en = cambiado_en - interval '${cuanto}'`,
    `UPDATE aviso_pico SET ultima_alerta_en = clock_timestamp() - interval '5 seconds' WHERE cerrado_en IS NULL`);

export const retenedor = () => conectar("ARRANQUE");

/** Corre `mientras` con las filas de `sql` tomadas en otra transacción. Devuelve si tuvo que esperarlas. */
export const conFilaTomada = (db: ReturnType<typeof conectar>, sql: string, mientras: () => Promise<unknown>) =>
  cruzar(
    (sostener) => db.$transaction(async (tx) => {
      expect(await tx.$queryRawUnsafe<unknown[]>(sql), sql).not.toHaveLength(0);
      await sostener();
    }, { timeout: 15_000 }),
    mientras,
  );

/** Deja la primera transacción del agente abierta mientras corre `segundo`. */
export const conAgenteAbierto = (roles: Roles, cliente: string, primero: (tx: Transaccion) => Promise<unknown>,
  segundo: () => Promise<unknown>) =>
  cruzar(
    (sostener) => conClienteDeAgente(cliente, async (tx) => {
      await primero(tx);
      await sostener();
    }, roles.agente),
    segundo,
  );

export { A, B };
