/**
 * S3 · fecha ex y efecto del dividendo en una operación simulada. Puro y en Decimal. «El sistema calcula, la IA opina»
 * (D-035): informa; no recomienda comprar ni vender.
 * La regla ex exacta está por verificar (P12). Se acotan los dos extremos: el último día hábil ANTES de la ex (cobra
 * con cualquier regla razonable) y el día de la ex (la última fecha que alguna regla podría contar). Una orden hasta el
 * primero o después de la segunda es un hecho; entre las dos depende de la regla y sale POR_VERIFICAR, nunca como hecho.
 * COMPRA «cobra» si las acciones compradas cobran; VENTA «cobra» si las acciones vendidas todavía cobran (vender
 * antes de la ex las deja sin dividendo). Impuestos: solo el código fijo, sin retención.
 * DIV-USD: un decreto en USD no se convierte (no hay TRM inventada) y no entra a ninguna cuenta en pesos: ni al valor, ni al bruto, ni al equilibrio
 * con dividendo, ni a lo que deja de cobrar una venta (de ahí el veredicto ESPERAR por dividendo). Sale aparte, en `enUsd` (con el dividendo en
 * pesos) o como `SOLO_USD` (si la especie solo tiene decretos en dólares), con el valor tal cual y la fecha.
 */
import { Prisma, type TipoDividendo } from "@prisma/client";
import { alSiguienteTick, unTickMas } from "@/bolsa/tick";
import { brutoDe } from "@/datos-oficiales/decretos/cruce";
import type { Proximo, ProximoEnUsd } from "@/datos-oficiales/decretos/proximos";
import { esFechaDeNegocio, sumarDias } from "@/plan/fechas";
import { tenenciaEn, type MovimientoTenencia } from "@/plan/tenencia";
import { esDiaHabil } from "@/precios/horario";
import type { CalendarioBvc } from "@/precios/negociacion";

export const IMPUESTOS_POR_CONFIRMAR = "IMPUESTOS_POR_CONFIRMAR";

export type LadoOrden = "COMPRA" | "VENTA";
export type Cobra = "CUMPLE" | "NO_CUMPLE" | "POR_VERIFICAR";

export interface EntradaDividendo {
  readonly proximos: readonly Proximo[];
  /** Los próximos en USD (DIV-USD), aparte y sin convertir; opcional: sin ellos, no hay nada en dólares. */
  readonly proximosUsd?: readonly ProximoEnUsd[];
  /** Nemotécnico de la especie de la orden. */
  readonly especie: string;
  readonly lado: LadoOrden;
  /** Acciones de la orden; debe ser > 0. */
  readonly cantidad: bigint;
  /** Fecha de negocio (día de Bogotá, `fechaEnBogota`) a medianoche UTC; otra hora se rechaza con FECHA_INVALIDA. */
  readonly fechaOrden: Date;
  /** Igual que fechaOrden. */
  readonly hoy: Date;
  readonly tenenciaActual: bigint;
  /** S*, el equilibrio, si llega. */
  readonly equilibrio: Prisma.Decimal | null;
  readonly calendario: CalendarioBvc;
}

export interface CuotaSiguiente {
  readonly id: string;
  readonly tipo: TipoDividendo;
  /** true si es dinero en pesos por acción (ordinario o extraordinario); la escisión u otro tipo no se suma. */
  readonly enEfectivo: boolean;
  readonly cuota: number;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly valorPorAccion: Prisma.Decimal;
}

/** Un decreto en USD de la especie con ex ≥ hoy (DIV-USD): su valor, en dólares y sin convertir. Ninguna cuenta en pesos lo recibe. */
export interface CuotaEnUsd {
  readonly id: string;
  readonly tipo: TipoDividendo;
  readonly cuota: number;
  readonly moneda: "USD";
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly valorPorAccionUsd: Prisma.Decimal;
}

