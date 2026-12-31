/** Las lecturas del gasto. Las sirven también a la web: solo piden columnas que puede leer. */
import type { Transaccion } from "@/db/con-cliente";
import type { CicloCobro } from "./ciclo-cobro";
import { diaUtc, ErrorRespuestaDeGasto, montoDe } from "./transaccion";

export interface CicloGuardado extends CicloCobro {
  /** Incluye el previo. */
  readonly totalMicroUsd: number;
  /** `null`: no registrado. No es lo mismo que cero. */
  readonly previoMicroUsd: number | null;
}

export function cicloDeFila(fila: Record<string, unknown>): CicloGuardado {
  const { inicio, fin, total_micro, previo_micro } = fila;
  if (!(inicio instanceof Date) || !(fin instanceof Date)) throw new ErrorRespuestaDeGasto();
  return Object.freeze({
    inicio,
    fin,
    totalMicroUsd: montoDe(total_micro),
    previoMicroUsd: previo_micro === null ? null : montoDe(previo_micro),
  });
}

export async function ultimoCiclo(tx: Transaccion): Promise<CicloGuardado | null> {
  const [fila] = await tx.$queryRaw<Array<Record<string, unknown>>>`
    SELECT inicio, fin, total_micro, previo_micro FROM gasto_ciclo
    WHERE servicio = 'x' ORDER BY inicio DESC LIMIT 1`;
  return fila ? cicloDeFila(fila) : null;
}

/** La misma regla que aplica el disparador al nacer un ciclo; aquí, para mostrar uno que aún no existe. */
export async function hayPrevioRegistradoAntes(tx: Transaccion, inicio: Date): Promise<boolean> {
  const [fila] = await tx.$queryRaw<Array<{ registrado: unknown }>>`
    SELECT EXISTS (SELECT 1 FROM gasto_ciclo WHERE servicio = 'x' AND previo_micro IS NOT NULL
      AND inicio < ${inicio.toISOString()}::text::timestamptz) AS registrado`;
  if (typeof fila?.registrado !== "boolean") throw new ErrorRespuestaDeGasto();
  return fila.registrado;
}

/** Peor caso de lo dudoso y de las reservas abiertas ese día UTC. */
export async function dudosoDe(tx: Transaccion, ahora: Date): Promise<number> {
  const [fila] = await tx.$queryRaw<Array<{ total: unknown }>>`
    SELECT coalesce(sum(peor_micro), 0)::bigint AS total FROM gasto_reserva
    WHERE servicio = 'x' AND dia = ${diaUtc(ahora)}::text::date AND estado IN ('abierta', 'dudosa')`;
  return montoDe(fila?.total);
}
