/**
 * S-PUNTA · el costo del spread de una orden (D-035, fila «Punta» de la especificación): la punta que escribe Jelk (la compra y la venta que ve en
 * trii, y la hora si la da) y lo que cuesta cruzarla. Puro: no lee nada.
 *
 * Fórmula (especificación v1.6): MEDIO SPREAD POR LADO contra el PRECIO MEDIO.
 *   spread          = venta − compra
 *   medio           = (compra + venta) / 2
 *   spreadPct       = spread / medio × 100
 *   costoPorAccion  = spread / 2                (lo que se paga o se deja de recibir en UNA operación, compra o venta, frente al medio)
 *   costoTotal      = costoPorAccion × cantidad
 * Se reporta APARTE de la comisión: nunca se suma a ella ni entra al equilibrio ni al veredicto. Es la misma fórmula en una compra y en una venta.
 */
import { Prisma } from "@prisma/client";

type Decimal = Prisma.Decimal;
const DOS = new Prisma.Decimal(2);
const CIEN = new Prisma.Decimal(100);

/** La punta escrita por el dueño; ya validada en el borde (src/operar/pantalla/punta.ts). `hora` es «HH:MM» o null. */
export interface Punta {
  readonly compra: Decimal;
  readonly venta: Decimal;
  readonly hora: string | null;
}

export interface CostoDePunta {
  readonly spread: Decimal;
  readonly medio: Decimal;
  /** El spread en % del precio medio (sin redondear). */
  readonly spreadPct: Decimal;
  readonly costoPorAccion: Decimal;
  readonly costoTotal: Decimal;
}

/** La punta con su costo como viaja en el resultado de `calcularTodo` (Decimal a texto): la misma forma, sin copiarla a mano. */
export type PuntaCalculada = { readonly [K in keyof (Punta & CostoDePunta)]: (Punta & CostoDePunta)[K] extends Decimal ? string : (Punta & CostoDePunta)[K] };

/** Una punta que no cumple 0 < compra ≤ venta, o una cantidad negativa, es un defecto de quien llama (el borde ya la rechazó). */
export function costoDePunta(punta: Punta, cantidad: bigint): CostoDePunta {
  if (!punta.compra.gt(0) || punta.venta.lt(punta.compra)) throw new RangeError("Punta inválida: se exige 0 < compra ≤ venta.");
  if (cantidad < 0n) throw new RangeError("La cantidad no puede ser negativa.");
  const spread = punta.venta.sub(punta.compra);
  const medio = punta.compra.add(punta.venta).div(DOS);
  const costoPorAccion = spread.div(DOS);
  return { spread, medio, spreadPct: spread.div(medio).mul(CIEN), costoPorAccion, costoTotal: costoPorAccion.mul(new Prisma.Decimal(cantidad.toString())) };
}