export interface EfectoConDecreto {
  readonly tipo: "CON_DECRETO";
  readonly fechaEx: Date;
  /** La más tardía de los decretos en efectivo de esa ex (si no hay, de todos). */
  readonly fechaPago: Date;
  /** Suma de los decretos EN EFECTIVO de esa ex (ordinario + extraordinario); la escisión no entra. */
  readonly valorPorAccion: Prisma.Decimal;
  /** Todos los decretos de la especie que comparten la próxima ex, con su tipo; los que no son en efectivo van marcados. */
  readonly decretos: readonly CuotaSiguiente[];
  readonly cobra: Cobra;
  /** valor × Q (en VENTA, × min(Q, tenencia)). */
  readonly bruto: Prisma.Decimal;
  /** COMPRA que cumple y llegó S*: S* − valor por acción, subido al tick (el menor precio válido ≥ ese valor; mismo sentido que el equilibrio de la compra). */
  readonly equilibrioConDividendo: Prisma.Decimal | null;
  /** VENTA con cobra NO_CUMPLE: el bruto que deja de cobrar. Con POR_VERIFICAR es null. */
  readonly brutoQueDejaDeCobrar: Prisma.Decimal | null;
  /** VENTA con cobra POR_VERIFICAR: la cota máxima de lo que podría dejar de cobrar. */
  readonly brutoQuePodriaDejarDeCobrar: Prisma.Decimal | null;
  readonly diasHabilesALaEx: number;
  readonly exEnDiaNoHabil: boolean;
  /** false si falta sembrar algún año del tramo hoy-ex o al que retrocede el día hábil anterior: ningún resultado es un hecho. */
  readonly calendarioCubreLaEx: boolean;
  readonly impuestos: typeof IMPUESTOS_POR_CONFIRMAR;
  /** Decretos de ex posteriores a la próxima. */
  readonly otrasCuotas: readonly CuotaSiguiente[];
  /** Los decretos en USD de la especie (DIV-USD): aparte, en dólares, sin convertir; no cuentan en ninguna cifra de arriba. */
  readonly enUsd: readonly CuotaEnUsd[];
}

/** La especie solo tiene decretos en USD: no hay dividendo en pesos que calcular (nada de bruto, equilibrio ni «cobra»); se listan en dólares. */
export interface EfectoSoloUsd {
  readonly tipo: "SOLO_USD";
  readonly decretos: readonly CuotaEnUsd[];
}

export type EfectoDelDividendo =
  | EfectoConDecreto
  | EfectoSoloUsd
  | { readonly tipo: "SIN_DECRETO" }
  | { readonly tipo: "RECHAZADA"; readonly motivo: "CANTIDAD_INVALIDA" | "FECHA_INVALIDA" };

const MAX_RETROCESO = 15;

/** El día hábil inmediatamente anterior a `fecha` (el último que una orden cobra con cualquier regla). */
function habilAnterior(fecha: Date, noHabiles: ReadonlySet<string>): Date {
  let d = sumarDias(fecha, -1);
  for (let i = 0; i < MAX_RETROCESO && !esDiaHabil(d, noHabiles); i++) d = sumarDias(d, -1);
  return d;
}

/** Días hábiles en (hoy, ex]. */
function diasHabilesHasta(hoy: Date, ex: Date, noHabiles: ReadonlySet<string>): number {
  let n = 0;
  for (let d = sumarDias(hoy, 1); d <= ex; d = sumarDias(d, 1)) if (esDiaHabil(d, noHabiles)) n++;
  return n;
}

/** ¿Están sembrados todos los años de [desde, hasta]? */
function aniosCubiertos(desde: Date, hasta: Date, sembrados: ReadonlySet<number>): boolean {
  for (let a = desde.getUTCFullYear(); a <= hasta.getUTCFullYear(); a++) if (!sembrados.has(a)) return false;
  return true;
}

type Posicion = "ANTES" | "DESPUES" | "EN_DUDA";

