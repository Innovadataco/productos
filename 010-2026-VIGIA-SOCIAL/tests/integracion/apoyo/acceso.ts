/**
 * Siembra y llamadas del acceso con llave (PR 1b). Huellas, credenciales y claves son bytes al azar: nada es una llave
 * real. El tiempo no se espera: lo vencido se siembra, como migrador, con fechas pasadas.
 */
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { huellaAlAzar, INACTIVIDAD_MAXIMA_MIN, VIDA_MAXIMA_MIN } from "./sesiones";

type Consulta = PrismaClient | Prisma.TransactionClient;

export const RP_ID = "vigia.example";
export const OTRO_RP_ID = "otra.example";
export const bytesAlAzar = (n = 32): Buffer => randomBytes(n);

export type LlaveSembrada = { id: string; credencial: Buffer; identificador: Buffer; clavePublica: Buffer };

export type SiembraDeLlave = {
  usuario: string;
  credencial?: Buffer;
  clavePublica?: Buffer;
  algoritmo?: number;
  contador?: number;
  identificador?: Buffer;
  rpId?: string;
  equipo?: string;
  revocada?: boolean;
};

export async function sembrarLlave(db: Consulta, siembra: SiembraDeLlave): Promise<LlaveSembrada> {
  const { usuario, credencial = bytesAlAzar(), clavePublica = bytesAlAzar(77), algoritmo = -7, contador = 0 } = siembra;
  const { identificador = bytesAlAzar(), rpId = RP_ID, equipo = "celular", revocada = false } = siembra;
  const [fila] = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO llave_acceso (usuario_id, credencial, clave_publica, algoritmo, contador, identificador, rp_id, equipo,
                              sincronizable, revocada_en)
    VALUES (${usuario}::uuid, ${credencial}, ${clavePublica}, ${algoritmo}::int, ${contador}::bigint, ${identificador},
            ${rpId}, ${equipo}, false, CASE WHEN ${revocada} THEN now() END)
    RETURNING id::text AS id`;
  return { id: fila!.id, credencial, identificador, clavePublica };
}

export type SiembraDeEnlace = {
  usuario: string;
  huella?: Buffer;
  /** Hace cuántos minutos se creó. */
  creadoHace?: number;
  dura?: number;
  cierre?: "usado" | "reemplazado" | "revocado" | null;
};

export const DURACION_DE_ENLACE_MIN = 30;

export async function sembrarEnlace(db: Consulta, siembra: SiembraDeEnlace): Promise<{ id: string; huella: Buffer }> {
  const { usuario, huella = huellaAlAzar(), creadoHace = 0, dura = DURACION_DE_ENLACE_MIN, cierre = null } = siembra;
  const hace = creadoHace * 60;
  const vida = dura * 60;
  const [fila] = await db.$queryRaw<Array<{ id: string }>>`
    INSERT INTO enlace_acceso (usuario_id, huella, creado_en, vence_en, cerrado_en, cierre)
    VALUES (${usuario}::uuid, ${huella}, now() - make_interval(secs => ${hace}),
            now() - make_interval(secs => ${hace}) + make_interval(secs => ${vida}),
            CASE WHEN ${cierre}::text IS NOT NULL THEN now() END, ${cierre}::text)
    RETURNING id::text AS id`;
  return { id: fila!.id, huella };
}

export const enMinutos = (minutos: number): Date => new Date(Date.now() + minutos * 60_000);

export type Registro = {
  enlace: Buffer;
  reto: Buffer;
  retoVence: Date;
  credencial: Buffer;
  clavePublica: Buffer;
  algoritmo: number;
  contador: number;
  identificador: Buffer;
  rpId: string;
  equipo: string;
  sincronizable: boolean;
  sesion: Buffer;
  vida: number;
  inactividad: number;
};

export const registroPara = (enlace: Buffer, cambios: Partial<Registro> = {}): Registro => ({
  enlace,
  reto: huellaAlAzar(),
  retoVence: enMinutos(5),
  credencial: bytesAlAzar(),
  clavePublica: bytesAlAzar(77),
  algoritmo: -7,
  contador: 0,
  identificador: bytesAlAzar(),
  rpId: RP_ID,
  equipo: "celular",
  sincronizable: true,
  sesion: huellaAlAzar(),
  vida: VIDA_MAXIMA_MIN,
  inactividad: INACTIVIDAD_MAXIMA_MIN,
  ...cambios,
});

export async function registrar(db: Consulta, r: Registro): Promise<Date> {
  const [fila] = await db.$queryRaw<Array<{ vence: Date }>>`
    SELECT public.vs010_registro_completar(${r.enlace}, ${r.reto}, ${r.retoVence}::timestamptz, ${r.credencial},
      ${r.clavePublica}, ${r.algoritmo}::int, ${r.contador}::bigint, ${r.identificador}, ${r.rpId}, ${r.equipo},
      ${r.sincronizable}, ${r.sesion}, ${r.vida}::int, ${r.inactividad}::int) AS vence`;
  return fila!.vence;
}

export type Entrada = {
  credencial: Buffer;
  rpId: string;
  reto: Buffer;
  retoVence: Date;
  contador: number | null;
  sesion: Buffer;
  vida: number;
  inactividad: number;
};

export const entradaCon = (credencial: Buffer, cambios: Partial<Entrada> = {}): Entrada => ({
  credencial,
  rpId: RP_ID,
  reto: huellaAlAzar(),
  retoVence: enMinutos(5),
  contador: 0,
  sesion: huellaAlAzar(),
  vida: VIDA_MAXIMA_MIN,
  inactividad: INACTIVIDAD_MAXIMA_MIN,
  ...cambios,
});

export async function entrar(db: Consulta, e: Entrada): Promise<Date> {
  const [fila] = await db.$queryRaw<Array<{ vence: Date }>>`
    SELECT public.vs010_entrada_completar(${e.credencial}, ${e.rpId}, ${e.reto}, ${e.retoVence}::timestamptz,
      ${e.contador}::bigint, ${e.sesion}, ${e.vida}::int, ${e.inactividad}::int) AS vence`;
  return fila!.vence;
}

export type Mirado = { identificador: Buffer | null; excluidas: Buffer[] };

export const mirar = (db: Consulta, enlace: Buffer, rpId = RP_ID) =>
  db.$queryRaw<Mirado[]>`SELECT * FROM public.vs010_enlace_mirar(${enlace}, ${rpId})`;

export type LlaveLeida = { clave_publica: Buffer; contador: bigint; identificador: Buffer };

export const leerLlave = (db: Consulta, credencial: Buffer, rpId = RP_ID) =>
  db.$queryRaw<LlaveLeida[]>`SELECT * FROM public.vs010_llave_leer(${credencial}, ${rpId})`;

export async function anotar(
  db: Consulta,
  operacion: string,
  motivo: string,
  credencial: Buffer | null,
  enlace: Buffer | null,
): Promise<boolean> {
  const [fila] = await db.$queryRaw<Array<{ hecho: boolean }>>`
    SELECT public.vs010_intento_anotar(${operacion}, ${motivo}, ${credencial}::bytea, ${enlace}::bytea) AS hecho`;
  return fila!.hecho;
}

export async function crearEnlace(db: Consulta, usuario: string, huella: Buffer, actor: string | null): Promise<Date> {
  const [fila] = await db.$queryRaw<Array<{ vence: Date }>>`
    SELECT public.vs010_enlace_crear(${usuario}::uuid, ${huella}, ${actor}::uuid) AS vence`;
  return fila!.vence;
}

export type Revocado = { llaves: number; enlaces: number; sesiones: number };

export async function revocar(db: Consulta, usuario: string, llave: string | null, actor: string | null): Promise<Revocado> {
  const filas = await db.$queryRaw<Revocado[]>`
    SELECT * FROM public.vs010_llaves_revocar(${usuario}::uuid, ${llave}::uuid, ${actor}::uuid)`;
  return filas[0]!;
}

export const purgar = async (db: Consulta): Promise<number> => {
  const [fila] = await db.$queryRaw<Array<{ borradas: number }>>`SELECT public.vs010_cuenta_purgar() AS borradas`;
  return fila!.borradas;
};

export const sesionesDeAcceso = (arranque: Consulta) =>
  arranque.$queryRaw<Array<{ usuario: string; llave: string | null; huella: Buffer; cerrada: Date | null }>>`
    SELECT usuario_id::text AS usuario, llave_id::text AS llave, huella, cerrada_en AS cerrada FROM sesion ORDER BY creada_en, id`;

export type Cuenta = { usuario: string; actor: string | null; llave: string | null; enlace: string | null; accion: string };

export const auditoriaDeCuenta = (arranque: Consulta) =>
  arranque.$queryRaw<Cuenta[]>`
    SELECT usuario_id::text AS usuario, actor_id::text AS actor, llave_id::text AS llave, enlace_id::text AS enlace, accion
    FROM auditoria_cuenta ORDER BY en, accion`;

/** Todo lo que una operación podría dejar a medias, para exigir que un rechazo no cambie nada. */
export async function fotoDelAcceso(arranque: Consulta): Promise<string> {
  const [fila] = await arranque.$queryRaw<Array<{ foto: string }>>`
    SELECT concat_ws(E'\n',
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM llave_acceso AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM enlace_acceso AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM reto_gastado AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM sesion AS t),
      (SELECT string_agg(t::text, ';' ORDER BY t::text) FROM auditoria_cuenta AS t)) AS foto`;
  return fila!.foto;
}
