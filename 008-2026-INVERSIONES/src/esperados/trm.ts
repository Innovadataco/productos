/**
 * INV-SPEC-18 · F2 · La conversión de un decreto en USD a pesos, SOLO para los movimientos esperados, con la TRM oficial de la fecha de pago.
 * Puro: recibe la TRM ya leída (series/leer.ts: valorVigenteEn o ultimoValor). Sin la TRM de ese día el monto es PROVISIONAL, y sin ninguna TRM
 * no hay monto en pesos: no se inventa una tasa.
 */
import type { Prisma } from "@prisma/client";
import { aCentavos, multiplicar } from "./montos";
import type { MonedaDecreto, TrmLeida } from "./tipos";

/** AAAA-MM-DD de una fecha de negocio (medianoche UTC): la llave de las TRM por día. Vive en precios/horario.ts; aquí solo se reexporta para el módulo. */
export { diaIso } from "../precios/horario";

/** El día de la TRM que se lee: la fecha de pago, o hoy si la fecha de pago aún no llega (la última TRM que ya empezó). */
export function fechaDeLecturaTrm(fechaPago: Date, hoy: Date): Date {
  return new Date(Math.min(fechaPago.getTime(), hoy.getTime()));
}

export interface ConversionTrm {
  /** En pesos, a centavos. null si es USD y no hay ninguna TRM. */
  readonly brutoCop: Prisma.Decimal | null;
  readonly trmValor: Prisma.Decimal | null;
  readonly trmDesde: Date | null;
  readonly provisional: boolean;
}

/** COP: sin TRM y no provisional (se ignora la TRM que llegue). USD: con la TRM del día, definitivo; con otra anterior, provisional; sin ninguna, bruto nulo y provisional. */
export function convertirConTrm(bruto: Prisma.Decimal, moneda: MonedaDecreto, trm: TrmLeida | null): ConversionTrm {
  if (moneda === "COP") return { brutoCop: aCentavos(bruto), trmValor: null, trmDesde: null, provisional: false };
  if (trm === null) return { brutoCop: null, trmValor: null, trmDesde: null, provisional: true };
  return { brutoCop: aCentavos(multiplicar(bruto, trm.valor)), trmValor: trm.valor, trmDesde: new Date(trm.desde.getTime()), provisional: !trm.esDelDia };
}
