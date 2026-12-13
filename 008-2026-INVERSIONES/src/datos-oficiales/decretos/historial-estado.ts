/**
 * El estado de una versión de un decreto, para el historial de /edicion/decretos (D1). Puro.
 * - Anulada: la versión que anula (P10); siempre se dice así, esté o no retirada después.
 * - Reemplazada: ya hay una versión siguiente (`reemplazadoEn`, que pone la base al retirarla).
 * - Vigente: la última, sin anular.
 */
export type EstadoVersion =
  | { readonly tipo: "VIGENTE" }
  | { readonly tipo: "REEMPLAZADA"; readonly el: Date }
  | { readonly tipo: "ANULADA" };

export function estadoDe(v: { readonly anulada: boolean; readonly reemplazadoEn: Date | null }): EstadoVersion {
  if (v.anulada) return { tipo: "ANULADA" };
  return v.reemplazadoEn === null ? { tipo: "VIGENTE" } : { tipo: "REEMPLAZADA", el: v.reemplazadoEn };
}
