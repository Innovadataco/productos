/**
 * Volatilidad anual de un tramo de la historia propia de UNA especie (hoja de vida, comportamiento por rango). Puro.
 * Es la fórmula del motor (riesgo-comun.ts con una sola columna), no otra:
 * - retornos diarios de PRECIO ajustado (factores − 1, sin dividendos);
 * - covarianza muestral (n − 1) y descomposición de riesgo con peso 1 (riesgo.ts): una columna que no varía vale 0;
 * - anualización A = 12 × ruedasPorMes del tramo, con las ruedas por mes de armarHistoria (historia.ts): ruedas del tramo
 *   sobre los meses (año juliano / 12) entre sus fechas;
 * - redondeo a DECIMALES_METRICA al final.
 * Con el tramo igual a toda la historia da EXACTAMENTE la volatilidad que el motor da a esa especie sola.
 */
import { DIAS_POR_MES } from "../proyecciones/metodo";
import type { Dia, Historia } from "../proyecciones/tipos";
import { redondear } from "./numeros";
import { covarianzaMuestral, descomponerRiesgo } from "./riesgo";

const DIA_MS = 86_400_000;
const MESES_POR_ANIO = 12;
/** Un solo activo: el peso de su única columna. */
const PESOS_UNA_COLUMNA = [1] as const;

/** Ruedas del tramo (de `base` a `fin`) por mes de calendario; 0 si el tramo no abarca días. */
export function ruedasPorMesDe(dias: readonly Dia[], base: number, fin: number): number {
  const meses = (Date.parse(dias[fin]!) - Date.parse(dias[base]!)) / DIA_MS / DIAS_POR_MES;
  return meses > 0 ? (fin - base) / meses : 0;
}

/** `base` y `fin`: índices en `h.dias` (base < fin, con al menos dos retornos). `h`: una sola columna. */
export function volatilidadAnual(h: Historia, base: number, fin: number): number {
  if (h.K !== 1) throw new RangeError("La volatilidad del tramo es de una sola columna.");
  if (!Number.isInteger(base) || !Number.isInteger(fin) || base < 0 || fin > h.T || fin - base < 2) {
    throw new RangeError("El tramo debe estar dentro de la historia y tener al menos dos retornos.");
  }
  const retornos = Array.from({ length: fin - base }, (_, t) => h.factores[base + t]! - 1);
  const factor = MESES_POR_ANIO * ruedasPorMesDe(h.dias, base, fin);
  const d = descomponerRiesgo(covarianzaMuestral([retornos]), PESOS_UNA_COLUMNA, factor);
  return redondear(d.columnas[0]!.volatilidad);
}
