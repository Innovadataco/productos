/** Fechas de la lectura: hasta dónde se mira atrás, cuándo vence el texto y cuánto se recuerda su huella. */
import type { AjustesLectura, FilaPublicacion } from "./tipos";

export const HORA_MS = 3_600_000;
export const DIA_MS = 24 * HORA_MS;

export const diaUtc = (fecha: Date): string => fecha.toISOString().slice(0, 10);

const sumar = (fecha: Date, ms: number): Date => new Date(fecha.getTime() + ms);

export const inicioDeVentana = (ahora: Date, a: AjustesLectura): Date =>
  sumar(ahora, -a.ventanaMencionesDias * DIA_MS);

/** Se cuenta desde la primera lectura: releer no alarga el plazo. */
export const venceEn = (primeraLecturaEn: Date, a: AjustesLectura): Date =>
  sumar(primeraLecturaEn, a.retencionTextoHoras * HORA_MS);

/** La que deja una mención al leerse: un día después de lo que llegue más tarde, salir de la ventana o vencer. */
export function huellaVenceEn(creadaEn: Date, vence: Date, a: AjustesLectura): Date {
  const porVentana = sumar(creadaEn, (a.ventanaMencionesDias + 1) * DIA_MS);
  const porVencimiento = sumar(vence, DIA_MS);
  return porVencimiento > porVentana ? porVencimiento : porVentana;
}

/** Huella al borrar por id. Una propia no vence y la historia podría traerla otra vez: se recuerda más. */
export function huellaDeOlvidoVenceEn(
  fila: Pick<FilaPublicacion, "origen" | "creadaEn" | "venceEn">,
  ahora: Date,
  a: AjustesLectura,
): Date {
  if (fila.origen === "propia" || fila.venceEn === null) return sumar(ahora, a.huellaPropiaBorradaDias * DIA_MS);
  return huellaVenceEn(fila.creadaEn, fila.venceEn, a);
}
