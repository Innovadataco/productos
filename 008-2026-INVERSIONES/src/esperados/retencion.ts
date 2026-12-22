/**
 * INV-SPEC-18 · F1 (ROJO): stub. La retención estimada de un dividendo esperado. NO es la retención legal: es lo que se retuvo en el último pago real de
 * la MISMA especie (bruto − neto del último pago), sin distinguir ordinario de extraordinario. Sin pago real previo: SIN_DATO (nunca un número fijo en
 * el código). Puro: recibe los grupos de cruce.ts (`cruzar`) ya calculados.
 */
import type { Prisma } from "@prisma/client";
import type { FilaCruce } from "../datos-oficiales/decretos/cruce";
import type { MonedaDecreto, RetencionEstimada } from "./tipos";

export interface EntradaRetencion {
  readonly instrumentoId: string;
  readonly monedaDecreto: MonedaDecreto;
  /** La fecha de pago del decreto que se estima: solo cuentan los grupos con fecha de pago ANTERIOR. */
  readonly fechaPago: Date;
  /** Las filas de `cruzar(...)`, de cualquier especie. */
  readonly grupos: readonly FilaCruce[];
  /** AAAA-MM-DD de la fecha de pago de un grupo EN_USD → la TRM oficial de ESE día (para convertir su bruto en dólares). */
  readonly trmPorFechaDePago: ReadonlyMap<string, Prisma.Decimal>;
  /** El parámetro `retencionPorDefectoPct` de la versión vigente (7 = 7 %); null en la v1. */
  readonly retencionPorDefectoPct: Prisma.Decimal | null;
}

export function estimarRetencion(_entrada: EntradaRetencion): RetencionEstimada {
  throw new Error("no implementado: INV-SPEC-18 F2");
}

/** retención = bruto × tasa a centavos (mitad hacia arriba); neto = bruto − retención. SIN_DATO: retención nula y neto = bruto. */
export function aplicarRetencion(_brutoCop: Prisma.Decimal, _retencion: RetencionEstimada): { readonly retencionCop: Prisma.Decimal | null; readonly netoCop: Prisma.Decimal } {
  throw new Error("no implementado: INV-SPEC-18 F2");
}
