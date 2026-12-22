/**
 * INV-SPEC-18 · F2 · La retención estimada de un dividendo esperado. NO es la retención legal: es lo que se retuvo en el último pago real de
 * la MISMA especie (bruto − neto del último pago), sin distinguir ordinario de extraordinario. Puro: recibe los grupos de cruce.ts (`cruzar`).
 *
 * - El último pago es el de fecha de pago mayor, anterior a la del decreto que se estima, entre los grupos de la especie con el estado que
 *   trae el neto en la moneda del decreto: RECIBIDO (pesos) o EN_USD (dólares, que se pasan a pesos con la TRM de ESE día).
 * - Si ese último pago no sirve (tasa fuera de [0, 1), bruto sin valor, neto ausente o USD sin la TRM de su día) NO se salta al anterior: la
 *   regla es «el último». Manda el parámetro `retencionPorDefectoPct` si está informado (POR_DEFECTO) y, si no, SIN_DATO.
 * - Nunca hay un porcentaje fijo en el código.
 */
import { Prisma } from "@prisma/client";
import type { EstadoCruce, FilaCruce } from "../datos-oficiales/decretos/cruce";
import { aCentavos, aTasa, dividir, multiplicar, restar } from "./montos";
import { diaIso } from "./trm";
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

/** El estado del grupo que trae un neto comparable, según la moneda del decreto estimado. */
const ESTADO_DE_REFERENCIA: Readonly<Record<MonedaDecreto, EstadoCruce>> = { COP: "RECIBIDO", USD: "EN_USD" };

const SIN_DATO: RetencionEstimada = { origen: "SIN_DATO", tasa: null, base: null };
const CIEN = new Prisma.Decimal(100);

/**
 * El grupo de referencia: de la especie, del estado de la moneda, con pago anterior Y con un pago real (netoRecibido): un grupo EN_USD sin pagos
 * (el cruce lo marca EN_USD aunque nada se haya pagado) no es un pago y no puede tapar al último pago real. El de fecha de pago mayor.
 */
function ultimoPagoAnterior(entrada: EntradaRetencion): FilaCruce | null {
  const estado = ESTADO_DE_REFERENCIA[entrada.monedaDecreto];
  return entrada.grupos
    .filter((g) => g.instrumentoId === entrada.instrumentoId && g.estado === estado && g.netoRecibido !== null && g.fechaPago.getTime() < entrada.fechaPago.getTime())
    .reduce<FilaCruce | null>((ultimo, g) => (ultimo === null || g.fechaPago.getTime() > ultimo.fechaPago.getTime() ? g : ultimo), null);
}

/** El bruto del grupo en pesos: el esperado (COP) o los dólares × la TRM de su día (USD). null si no se puede medir. */
function brutoEnPesos(g: FilaCruce, trmPorFecha: ReadonlyMap<string, Prisma.Decimal>): Prisma.Decimal | null {
  if (g.estado !== "EN_USD") return g.brutoEsperado;
  const trm = trmPorFecha.get(diaIso(g.fechaPago));
  if (trm === undefined) return null;
  const dolares = g.decretos.reduce<Prisma.Decimal | null>((suma, d) => (suma === null ? d.bruto : suma.add(d.bruto)), null);
  return dolares === null ? null : multiplicar(dolares, trm);
}

/** Una tasa ya redondeada que sigue siendo una retención: en [0, 1) (con 0,99999999999 el redondeo daría 1, que la columna no admite). */
const cabeEnLaColumna = (tasa: Prisma.Decimal): boolean => tasa.gte(0) && tasa.lt(1);

/** La tasa (bruto − neto) / bruto del pago a 10 decimales, o null si no es una retención: bruto ≤ 0, neto ausente, o tasa fuera de [0, 1). */
function tasaDelPago(g: FilaCruce, trmPorFecha: ReadonlyMap<string, Prisma.Decimal>): Prisma.Decimal | null {
  const bruto = brutoEnPesos(g, trmPorFecha);
  const neto = g.netoRecibido;
  if (bruto === null || neto === null || bruto.lte(0)) return null;
  const exacta = dividir(restar(bruto, neto), bruto);
  if (exacta.lt(0)) return null;
  const tasa = aTasa(exacta);
  return cabeEnLaColumna(tasa) ? tasa : null;
}

/** El parámetro por defecto (7 = 7 %), si está informado y cabe en [0, 100): la tasa es pct / 100, a 10 decimales. Sin él, SIN_DATO. */
function tasaPorDefecto(pct: Prisma.Decimal | null): RetencionEstimada {
  if (pct === null || pct.lt(0) || pct.gte(CIEN)) return SIN_DATO;
  const tasa = aTasa(dividir(pct, CIEN));
  return cabeEnLaColumna(tasa) ? { origen: "POR_DEFECTO", tasa, base: null } : SIN_DATO;
}

export function estimarRetencion(entrada: EntradaRetencion): RetencionEstimada {
  const ultimo = ultimoPagoAnterior(entrada);
  const tasa = ultimo === null ? null : tasaDelPago(ultimo, entrada.trmPorFechaDePago);
  if (ultimo === null || tasa === null) return tasaPorDefecto(entrada.retencionPorDefectoPct);
  return { origen: "APRENDIDA", tasa, base: ultimo.estado === "EN_USD" ? "BRUTO_X_TRM_MENOS_NETO" : "BRUTO_MENOS_NETO" };
}

/** retención = bruto × tasa a centavos (mitad hacia arriba); neto = bruto − retención. SIN_DATO: retención nula y neto = bruto. */
export function aplicarRetencion(brutoCop: Prisma.Decimal, estimada: RetencionEstimada): { readonly retencionCop: Prisma.Decimal | null; readonly netoCop: Prisma.Decimal } {
  if (estimada.tasa === null) return { retencionCop: null, netoCop: brutoCop };
  const retencionCop = aCentavos(multiplicar(brutoCop, estimada.tasa));
  return { retencionCop, netoCop: restar(brutoCop, retencionCop) };
}
