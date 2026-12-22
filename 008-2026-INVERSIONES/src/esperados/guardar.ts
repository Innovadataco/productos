/**
 * INV-SPEC-18 · F3a (STUB, ROJO) · escritura del plan de `planificar` en `movimiento_esperado`. Lanza «no implementado» hasta la F3b (verde).
 * Contrato que fijan las pruebas (tests/integracion/esperados-ida-vuelta.test.ts):
 *  - Una sola transacción para todo el plan: o entra todo o no entra nada.
 *  - Por cada escritura: si retira una versión, la marca (reemplazadoEn, que pone la base) y debe contar 1; luego inserta la versión nueva.
 *  - Sin escrituras no toca la base y dice `escritas: 0`.
 *  - Un valor que no cabe en la columna (monto, cantidad) es `ErrorEsperados` con código VALOR_FUERA_DE_RANGO, sin repetir el valor, y no deja nada escrito.
 */
import type { PrismaClient } from "@prisma/client";
import type { Plan } from "./planificar";

export interface ResultadoGuardarPlan {
  /** Versiones insertadas (nuevas, versiones siguientes y anuladas). */
  readonly escritas: number;
}

export async function guardarPlan(_db: PrismaClient, _plan: Plan): Promise<ResultadoGuardarPlan> {
  throw new Error("no implementado: INV-SPEC-18 F3");
}
