/**
 * La huella de los cambios de puntos de una simulación («Explicar con IA»): un sha256 del JSON canónico de los
 * `PuntoCambio` (claves ordenadas, sin espacios, números tal cual). La simulación la entrega con su vista; la pantalla la
 * devuelve al pedir la explicación y el servidor RECALCULA la simulación y compara: si no coincide, la simulación mostrada
 * ya no es la que el servidor calcula («vuelva a simular»). No firma nada ni es un secreto: el servidor no confía en lo
 * que manda el cliente, solo lo compara. Puro.
 */
import { createHash } from "node:crypto";
import type { PuntoCambio } from "@/analisis/puntos/tipos";

function canonico(valor: unknown): string {
  if (valor === null || typeof valor === "boolean" || typeof valor === "string") return JSON.stringify(valor);
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw new TypeError("Número sin forma JSON.");
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (typeof valor === "object") {
    const campos = Object.entries(valor as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonico(v)}`);
    return `{${campos.join(",")}}`;
  }
  throw new TypeError("Valor sin forma JSON canónica.");
}

/** El sha256 (hexadecimal) de los cambios; lanza si no son un arreglo de datos JSON. */
export function huellaCambios(cambios: readonly PuntoCambio[]): string {
  if (!Array.isArray(cambios)) throw new TypeError("Los cambios deben ser un arreglo.");
  return createHash("sha256").update(canonico(cambios), "utf8").digest("hex");
}

