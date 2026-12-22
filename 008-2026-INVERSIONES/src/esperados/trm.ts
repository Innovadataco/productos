/**
 * INV-SPEC-18 · F1 (ROJO): stub. La conversión de un decreto en USD a pesos, SOLO para los movimientos esperados, con la TRM oficial de la fecha de
 * pago. Puro: recibe la TRM ya leída (series/leer.ts: valorVigenteEn o ultimoValor).
 */
import type { Prisma } from "@prisma/client";
import type { MonedaDecreto, TrmLeida } from "./tipos";

/** El día de la TRM que se lee: la fecha de pago, o hoy si la fecha de pago aún no llega (la última TRM que ya empezó). */
export function fechaDeLecturaTrm(_fechaPago: Date, _hoy: Date): Date {
  throw new Error("no implementado: INV-SPEC-18 F2");
}

export interface ConversionTrm {
  /** En pesos, a centavos. null si es USD y no hay ninguna TRM. */
  readonly brutoCop: Prisma.Decimal | null;
  readonly trmValor: Prisma.Decimal | null;
  readonly trmDesde: Date | null;
  readonly provisional: boolean;
}

/** COP: sin TRM y no provisional (se ignora la TRM que llegue). USD: con la TRM del día, definitivo; con otra anterior, provisional; sin ninguna, bruto nulo y provisional. */
export function convertirConTrm(_bruto: Prisma.Decimal, _moneda: MonedaDecreto, _trm: TrmLeida | null): ConversionTrm {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
