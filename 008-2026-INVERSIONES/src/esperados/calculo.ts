/**
 * INV-SPEC-18 · F1 (ROJO): stub. El cálculo de UN movimiento esperado de dividendo: valorPorAccion del decreto vigente × acciones al cierre del día
 * anterior a la ex (`tenenciaAntesDeLaEx` de src/plan/tenencia.ts) − retención estimada, en la fecha de pago. Puro.
 */
import type { Esperado, EntradaCalculo } from "./tipos";

export function calcularEsperado(_entrada: EntradaCalculo): Esperado {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
