/** Cuántas publicaciones propias puede traer la primera lectura sin pasar de su tope de gasto. */
import { tarifaDe, type CuentaPropia } from "@/x/contador";
import { resolverAjustes, type AjustesX } from "@/x/parametros";
import type { AjustesLectura } from "./tipos";

export function maximoDePrimeraLectura(
  cuenta: CuentaPropia,
  a: AjustesLectura,
  ajustesX: Partial<AjustesX> = {},
): number {
  // La misma tarifa con la que el conector reserva: sin constancia de dueña, la alta.
  const { publicacion } = tarifaDe(`/2/users/${cuenta.id}/tweets`, cuenta, resolverAjustes(ajustesX));
  return Math.min(a.primeraLecturaMaxPropias, Math.floor(a.primeraLecturaTopeMicroUsd / publicacion));
}
