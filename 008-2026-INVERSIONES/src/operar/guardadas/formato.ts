/**
 * D-038 · el número y la fecha de una simulación guardada, como se muestran. Puro: recibe el instante, no lee el reloj.
 * - Número: «SIM-000123», con 6 dígitos y ceros a la izquierda; desde el millón, los dígitos que sean (7 o más).
 * - Fecha (D7): «04-dic-2026 15:26 COT», con el día de 2 dígitos, el mes corto en español y UTC−5 fijo (Colombia no tiene horario de verano).
 */
import type { SimulacionGuardadaInfo } from "./tipos";

const PREFIJO = "SIM-";
const LARGO_MINIMO = 6;
const FORMA_NUMERO = /^SIM-\d{6,}$/;
const DESFASE_COT_MS = 5 * 60 * 60 * 1000;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** «SIM-000123». Lanza si no es un bigint mayor que cero: el número lo da la secuencia de la base y empieza en 1. */
export function numeroSimulacion(n: bigint): string {
  if (typeof n !== "bigint") throw new TypeError("El número de la simulación debe ser un bigint.");
  if (n < 1n) throw new RangeError("El número de la simulación empieza en 1.");
  return `${PREFIJO}${n.toString().padStart(LARGO_MINIMO, "0")}`;
}

/** El número de «SIM-000123», o null si el texto no tiene esa forma exacta (sin ceros de más, sin espacios, mayor que cero). */
export function leerNumero(texto: string): bigint | null {
  if (typeof texto !== "string" || !FORMA_NUMERO.test(texto)) return null;
  const n = BigInt(texto.slice(PREFIJO.length));
  return n >= 1n && numeroSimulacion(n) === texto ? n : null;
}

interface PartesCot {
  readonly anio: string;
  readonly mes: number;
  readonly dia: string;
  readonly hora: string;
  readonly minuto: string;
}

function partesCot(instante: Date): PartesCot {
  if (!(instante instanceof Date)) throw new TypeError("El instante debe ser un Date.");
  const ms = instante.getTime();
  if (Number.isNaN(ms)) throw new RangeError("Instante inválido.");
  const c = new Date(ms - DESFASE_COT_MS);
  const dos = (v: number) => String(v).padStart(2, "0");
  return { anio: String(c.getUTCFullYear()).padStart(4, "0"), mes: c.getUTCMonth(), dia: dos(c.getUTCDate()), hora: dos(c.getUTCHours()), minuto: dos(c.getUTCMinutes()) };
}

/** «04-dic-2026 15:26 COT». */
export function fechaSimulacion(instante: Date): string {
  const p = partesCot(instante);
  return `${p.dia}-${MESES[p.mes]}-${p.anio} ${p.hora}:${p.minuto} COT`;
}

/** ISO con el desfase «-05:00», para `<time dateTime>`: «2026-12-04T15:26:00-05:00» (sin fracciones). */
export function fechaHoraIso(instante: Date): string {
  const p = partesCot(instante);
  const c = new Date(instante.getTime() - DESFASE_COT_MS);
  const mes = String(p.mes + 1).padStart(2, "0");
  const seg = String(c.getUTCSeconds()).padStart(2, "0");
  return `${p.anio}-${mes}-${p.dia}T${p.hora}:${p.minuto}:${seg}-05:00`;
}

/** Lo que la pantalla recibe tras guardar. */
export function infoSimulacion(numero: bigint, creadaEn: Date): SimulacionGuardadaInfo {
  return { numero: numeroSimulacion(numero), fecha: fechaSimulacion(creadaEn), fechaHora: fechaHoraIso(creadaEn) };
}
