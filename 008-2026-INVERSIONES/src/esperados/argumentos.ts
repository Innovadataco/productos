/**
 * Argumentos y salida de scripts/recalcular-esperados.ts (INV-SPEC-18 · F3b). Puros y estrictos: lo que no se reconoce sale con 2 sin tocar la base.
 *   [--aplicar]      sin él, ensayo
 * Cada opción una sola vez; nada suelto; ni `--`. La salida lleva SOLO la huella (conteos y código): nunca nemotécnicos, ids ni valores.
 * Salida: 0 bien · 1 error (con codigo=<CODIGO>) · 2 uso.
 */
import { leerConParseArgs } from "../cli/opciones";
import { huellaDeFallo } from "./errores";
import type { ResultadoRecalculo } from "./recalcular";

export const USO_RECALCULAR_ESPERADOS = [
  "Uso: npx tsx scripts/recalcular-esperados.ts [--aplicar]",
  "  Recalcula los movimientos esperados (dividendos) de todas las especies con decreto. Sin --aplicar es ensayo: dice qué haría y no escribe nada.",
  "  Imprime solo la huella (origen=cli, conteos y el código del resultado): nunca nemotécnicos, ids ni valores.",
  "  Salida: 0 bien · 1 error (con codigo=<CODIGO>) · 2 uso.",
].join("\n");

export type ArgumentosRecalculo = { readonly ok: true; readonly aplicar: boolean } | { readonly ok: false };

const OPCIONES = { aplicar: { type: "boolean" } } as const;

export function leerArgumentosRecalculo(argv: readonly string[]): ArgumentosRecalculo {
  const r = leerConParseArgs(argv, OPCIONES);
  if (r === null || r.repetidas.length > 0) return { ok: false };
  return { ok: true, aplicar: r.valores.aplicar === true };
}

export interface SalidaRecalculo {
  readonly codigoSalida: 0 | 1 | 2;
  /** Por stdout. */
  readonly lineas: readonly string[];
  /** Por stderr. */
  readonly errores: readonly string[];
}

export const salidaUso = (): SalidaRecalculo => ({ codigoSalida: 2, lineas: [], errores: [USO_RECALCULAR_ESPERADOS] });

/** El éxito: la huella y, solo con conteos, qué hizo (--aplicar) o qué haría (ensayo). */
export function salidaExito(r: ResultadoRecalculo, aplicar: boolean): SalidaRecalculo {
  const { nuevos, versiones, anulados } = r.conteos;
  const cambios = nuevos + versiones + anulados;
  const detalle = aplicar
    ? `Escritas ${r.escritas} versiones de esperados.`
    : `Ensayo: no se escribió nada. Con --aplicar se escribirían ${cambios} versiones de esperados.`;
  return { codigoSalida: 0, lineas: [r.huella, detalle], errores: [] };
}

/** El fallo: la huella con el código (sin el mensaje del error, que puede traer la base, valores o ids) y la salida 1. */
export const salidaFallo = (error: unknown): SalidaRecalculo => ({
  codigoSalida: 1, lineas: [], errores: [huellaDeFallo("cli", error), "No se pudo confirmar si se escribió algo: revíselo antes de repetir."],
});
