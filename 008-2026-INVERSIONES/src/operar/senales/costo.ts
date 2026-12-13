/**
 * El costo de lo que se vende. Es la cuenta de `practico/especie.ts` (`costoPromedio`: el costo con la comisión de compra entre las
 * acciones): el costo promedio se muestra tal cual y el costo de lo vendido es cantidad × costo / acciones, con una sola división
 * al final para que el monto quede exacto cuando se vende todo.
 */
import type { Prisma } from "@prisma/client";
import { costoPromedio } from "@/operar/practico/especie";
import { aDecimal } from "./construir";

type Decimal = Prisma.Decimal;

/** Lo que tiene vivo de la especie: el costo total CON la comisión de compra y cuántas acciones son. */
export interface CostoDeLaPosicion {
  readonly costoConComision: Decimal;
  readonly cantidad: bigint;
}

export interface CostoDeLaOrden {
  readonly promedio: Decimal;
  readonly deLoVendido: Decimal;
}

/** Por qué no hay costo de la orden: son motivos de SIN_DATO de las señales 3 y 4. */
export type MotivoSinCosto = "COSTO" | "CANTIDAD_SOBRE_LO_TENIDO";

/**
 * «COSTO» sin posición, sin acciones o sin costo. «CANTIDAD_SOBRE_LO_TENIDO» si la orden vende más acciones de las que se tienen: el costo
 * de lo vendido saldría mayor que todo lo comprado, una cifra inventada.
 */
export function costoDeLaOrden(costo: CostoDeLaPosicion | null | undefined, cantidadOrden: bigint): CostoDeLaOrden | MotivoSinCosto {
  if (costo === null || costo === undefined) return "COSTO";
  const promedio = costoPromedio(costo.costoConComision, costo.cantidad);
  if (promedio === null) return "COSTO";
  if (cantidadOrden > costo.cantidad) return "CANTIDAD_SOBRE_LO_TENIDO";
  return { promedio, deLoVendido: costo.costoConComision.mul(aDecimal(cantidadOrden)).div(aDecimal(costo.cantidad)) };
}
