/**
 * Aviso de series atrasadas (PR 1 de las series en el servicio): desde qué día una serie cuenta como atrasada, dado el
 * `hasta` de su último valor vigente. Pura (solo el catálogo y las fechas del plan): la usa la huella `series` del
 * servicio de precios (src/servicio-precios/huella-series.ts) para que el vigía avise sin leer la base.
 * - Series de vigencia diaria o por tramos (TRM, TPM, IBR): `hasta` + el umbral del catálogo (`umbralFrescuraDias`). Es
 *   el mismo criterio de frescura() (`dias >= umbral` es ATRASADA): el candado está en
 *   tests/unit/datos-oficiales/series-aviso.test.ts.
 * - Series mensuales (IPC): el DANE publica hacia el día 10 del mes siguiente al cierre; el aviso sale el día
 *   DIA_AVISO_IPC del mes `mes(hasta) + 2` (hasta 2026-11-30 → 2027-01-12). Cruza el año.
 * - Sin datos (`hasta` null): ya, la época.
 * Las fechas son de negocio (medianoche UTC); la huella las pasa a las 00:00 de Colombia. Nunca lee ni imprime valores.
 */
import { CATALOGO, type SerieCatalogo } from "../catalogo";
import { sumarDias } from "../../plan/fechas";

/** El día del mes `mes(hasta) + 2` desde el que el IPC mensual cuenta como atrasado. */
export const DIA_AVISO_IPC = 12;
/** «Ya»: lo que se devuelve cuando la serie no tiene ningún dato. */
const EPOCA = 0;

function serieDe(codigo: string, catalogo: readonly SerieCatalogo[]): SerieCatalogo {
  const serie = catalogo.find((s) => s.codigo === codigo);
  if (!serie) throw new RangeError("aviso: serie desconocida");
  return serie;
}

/** El día `DIA_AVISO_IPC` dos meses después del mes de `hasta` (Date.UTC lleva el desborde de mes al año siguiente). */
const diaAvisoMensual = (hasta: Date): Date => new Date(Date.UTC(hasta.getUTCFullYear(), hasta.getUTCMonth() + 2, DIA_AVISO_IPC));

/** El día (fecha de negocio) desde el cual la serie cuenta como atrasada; la época si no tiene datos. Lanza RangeError ante una serie desconocida. */
export function atrasadaDesde(codigo: string, hasta: Date | null, catalogo: readonly SerieCatalogo[] = CATALOGO): Date {
  const serie = serieDe(codigo, catalogo);
  if (hasta === null) return new Date(EPOCA);
  return serie.vigencia.tipo === "MES" ? diaAvisoMensual(hasta) : sumarDias(hasta, serie.umbralFrescuraDias);
}

/** ¿A `hoy` (fecha de negocio) la serie ya cuenta como atrasada? */
export function estaAtrasada(codigo: string, hasta: Date | null, hoy: Date, catalogo: readonly SerieCatalogo[] = CATALOGO): boolean {
  return hoy.getTime() >= atrasadaDesde(codigo, hasta, catalogo).getTime();
}
