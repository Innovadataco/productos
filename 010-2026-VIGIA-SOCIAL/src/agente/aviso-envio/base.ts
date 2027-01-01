/** Las funciones de la base con las que se envía. El agente no tiene tablas: solo esto, sobre su cliente activo. */
import type { Transaccion } from "@/db/con-cliente";
import type { Respuesta } from "./canal";
import type { DiceTope } from "./textos";
import type { Topes } from "./topes";

export interface Pareja {
  readonly aviso: string;
  readonly usuario: string;
}

export interface Revisada {
  readonly aviso: string;
  readonly usuario: string | null;
  /** Nulo: la pareja toca. Con valor: lo que esa llamada acaba de escribir; solo se registra. */
  readonly motivo: string | null;
}

/** Si no sale, solo valen `motivo` y `cambio`. */
export interface Toma {
  readonly sale: boolean;
  readonly motivo: string | null;
  /** El motivo es nuevo. */
  readonly cambio: boolean;
  readonly envio: string;
  readonly intento: number;
  readonly tipo: "alerta" | "corte";
  readonly desde: Date;
  readonly dice_tope: DiceTope;
  readonly sobre: unknown;
  readonly llave_version: number;
}

export interface Resultado {
  readonly resultado: "enviado" | "fallo" | "incierto";
  readonly definitivo: boolean;
}

const COMO_SE_GUARDA = { enviado: "enviado", no_salio: "fallo", no_se_sabe: "incierto" } as const;

export const resultadoDe = (respuesta: Respuesta): Resultado => ({
  resultado: COMO_SE_GUARDA[respuesta.tipo],
  definitivo: respuesta.tipo === "no_salio" && respuesta.definitivo,
});

export async function encender(tx: Transaccion, canal: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_encender(${canal}::text)`;
}

export const revisar = (tx: Transaccion, canal: string, zona: string) => tx.$queryRaw<Revisada[]>`
  SELECT aviso::text AS aviso, tipo, usuario::text AS usuario, motivo
  FROM public.vs010_aviso_envio_revisar(${canal}::text, ${zona}::text)`;

export async function tomar(
  tx: Transaccion,
  { aviso, usuario }: Pareja,
  canal: string,
  zona: string,
  t: Topes,
): Promise<Toma | undefined> {
  const [fila] = await tx.$queryRaw<Toma[]>`
    SELECT sale, motivo, cambio, envio::text AS envio, intento, tipo, desde, dice_tope, sobre, llave_version
    FROM public.vs010_aviso_envio_tomar(${aviso}::uuid, ${usuario}::uuid, ${canal}::text, ${zona}::text,
      ${t.alerta}::integer, ${t.corte}::integer, ${t.totalAlerta}::integer, ${t.totalCorte}::integer,
      ${t.reserva}::integer)`;
  return fila;
}

export interface Envio {
  readonly envio: string;
  readonly intento: number;
}

/** `false`: ya no era ese intento y no se tocó nada. */
export async function cerrar(tx: Transaccion, { envio, intento }: Envio, r: Resultado): Promise<boolean> {
  const [fila] = await tx.$queryRaw<Array<{ cerrado: boolean }>>`
    SELECT public.vs010_aviso_envio_cerrar(${envio}::uuid, ${intento}::integer, ${r.resultado}::text,
      ${r.definitivo}::boolean) AS cerrado`;
  return fila?.cerrado === true;
}

/** En la misma transacción que `tomar`. */
export async function noAbre(tx: Transaccion, { envio, intento }: Envio): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_envio_no_abre(${envio}::uuid, ${intento}::integer)`;
}

export async function sinLlave(tx: Transaccion, canal: string): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_envio_sin_llave(${canal}::text)`;
}

/** Nulo: no toca. */
export async function tomarDespedida(tx: Transaccion, id: string): Promise<number | null> {
  const [fila] = await tx.$queryRaw<Array<{ intento: number | null }>>`
    SELECT public.vs010_aviso_despedida_tomar(${id}::uuid) AS intento`;
  return fila?.intento ?? null;
}

export async function resultadoDeDespedida(
  tx: Transaccion,
  { id, intento }: Readonly<{ id: string; intento: number }>,
  r: Resultado,
): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_despedida_resultado(${id}::uuid, ${intento}::integer,
    ${r.resultado}::text, ${r.definitivo}::boolean)`;
}
