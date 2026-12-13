/**
 * La sensibilidad del precio de una orden simulada: «a $ X recibe (o paga) Y», con la comisión real de cada precio. Una
 * llamada al motor (`simularOperacion`, puro y barato) por precio: −2 %, −1 %, el límite, +1 % y +2 %. El precio es un dato
 * de la tabla, no una indicación. Cada precio va al tick más cercano (el salto de precio inferido de la historia,
 * `src/bolsa/tick.ts`); sin repetidos ni de 0 o menos. La fila del límite usa el precio exacto: es el resultado principal. Puro.
 */
import { Prisma } from "@prisma/client";
import { alTickMasCercano } from "@/bolsa/tick";
import { simularOperacion } from "../simulador/simular";
import type { ContextoSimulacion, EstadoSimulado, OperacionSimulada } from "../simulador/tipos";

type Decimal = Prisma.Decimal;

export const PASOS_PCT = [-2, -1, 0, 1, 2] as const;
export type PasoPct = (typeof PASOS_PCT)[number];
const CIEN = new Prisma.Decimal(100);

export type CalculoPrecio =
  | {
      readonly ok: true;
      readonly valorOrden: Decimal;
      /** La comisión del motor (con tarifa o estimada); null si no hay ni tarifa ni historia. */
      readonly comision: Decimal | null;
      /** Venta: lo que recibe (orden − comisión). Compra: lo que paga (orden + comisión). */
      readonly monto: Decimal;
      /** La compra pasa de la caja (el aviso COMPRA_SUPERA_CAJA del motor). */
      readonly superaCaja: boolean;
    }
  | { readonly ok: false };

export interface FilaPrecio {
  readonly pct: PasoPct;
  readonly precio: Decimal;
  readonly calculo: CalculoPrecio;
}

function calcular(estado: EstadoSimulado, operacion: OperacionSimulada, contexto: ContextoSimulacion, precio: Decimal): CalculoPrecio {
  try {
    const r = simularOperacion(estado, { ...operacion, precioLimite: precio }, contexto);
    if (!r.ok) return { ok: false };
    const s = r.simulacion;
    const comision = s.comision.estado === "SIN_HISTORIA" ? null : s.comision.valor;
    const monto = operacion.lado === "VENDER" ? s.valorOrden.sub(comision ?? 0) : s.valorOrden.add(comision ?? 0);
    return { ok: true, valorOrden: s.valorOrden, comision, monto, superaCaja: s.avisos.some((a) => a.codigo === "COMPRA_SUPERA_CAJA") };
  } catch {
    return { ok: false };
  }
}

export function sensibilidadDePrecio(estado: EstadoSimulado, operacion: OperacionSimulada, contexto: ContextoSimulacion): readonly FilaPrecio[] {
  const limite = operacion.precioLimite;
  const vistos = new Set<string>([limite.toFixed()]);
  const filas: FilaPrecio[] = [];
  for (const pct of PASOS_PCT) {
    if (pct === 0) {
      filas.push({ pct, precio: limite, calculo: calcular(estado, operacion, contexto, limite) });
      continue;
    }
    const precio = alTickMasCercano(limite.mul(CIEN.add(pct)).div(CIEN));
    if (!precio.gt(0) || vistos.has(precio.toFixed())) continue;
    vistos.add(precio.toFixed());
    filas.push({ pct, precio, calculo: calcular(estado, operacion, contexto, precio) });
  }
  return filas;
}
