/** Cuántos mensajes de alerta y de corte salen: por cliente y día, y entre todos en 24 horas. Solo los lee el agente. */
import { ErrorMostrable } from "@/errores";

export interface Topes {
  readonly alerta: number;
  readonly corte: number;
  readonly totalAlerta: number;
  readonly totalCorte: number;
  /** Los primeros de alerta de cada cliente salen aunque el total se haya gastado. */
  readonly reserva: number;
}

const MAXIMO = 10_000;
const ENTERO = /^[0-9]{1,5}$/;

function tope(entorno: Readonly<Record<string, string | undefined>>, variable: string, omision: number): number {
  const texto = entorno[variable];
  if (!texto) return omision;
  const valor = ENTERO.test(texto) ? Number(texto) : 0;
  // Sin el valor: lo mal puesto puede ser otra cosa pegada en la variable equivocada.
  if (valor < 1 || valor > MAXIMO) throw new ErrorMostrable(`${variable} debe ser un entero entre 1 y ${MAXIMO}.`);
  return valor;
}

export function leerTopes(entorno: Readonly<Record<string, string | undefined>>): Topes {
  return Object.freeze({
    alerta: tope(entorno, "VIGIA_AVISO_TOPE_ALERTA", 60),
    corte: tope(entorno, "VIGIA_AVISO_TOPE_CORTE", 10),
    totalAlerta: tope(entorno, "VIGIA_AVISO_TOTAL_ALERTA", 300),
    totalCorte: tope(entorno, "VIGIA_AVISO_TOTAL_CORTE", 100),
    reserva: tope(entorno, "VIGIA_AVISO_RESERVA_ALERTA", 5),
  });
}
