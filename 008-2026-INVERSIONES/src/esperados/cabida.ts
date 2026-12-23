/**
 * INV-SPEC-18 · F3b · Lo que cabe en las columnas de movimiento_esperado. Puro. La base rechaza un desborde con «numeric field overflow» (o «out of
 * range» en BIGINT) pero REDONDEA en silencio los decimales de más: un monto con más decimales que su columna se guardaría distinto de lo calculado y
 * la segunda corrida lo vería como un cambio. Por eso aquí se rechazan las dos cosas, antes de escribir, con VALOR_FUERA_DE_RANGO (el código nunca
 * repite el valor ni la columna).
 */
import type { Prisma } from "@prisma/client";
import { ErrorEsperados } from "./errores";
import type { Plan } from "./planificar";
import type { Esperado } from "./tipos";

interface Columna {
  readonly enteros: number;
  readonly decimales: number;
}

// NUMERIC(p, s): p − s cifras enteras y s decimales (migración 20261222030000).
const MONTO: Columna = { enteros: 18, decimales: 6 }; // NUMERIC(24,6)
const VALOR_POR_ACCION: Columna = { enteros: 14, decimales: 6 }; // NUMERIC(20,6)
const TASA: Columna = { enteros: 2, decimales: 10 }; // NUMERIC(12,10)
const TRM: Columna = { enteros: 12, decimales: 8 }; // NUMERIC(20,8)

const BIGINT_MIN = -(2n ** 63n);
const BIGINT_MAX = 2n ** 63n - 1n;

function cabe(valor: Prisma.Decimal | null, columna: Columna): boolean {
  if (valor === null) return true;
  if (!valor.isFinite()) return false;
  const [entera = "", fraccion = ""] = valor.abs().toFixed().split(".");
  return entera.replace(/^0+/, "").length <= columna.enteros && fraccion.length <= columna.decimales;
}

/** ¿Todo lo que se guardaría de este esperado cabe en sus columnas? */
export function cabeEnLasColumnas(e: Esperado): boolean {
  return (
    e.cantidad >= BIGINT_MIN && e.cantidad <= BIGINT_MAX &&
    cabe(e.valorPorAccion, VALOR_POR_ACCION) &&
    [e.bruto, e.brutoCop, e.retencionCop, e.netoCop].every((m) => cabe(m, MONTO)) &&
    cabe(e.retencionTasa, TASA) && cabe(e.trmValor, TRM)
  );
}

/** VALOR_FUERA_DE_RANGO si alguna escritura del plan no cabe: sin repetir el valor y antes de tocar la base. */
export function exigirCabidaDelPlan(plan: Plan): void {
  if (!plan.escrituras.every((e) => cabeEnLasColumnas(e.esperado))) throw new ErrorEsperados("VALOR_FUERA_DE_RANGO");
}
