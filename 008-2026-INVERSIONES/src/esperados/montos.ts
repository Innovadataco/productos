/**
 * INV-SPEC-18 · F1 (ROJO): stub. Redondeo de montos a centavos, mitad hacia arriba (Prisma.Decimal ROUND_HALF_UP, como src/dividendos/controles.ts).
 * Exacto con Decimal: nunca Number ni Float.
 */
import type { Prisma } from "@prisma/client";

/** A 2 decimales, mitad hacia arriba (0,005 → 0,01; 0,025 → 0,03). */
export function aCentavos(_monto: Prisma.Decimal): Prisma.Decimal {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
