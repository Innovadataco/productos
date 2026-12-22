/**
 * INV-SPEC-18 · F1 (ROJO): stub. Los textos de los movimientos esperados. Solo informan, sin dar acciones ni juicios, y nunca llaman
 * «retención legal» a la retención estimada. Vacíos hasta la F2.
 */
export const TITULO_SECCION = "";
export const RETENCION_POR_CONFIRMAR = "";
export const RETENCION_ESTIMADA_NOTA = "";
export const PROVISIONAL_SIN_TRM = "";

export function etiquetaProvisional(_trmDesde: Date): string {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
