/**
 * Próximos ex-dividendos (fase C, C5b). Puro. Los decretos VIGENTES (sin reemplazo), no anulados y con fecha ex mayor o
 * igual a hoy, por fecha ex, especie, cuota, tipo (el ordinario primero) e id. Lo lee leer.ts; lo muestra C6b.
 * Cada uno con la tenencia de su especie (src/plan/tenencia.ts, por operación) y el bruto ESTIMADO = valor por acción ×
 * esa tenencia (exacto, cruce.ts): si la ex es hoy, la tenencia ya quedó fija al cierre de ayer; si es después, es la de
 * hoy y puede cambiar antes de la ex. La regla ex está por verificar (P12). Con una tenencia negativa (faltan compras
 * cargadas) no se estima nada: null.
 * DIV-USD: los decretos en USD NO entran a `proximos` ni a `pagosPendientes` (son cuentas en pesos, y el dólar no se convierte: no hay TRM
 * inventada). Salen aparte, en `proximosEnUsd` y `pagosPendientesEnUsd`, con otros nombres (`valorPorAccionUsd`, `brutoEstimadoUsd`) para que
 * nadie los sume como pesos sin darse cuenta.
 * Informa; no recomienda comprar ni vender.
 */
import type { Prisma, TipoDividendo } from "@prisma/client";
import { sumarDias } from "../../plan/fechas";
import { tenenciaEn, type MovimientoTenencia } from "../../plan/tenencia";
import { brutoDe, compararTexto, ordenTipo } from "./cruce";
import type { MonedaDecreto } from "./moneda";

export interface DecretoVigente {
  readonly id: string;
  readonly instrumentoId: string;
  readonly nemotecnico: string | null;
  readonly tipo: TipoDividendo;
  readonly cuota: number;
  /** En la moneda de `moneda`: sin convertir. */
  readonly valorPorAccion: Prisma.Decimal;
  readonly moneda: MonedaDecreto;
  readonly fechaAnuncio: Date;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly referenciaOficial: string;
  readonly version: number;
  /** reemplazadoEn nulo. */
  readonly vigente: boolean;
  readonly anulada: boolean;
}

/** Un decreto en PESOS (la moneda no se lleva: es COP). */
export interface Proximo extends Omit<DecretoVigente, "vigente" | "anulada" | "moneda"> {
  readonly tenencia: bigint;
  /** valor × tenencia; null si la tenencia es negativa. ESTIMADO. */
  readonly brutoEstimado: Prisma.Decimal | null;
}

/** Un decreto en USD (DIV-USD): su valor y su bruto están en DÓLARES, sin convertir; ningún campo se llama como uno de pesos. */
export interface ProximoEnUsd extends Omit<DecretoVigente, "vigente" | "anulada" | "moneda" | "valorPorAccion"> {
  readonly moneda: "USD";
  readonly valorPorAccionUsd: Prisma.Decimal;
  readonly tenencia: bigint;
  /** valor × tenencia, en dólares; null si la tenencia es negativa. ESTIMADO. */
  readonly brutoEstimadoUsd: Prisma.Decimal | null;
}

const porProximo = (a: Proximo, b: Proximo): number =>
  a.fechaEx.getTime() - b.fechaEx.getTime() || compararTexto(a.nemotecnico ?? a.instrumentoId, b.nemotecnico ?? b.instrumentoId) ||
  a.cuota - b.cuota || ordenTipo(a.tipo, b.tipo) || compararTexto(a.id, b.id);

const pesos = (d: DecretoVigente): boolean => d.moneda === "COP";
const dolares = (d: DecretoVigente): boolean => d.moneda === "USD";

/** La tenencia que cobra un decreto: la del cierre del día anterior a la ex (o la de hoy, si la ex es futura y aún puede cambiar). */
function tenenciaDelDecreto(d: DecretoVigente, movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): bigint {
  const ayerDeLaEx = sumarDias(d.fechaEx, -1);
  return tenenciaEn(movimientos.get(d.instrumentoId) ?? [], ayerDeLaEx < hoy ? ayerDeLaEx : hoy);
}

