/**
 * INV-SPEC-18 · F3b · El error del recálculo de los esperados y la huella de un fallo. Puro: sin base ni servidor.
 * Un fallo sube SIEMPRE como `ErrorEsperados` con un código en mayúsculas (A-Z, 0-9, _): el mensaje de un error de la base o del cálculo puede traer
 * nemotécnicos, ids o valores, así que nunca se propaga ni se imprime; cualquier otro error se traduce a ERROR_INTERNO.
 */
import { huellaDeRecalculo, type OrigenRecalculo } from "./huella";
import type { ConteosPlan } from "./planificar";

export class ErrorEsperados extends Error {
  constructor(readonly codigo: string) {
    super(codigo);
    this.name = "ErrorEsperados";
  }
}

export const CODIGO_ERROR_INTERNO = "ERROR_INTERNO";
const CODIGO_VALIDO = /^[A-Z][A-Z0-9_]*$/;

/** Los conteos de un fallo: no afirma que se calculó ni que se escribió nada. */
const SIN_CONTEOS: ConteosPlan = { nuevos: 0, versiones: 0, anulados: 0, sinCambios: 0, provisionales: 0, revisar: 0, intactos: 0 };

/** El código con el que se informa un error: el propio de un `ErrorEsperados` bien formado; cualquier otro, ERROR_INTERNO (sin su mensaje). */
export function codigoDeError(error: unknown): string {
  return error instanceof ErrorEsperados && CODIGO_VALIDO.test(error.codigo) ? error.codigo : CODIGO_ERROR_INTERNO;
}

/** `[esperados] origen=… nuevos=0 … codigo=<CODIGO>`: la huella de un recálculo que falló, solo con el código. */
export function huellaDeFallo(origen: OrigenRecalculo, error: unknown): string {
  return huellaDeRecalculo(origen, SIN_CONTEOS, codigoDeError(error));
}

/** Lo que sube de un recálculo: un `ErrorEsperados` se conserva; cualquier otro error se vuelve ERROR_INTERNO, sin su mensaje ni su causa. */
export function comoErrorEsperados(error: unknown): ErrorEsperados {
  return error instanceof ErrorEsperados ? error : new ErrorEsperados(CODIGO_ERROR_INTERNO);
}
