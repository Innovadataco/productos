/**
 * El horizonte de la proyección de /dividendos, por `?h=6m|1a|2a` (enlaces, sin JavaScript de cliente). Un valor desconocido, ausente o raro
 * cae en 1 año; si llegan varios, vale el primero. Puro.
 */
import type { ClaveHorizonte } from "./tipos";

export const HORIZONTES: Readonly<Record<ClaveHorizonte, { readonly meses: number; readonly texto: string }>> = {
  "6m": { meses: 6, texto: "6 meses" },
  "1a": { meses: 12, texto: "1 año" },
  "2a": { meses: 24, texto: "2 años" },
};

export const HORIZONTE_POR_OMISION: ClaveHorizonte = "1a";

export function horizonteDe(valor: unknown): ClaveHorizonte {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return typeof v === "string" && Object.hasOwn(HORIZONTES, v) ? (v as ClaveHorizonte) : HORIZONTE_POR_OMISION;
}
