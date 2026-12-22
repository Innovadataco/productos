/**
 * INV-SPEC-18 · F1 (ROJO): stub. La huella del recálculo en el log: SOLO conteos y un código. Sin valores, sin nemotécnicos y sin ids.
 * `[esperados] origen=decreto|diario|cli nuevos=N versiones=N anulados=N sin_cambios=N provisionales=N revisar=N codigo=OK|<CODIGO>`
 */
import type { ConteosPlan } from "./planificar";

export type OrigenRecalculo = "decreto" | "diario" | "cli";

/** `codigo` es OK o un código en mayúsculas (A-Z, 0-9, _): nunca un mensaje libre (RangeError). */
export function huellaDeRecalculo(_origen: OrigenRecalculo, _conteos: ConteosPlan, _codigo: string): string {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
