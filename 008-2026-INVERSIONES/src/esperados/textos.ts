/**
 * INV-SPEC-18 · F2 · Los textos de los movimientos esperados. Solo informan, sin dar acciones ni juicios, y nunca llaman
 * «retención legal» a la retención estimada: es lo que se descontó en el último pago real de la misma especie.
 */
import { diaIso } from "./trm";

export const TITULO_SECCION = "Esperado · estimado · no es caja";
export const RETENCION_POR_CONFIRMAR = "retención por confirmar";
/** El signo menos es el matemático (U+2212), como en el resto de la pantalla. */
export const RETENCION_ESTIMADA_NOTA = "retención estimada (bruto \u2212 neto del último pago)";
export const PROVISIONAL_SIN_TRM = "provisional: sin TRM oficial";

/** La TRM usada no es la del día de pago: dice de qué día es. */
export function etiquetaProvisional(trmDesde: Date): string {
  return `provisional: TRM del ${diaIso(trmDesde)}`;
}