/** Posición de la orden frente a la ex: ANTES (cobra con toda regla), DESPUES (con ninguna) o EN_DUDA (depende de P12). */
function posicion(fechaOrden: Date, ex: Date, previo: Date, cubierto: boolean): Posicion {
  if (!cubierto) return "EN_DUDA";
  if (fechaOrden <= previo) return "ANTES";
  return fechaOrden > ex ? "DESPUES" : "EN_DUDA";
}

function cobraSegun(lado: LadoOrden, pos: Posicion): Cobra {
  if (pos === "EN_DUDA") return "POR_VERIFICAR";
  const compraCobra = pos === "ANTES";
  return compraCobra === (lado === "COMPRA") ? "CUMPLE" : "NO_CUMPLE";
}

/** Solo estos tipos son pesos por acción. */
const TIPOS_EN_EFECTIVO: ReadonlySet<TipoDividendo> = new Set<TipoDividendo>(["ORDINARIO", "EXTRAORDINARIO"]);
const enEfectivo = (p: Proximo): boolean => TIPOS_EN_EFECTIVO.has(p.tipo);

const aCuota = (p: Proximo): CuotaSiguiente => ({ id: p.id, tipo: p.tipo, enEfectivo: enEfectivo(p), cuota: p.cuota, fechaEx: p.fechaEx, fechaPago: p.fechaPago, valorPorAccion: p.valorPorAccion });

const aCuotaEnUsd = (p: ProximoEnUsd): CuotaEnUsd => ({ id: p.id, tipo: p.tipo, cuota: p.cuota, moneda: "USD", fechaEx: p.fechaEx, fechaPago: p.fechaPago, valorPorAccionUsd: p.valorPorAccionUsd });

