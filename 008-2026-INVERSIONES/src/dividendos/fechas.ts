/**
 * Fechas del panel de dividendos. Puras: todo recibe sus fechas, nada lee el reloj. Los días son `AAAA-MM-DD`.
 * - El día de Colombia de un instante: UTC−5 fijo (no hay horario de verano), la misma aritmética de `fechaEnBogota`.
 * - Sumas de días, meses y años sobre el calendario real: el fin de mes se recorta (31-ene + 1 mes = 28 o 29-feb; 29-feb + 1 año = 28-feb).
 */
import { diasEntre } from "../analisis/dias";
import type { Dia } from "./tipos";

const DESFASE_COT_MS = 5 * 60 * 60 * 1000;
const MS_POR_DIA = 86_400_000;
const FORMATO = /^(\d{4})-(\d{2})-(\d{2})$/;
const MESES_POR_ANIO = 12;

/** Año, mes (1 a 12) y día de un `AAAA-MM-DD` real; RangeError si no lo es. */
function partes(dia: Dia): { readonly anio: number; readonly mes: number; readonly d: number } {
  const m = FORMATO.exec(dia);
  const [anio, mes, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  if (!m || new Date(Date.UTC(anio, mes - 1, d)).toISOString().slice(0, 10) !== dia) throw new RangeError(`Día inválido: «${dia}».`);
  return { anio, mes, d };
}

/** El día de Colombia de un instante. */
export function diaCot(instante: Date): Dia {
  return new Date(instante.getTime() - DESFASE_COT_MS).toISOString().slice(0, 10);
}

/** La medianoche UTC de un día (como las columnas DATE de Prisma). */
export function diaAFecha(dia: Dia): Date {
  const { anio, mes, d } = partes(dia);
  return new Date(Date.UTC(anio, mes - 1, d));
}

/** El día de una fecha a medianoche UTC (una columna DATE). */
export const fechaADia = (fecha: Date): Dia => fecha.toISOString().slice(0, 10);

/** El mismo día `meses` meses después (o antes, si es negativo); si ese mes es más corto, su último día. */
export function sumarMeses(dia: Dia, meses: number): Dia {
  if (!Number.isInteger(meses)) throw new RangeError("Los meses deben ser un entero.");
  const { anio, mes, d } = partes(dia);
  const indice = anio * MESES_POR_ANIO + (mes - 1) + meses;
  const [a, m] = [Math.floor(indice / MESES_POR_ANIO), ((indice % MESES_POR_ANIO) + MESES_POR_ANIO) % MESES_POR_ANIO];
  const ultimo = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(a, m, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** El mismo día `dias` días después (o antes). */
export const sumarDiasDia = (dia: Dia, dias: number): Dia => new Date(diaAFecha(dia).getTime() + dias * MS_POR_DIA).toISOString().slice(0, 10);

/** El mismo día de otro año (la misma época del año); el 29 de febrero cae al 28 donde no hay 29. */
export const mismaEpoca = (dia: Dia, anios: number): Dia => sumarMeses(dia, anios * MESES_POR_ANIO);

/** El mes de un día, `AAAA-MM`. */
export function mesDe(dia: Dia): string {
  partes(dia);
  return dia.slice(0, 7);
}

/** Días calendario de `desde` a `hasta` (negativo si `hasta` es anterior). */
export const diasEntreDias = (desde: Dia, hasta: Dia): number => diasEntre(desde, hasta);