/** Un decreto en pesos con la tenencia que lo cobra. */
function conTenencia(decreto: DecretoVigente, movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): Proximo {
  const { vigente: _v, anulada: _a, moneda: _m, ...d } = decreto;
  const tenencia = tenenciaDelDecreto(decreto, movimientos, hoy);
  return { ...d, tenencia, brutoEstimado: tenencia < 0n ? null : brutoDe(d.valorPorAccion, tenencia) };
}

/** Un decreto en USD con la tenencia que lo cobra; el bruto es en dólares (la misma cuenta exacta, sin convertir). */
function conTenenciaEnUsd(d: DecretoVigente, movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): ProximoEnUsd {
  const { vigente: _v, anulada: _a, moneda: _m, valorPorAccion, ...resto } = d;
  const tenencia = tenenciaDelDecreto(d, movimientos, hoy);
  return { ...resto, moneda: "USD", valorPorAccionUsd: valorPorAccion, tenencia, brutoEstimadoUsd: tenencia < 0n ? null : brutoDe(valorPorAccion, tenencia) };
}

const cuentan = (d: DecretoVigente): boolean => d.vigente && !d.anulada;

export function proximos(decretos: readonly DecretoVigente[], movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): Proximo[] {
  return decretos
    .filter((d) => cuentan(d) && pesos(d) && d.fechaEx >= hoy)
    .map((d) => conTenencia(d, movimientos, hoy))
    .sort(porProximo);
}

const porPago = (a: Proximo, b: Proximo): number => a.fechaPago.getTime() - b.fechaPago.getTime() || porProximo(a, b);

const porProximoEnUsd = (a: ProximoEnUsd, b: ProximoEnUsd): number =>
  a.fechaEx.getTime() - b.fechaEx.getTime() || compararTexto(a.nemotecnico ?? a.instrumentoId, b.nemotecnico ?? b.instrumentoId) ||
  a.cuota - b.cuota || ordenTipo(a.tipo, b.tipo) || compararTexto(a.id, b.id);
const porPagoEnUsd = (a: ProximoEnUsd, b: ProximoEnUsd): number => a.fechaPago.getTime() - b.fechaPago.getTime() || porProximoEnUsd(a, b);

/**
 * Los decretos vigentes y no anulados que ya pasaron su fecha ex (ex < hoy) y todavía no llegan a su pago (pago ≥ hoy): dinero por
 * recibir que `proximos` ya no lista. Por fecha de pago, luego como `proximos`. Misma tenencia y mismo bruto ESTIMADO. Informa; no
 * dice si Trii ya acreditó el pago: eso lo cruza src/datos-oficiales/decretos/cruce.ts.
 */
export function pagosPendientes(decretos: readonly DecretoVigente[], movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): Proximo[] {
  return decretos
    .filter((d) => cuentan(d) && pesos(d) && d.fechaEx < hoy && d.fechaPago >= hoy)
    .map((d) => conTenencia(d, movimientos, hoy))
    .sort(porPago);
}

/** Los próximos ex-dividendos que son en USD (DIV-USD): vigentes, no anulados y con ex ≥ hoy; en dólares, sin convertir. */
export function proximosEnUsd(decretos: readonly DecretoVigente[], movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): ProximoEnUsd[] {
  return decretos
    .filter((d) => cuentan(d) && dolares(d) && d.fechaEx >= hoy)
    .map((d) => conTenenciaEnUsd(d, movimientos, hoy))
    .sort(porProximoEnUsd);
}

/** Los pagos pendientes (ex pasada, pago ≥ hoy) de los decretos en USD, en dólares y por fecha de pago. */
export function pagosPendientesEnUsd(decretos: readonly DecretoVigente[], movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>, hoy: Date): ProximoEnUsd[] {
  return decretos
    .filter((d) => cuentan(d) && dolares(d) && d.fechaEx < hoy && d.fechaPago >= hoy)
    .map((d) => conTenenciaEnUsd(d, movimientos, hoy))
    .sort(porPagoEnUsd);
}