/** Los decretos en USD de la especie con ex ≥ hoy, por fecha ex, cuota e id. */
const enDolares = (e: EntradaDividendo): CuotaEnUsd[] =>
  (e.proximosUsd ?? [])
    .filter((p) => p.nemotecnico === e.especie && p.fechaEx >= e.hoy)
    .map(aCuotaEnUsd)
    .sort((a, b) => a.fechaEx.getTime() - b.fechaEx.getTime() || a.cuota - b.cuota || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function rechazo(e: EntradaDividendo): EfectoDelDividendo | null {
  if (e.cantidad <= 0n) return { tipo: "RECHAZADA", motivo: "CANTIDAD_INVALIDA" };
  if (!esFechaDeNegocio(e.fechaOrden) || !esFechaDeNegocio(e.hoy) || e.fechaOrden < e.hoy) return { tipo: "RECHAZADA", motivo: "FECHA_INVALIDA" };
  return null;
}

const maximo = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const minimo = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** Los decretos de la especie con ex ≥ hoy, por fecha ex (el orden de entrada se conserva en los empates). */
const delaEspecie = (e: EntradaDividendo): Proximo[] =>
  e.proximos.filter((p) => p.nemotecnico === e.especie && p.fechaEx >= e.hoy).sort((a, b) => a.fechaEx.getTime() - b.fechaEx.getTime());

/** El equilibrio con dividendo como un precio que se puede poner en el broker: el menor tick ≥ S* − valor (hacia arriba, como el equilibrio de la compra); nunca cero ni negativo. */
const equilibrioAlTick = (precio: Prisma.Decimal): Prisma.Decimal => (precio.gt(0) ? alSiguienteTick(precio) : unTickMas(new Prisma.Decimal(0)));

export function efectoDelDividendo(e: EntradaDividendo): EfectoDelDividendo {
  const rechazada = rechazo(e);
  if (rechazada) return rechazada;
  const todos = delaEspecie(e);
  const enUsd = enDolares(e);
  if (todos.length === 0) return enUsd.length === 0 ? { tipo: "SIN_DECRETO" } : { tipo: "SOLO_USD", decretos: enUsd };
  const fechaEx = todos[0].fechaEx;
  const grupo = todos.filter((p) => p.fechaEx.getTime() === fechaEx.getTime());
  const resto = todos.filter((p) => p.fechaEx.getTime() !== fechaEx.getTime());
  const { noHabiles, aniosCubiertos: sembrados } = e.calendario;
  const previo = habilAnterior(fechaEx, noHabiles);
  const cubierto = aniosCubiertos(previo < e.hoy ? previo : e.hoy, fechaEx, sembrados);
  const cobra = cobraSegun(e.lado, posicion(e.fechaOrden, fechaEx, previo, cubierto));
  const efectivas = e.lado === "VENTA" ? maximo(0n, minimo(e.cantidad, e.tenenciaActual)) : e.cantidad;
  const dinero = grupo.filter(enEfectivo);
  const pagos = (dinero.length > 0 ? dinero : grupo).map((p) => p.fechaPago.getTime());
  const valor = dinero.reduce((suma, p) => suma.plus(p.valorPorAccion), grupo[0].valorPorAccion.mul(0));
  const bruto = brutoDe(valor, efectivas);
  const deVenta = e.lado === "VENTA";
  return {
    tipo: "CON_DECRETO", fechaEx, fechaPago: new Date(Math.max(...pagos)), valorPorAccion: valor,
    decretos: grupo.map(aCuota), cobra, bruto,
    equilibrioConDividendo: e.lado === "COMPRA" && cobra === "CUMPLE" && e.equilibrio ? equilibrioAlTick(e.equilibrio.minus(valor)) : null,
    brutoQueDejaDeCobrar: deVenta && cobra === "NO_CUMPLE" ? bruto : null,
    brutoQuePodriaDejarDeCobrar: deVenta && cobra === "POR_VERIFICAR" ? bruto : null,
    diasHabilesALaEx: diasHabilesHasta(e.hoy, fechaEx, noHabiles),
    exEnDiaNoHabil: !esDiaHabil(fechaEx, noHabiles), calendarioCubreLaEx: cubierto,
    impuestos: IMPUESTOS_POR_CONFIRMAR, otrasCuotas: resto.map(aCuota), enUsd,
  };
}

// ---------------------------------------------------------------- ex vencida, pago pendiente (18b)

export interface EntradaPorCobrar {
  /** Los decretos con ex pasada y pago desde hoy (`pagosPendientes` de proximos.ts); lo que no es de esa forma se descarta. */
  readonly pagosPendientes: readonly Proximo[];
  /** Los movimientos de la tenencia de la especie, por fecha de operación (compras, lotes de escisión y ventas ya hechas). */
  readonly movimientos: readonly MovimientoTenencia[];
  readonly especie: string;
  readonly lado: LadoOrden;
  /** Fecha de negocio (medianoche UTC). */
  readonly hoy: Date;
  readonly calendario: CalendarioBvc;
}

/** Un decreto en efectivo con la ex ya pasada y el pago pendiente: qué parte cobra quien tenía las acciones, aunque venda hoy. */
export interface DividendoPorCobrar {
  readonly fechaEx: Date;
  /** La más tardía de los decretos en efectivo de esa ex (el mismo criterio de `efectoDelDividendo`: una sola fila por ex, con su último pago). */
  readonly fechaPago: Date;
  /** Suma de los decretos en efectivo de esa ex. */
  readonly valorPorAccion: Prisma.Decimal;
  /** CUMPLE si alguna acción estaba a tiempo; POR_VERIFICAR si solo hay acciones del tramo dudoso (o el calendario no cubre la ex); NO_CUMPLE si no había ninguna. */
  readonly cobra: Cobra;
  /** Lo que cobra con certeza: valor × las acciones a tiempo. Solo con CUMPLE. */
  readonly bruto: Prisma.Decimal | null;
  /** Lo que depende de la regla de la ex (P12): valor × las acciones del tramo dudoso. Null si no hay. */
  readonly brutoPorVerificar: Prisma.Decimal | null;
}

const cero = (d: Prisma.Decimal): Prisma.Decimal => d.mul(0);

/**
 * Las acciones que cobran una ex ya vencida, repartidas con la MISMA regla de `cobraSegun(VENTA, …)` y `posicion`: las que seguían al cierre
 * del día hábil anterior a la ex y no se vendieron hasta la ex (seguras, CUMPLE); las que llegaron entre ese cierre y la ex (compradas ese
 * día, EN_DUDA) y las que se vendieron EL DÍA de la ex (EN_DUDA: POR_VERIFICAR) quedan dudosas. Lo vendido hasta el cierre previo ya no
 * está en el cierre previo (ANTES: NO_CUMPLE); lo vendido después de la ex no quita nada (DESPUES: CUMPLE). Sin el año sembrado en el calendario nada es un hecho: todo lo que había hasta la ex queda en duda.
 * Compra y venta del mismo día se netean (solo hay saldos por fecha): una venta de lo recién comprado no se distingue de una de lo anterior.
 */
function accionesDeLaEx(movimientos: readonly MovimientoTenencia[], ex: Date, noHabiles: ReadonlySet<string>, sembrados: ReadonlySet<number>, hoy: Date): { readonly seguras: bigint; readonly dudosas: bigint } {
  const previo = habilAnterior(ex, noHabiles);
  const cubierto = aniosCubiertos(previo < hoy ? previo : hoy, ex, sembrados);
  const alCierrePrevio = maximo(0n, tenenciaEn(movimientos, previo));
  const alCierreDeLaEx = maximo(0n, tenenciaEn(movimientos, ex));
  const hastaLaEx = maximo(alCierrePrevio, alCierreDeLaEx);
  const seguras = cubierto ? minimo(alCierrePrevio, alCierreDeLaEx) : 0n;
  return { seguras, dudosas: hastaLaEx - seguras };
}

/**
 * Con la ex ya pasada y el pago pendiente (pago ≥ hoy), quien tenía las acciones a tiempo cobra el dividendo aunque venda hoy: no es un dividendo
 * que se pierda al vender (ni empuja ESPERAR por la fecha ex). Solo en una VENTA y solo de los decretos en efectivo en pesos (el USD no se
 * convierte). Por fecha ex; vacío si no hay ninguno. Informa; no recomienda comprar ni vender.
 */
export function dividendosPorCobrar(e: EntradaPorCobrar): DividendoPorCobrar[] {
  if (e.lado !== "VENTA" || !esFechaDeNegocio(e.hoy)) return [];
  const delaEx = e.pagosPendientes.filter((p) => p.nemotecnico === e.especie && enEfectivo(p) && p.fechaEx < e.hoy && p.fechaPago >= e.hoy);
  const fechas = [...new Set(delaEx.map((p) => p.fechaEx.getTime()))].sort((a, b) => a - b);
  return fechas.map((t): DividendoPorCobrar => {
    const grupo = delaEx.filter((p) => p.fechaEx.getTime() === t);
    const valor = grupo.reduce((suma, p) => suma.plus(p.valorPorAccion), cero(grupo[0]!.valorPorAccion));
    const { seguras, dudosas } = accionesDeLaEx(e.movimientos, new Date(t), e.calendario.noHabiles, e.calendario.aniosCubiertos, e.hoy);
    const cobra: Cobra = seguras > 0n ? "CUMPLE" : dudosas > 0n ? "POR_VERIFICAR" : "NO_CUMPLE";
    return {
      fechaEx: new Date(t), fechaPago: new Date(Math.max(...grupo.map((p) => p.fechaPago.getTime()))), valorPorAccion: valor, cobra,
      bruto: seguras > 0n ? brutoDe(valor, seguras) : null,
      brutoPorVerificar: dudosas > 0n ? brutoDe(valor, dudosas) : null,
    };
  });
}
