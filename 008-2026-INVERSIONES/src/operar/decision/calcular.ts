/**
 * S4 · calcularTodo (frente R, D-035: «el sistema calcula, la IA opina»): llama a S1 (equilibrio y resultado de venta), S2
 * (probabilidad y ganancia a 1, 3, 6 y 12 meses) y S3 (dividendo), y devuelve UN objeto inmutable y
 * serializable (Decimal y bigint a texto, fechas AAAA-MM-DD) para la pantalla y el paquete de la IA. Solo códigos: ningún
 * texto de pantalla ni texto libre de una regla. Puro y síncrono: NO corre el motor de trayectorias, recibe los
 * escenarios ya corridos (`entrada.escenarios`, la MISMA corrida que usa la señal 8; la corre quien lo llama, dentro del turno de las proyecciones).
 * En una VENTA el «equilibrio» es el menor precio de venta que recupera el costo de los lotes (se busca con S1 por bisección,
 * en el paso del precio): es el «precio para no perder» y alimenta la espera por dividendo. La probabilidad y la ganancia a 1, 3, 6 y
 * 12 meses (hallazgo 16) se miden contra lo que se recibe HOY: Δ = neto de vender entonces con la tarifa de hoy − neto de vender hoy.
 * D-039 fase 1: ya NO calcula el plan, el plazo mínimo ni el veredicto (no se calculan para esconderlos); esos módulos quedan sin uso hasta F8.
 */
import { Prisma } from "@prisma/client";
import { esFechaDeNegocio, MS_POR_DIA } from "@/plan/fechas";
import type { Proximo, ProximoEnUsd } from "@/datos-oficiales/decretos/proximos";
import type { MovimientoTenencia } from "@/plan/tenencia";
import type { CalendarioBvc } from "@/precios/negociacion";
import { desgloseConTarifa } from "../simulador/tarifa";
import type { OperacionSimulada, TarifaSimulada, TarifasVigentes } from "../simulador/tipos";
import { dividendosPorCobrar, efectoDelDividendo } from "./dividendo";
import { alSiguienteTick, tickDe, unTickMas, type RotuloTick } from "@/bolsa/tick";
import { equilibrioDeCompra, resultadoDeVenta } from "./equilibrio";
import { escenariosDe } from "./plazo";
import { seccionDecision, seccionDividendo, seccionEquilibrioCompra, seccionEquilibrioLotes, seccionEscenarios } from "./secciones";
import type { EscenariosEspecie } from "./escenarios-especie";
import { mantenerContraNetoDeHoy } from "./neto-hoy";
import { VERSION_VEREDICTO } from "./parametros";
import { costoDePunta, type Punta, type PuntaCalculada } from "./punta";
import { decisionDesdeEscenarios, type DecisionProbabilidad, type HorizonteDecision } from "./probabilidad";

type Decimal = Prisma.Decimal;
const D = (v: string | number): Decimal => new Prisma.Decimal(v);

export type JsonValor = null | boolean | number | string | readonly JsonValor[] | { readonly [clave: string]: JsonValor };

export interface EntradaCalcular {
  readonly operacion: OperacionSimulada;
  readonly tarifas: TarifasVigentes;
  readonly hoy: Date;
  /** VENTA: costo total de los lotes que se venden. */
  readonly costoDeLotes: Decimal | null;
  readonly tenenciaActual: bigint;
  /** Nemotécnico de la especie de la orden. */
  readonly especie: string;
  readonly proximos: readonly Proximo[];
  /** Los próximos en USD (DIV-USD): aparte, sin convertir; no cambian ninguna cifra en pesos. Opcional. */
  readonly proximosUsd?: readonly ProximoEnUsd[];
  /** Los decretos con la ex ya pasada y el pago pendiente (`pagosPendientes` de proximos.ts), con los movimientos de la especie: sin los dos, no hay «por cobrar». Opcionales. */
  readonly pagosPendientes?: readonly Proximo[];
  readonly movimientos?: readonly MovimientoTenencia[];
  readonly calendario: CalendarioBvc;
  /** Los escenarios de la especie YA calculados (B3: UNA sola corrida del motor por simulación, la misma de la señal 8; `calcularTodo` no sortea nada). */
  readonly escenarios: EscenariosEspecie;
  /** La punta que escribió el dueño (ya validada); solo suma su bloque `punta` al resultado: no entra al equilibrio ni a la probabilidad. */
  readonly punta?: Punta | undefined;
}

/** `DividendoPorCobrar` ya serializado por `aTexto` (cifras y fechas en texto). */
export interface DividendoPorCobrarTexto {
  readonly fechaEx: string;
  readonly fechaPago: string;
  readonly valorPorAccion: string;
  readonly cobra: string;
  readonly bruto: string | null;
  readonly brutoPorVerificar: string | null;
}

export interface ResultadoCalculo {
  readonly version: string;
  readonly lado: "COMPRAR" | "VENDER";
  readonly equilibrio: JsonValor;
  readonly venta: JsonValor;
  readonly decision: JsonValor;
  readonly dividendo: JsonValor;
  /** Solo una VENTA con decretos de ex vencida y pago pendiente: lo que cobra quien tenía las acciones a tiempo, aunque venda. Sin ellos, la clave no existe. */
  readonly dividendoPorCobrar?: readonly DividendoPorCobrarTexto[];
  /** La orden simulada (texto): el precio, la cantidad y su valor, para los porcentajes de la pantalla (desglose y «para no perder»). */
  readonly orden: { readonly precio: string; readonly cantidad: string; readonly valor: string };
  /** Por horizonte: la ganancia neta mediana y la del p5 (el escenario malo), con la fecha y el dividendo contado. */
  readonly escenarios: JsonValor;
  /** De dónde sale el salto de precio de los precios de este resultado (inferido de la historia) y si alguno cae en un borde. */
  readonly tick: RotuloTick;
  /** Solo con la punta escrita: la punta, su spread y el costo del spread (medio spread por lado, aparte de la comisión). Sin ella, la clave no existe. */
  readonly punta?: PuntaCalculada;
}

// ---------------------------------------------------------------- serialización inmutable

/** Decimal y bigint a texto, fechas a AAAA-MM-DD, todo congelado. Un Map o un valor raro es un error de quien llama. */
function aTexto(v: unknown): JsonValor {
  if (v === null || v === undefined) return null;
  if (v instanceof Prisma.Decimal) return v.toFixed();
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Date) return v.getTime() % MS_POR_DIA === 0 ? v.toISOString().slice(0, 10) : v.toISOString();
  if (Array.isArray(v)) return Object.freeze(v.map(aTexto));
  if (typeof v === "object") return Object.freeze(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aTexto(x)])));
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return v;
  throw new RangeError("Valor no serializable.");
}

// ---------------------------------------------------------------- equilibrio de una venta (bisección sobre S1)
const CENTAVO = D("0.01");
const MAX_PASOS = 200;

/**
 * El menor tick (salto de precio inferido, src/bolsa/tick.ts) que cumple `gana`, sabiendo que `bajo` no la cumple, que `alto` sí y
 * que `alto − bajo` ≤ un centavo (monótona). El primer tick por encima de `bajo` es el candidato; si todavía no gana, el que sigue es
 * el tick de arriba de `alto`.
 */
export function menorDelPaso(bajo: Decimal, alto: Decimal, gana: (p: Decimal) => boolean): Decimal {
  const candidato = unTickMas(bajo);
  return gana(candidato) ? candidato : alSiguienteTick(alto);
}

/** El menor precio de venta (en el tick) cuya ganancia realizada es ≥ 0; null si ni duplicando 200 veces se alcanza. */
export function equilibrioDeLotes(cantidad: bigint, costoDeLotes: Decimal, tarifas: TarifasVigentes, precioInicial: Decimal): Decimal | null {
  const gana = (p: Decimal): boolean => {
    const r = resultadoDeVenta({ cantidad, precioVenta: p, costoDeLotes }, tarifas);
    return r.estado === "CALCULADO" && r.gananciaRealizada.gte(0);
  };
  let alto = precioInicial;
  for (let i = 0; i < MAX_PASOS && !gana(alto); i++) alto = alto.mul(2);
  if (!gana(alto)) return null;
  const primero = unTickMas(D(0));
  if (gana(primero)) return primero;
  let bajo = primero;
  for (let i = 0; i < MAX_PASOS && alto.sub(bajo).gt(CENTAVO); i++) {
    const medio = bajo.add(alto).div(2);
    if (gana(medio)) alto = medio;
    else bajo = medio;
  }
  return menorDelPaso(bajo, alto, gana);
}

// ---------------------------------------------------------------- secciones
interface Equilibrado {
  readonly seccionEquilibrio: unknown;
  readonly seccionVenta: unknown;
  readonly sEstrella: Decimal | null;
  readonly costoEntrada: Decimal | null;
  readonly gananciaRealizada: Decimal | null;
  readonly recompra: Decimal | null;
  readonly sinTarifa: boolean;
}

function paraCompra(e: EntradaCalcular): Equilibrado {
  const r = equilibrioDeCompra({ cantidad: e.operacion.cantidad, precioCompra: e.operacion.precioLimite }, e.tarifas);
  const seccionEquilibrio = seccionEquilibrioCompra(r);
  if (r.estado === "SIN_TARIFA") return { seccionEquilibrio, seccionVenta: null, sEstrella: null, costoEntrada: null, gananciaRealizada: null, recompra: null, sinTarifa: true };
  return { seccionEquilibrio, seccionVenta: null, sEstrella: r.precioEquilibrio, costoEntrada: r.costoEntrada, gananciaRealizada: null, recompra: null, sinTarifa: false };
}

function paraVenta(e: EntradaCalcular): Equilibrado {
  const { cantidad, precioLimite } = e.operacion;
  const costoDeLotes = e.costoDeLotes as Decimal;
  const r = resultadoDeVenta({ cantidad, precioVenta: precioLimite, costoDeLotes }, e.tarifas);
  if (r.estado === "SIN_TARIFA") return { seccionEquilibrio: seccionEquilibrioLotes("SIN_TARIFA"), seccionVenta: r, sEstrella: null, costoEntrada: null, gananciaRealizada: null, recompra: null, sinTarifa: true };
  const s = equilibrioDeLotes(cantidad, costoDeLotes, e.tarifas, precioLimite);
  if (s === null) throw new RangeError("Sin equilibrio: el precio no alcanza a recuperar el costo de los lotes.");
  return { seccionEquilibrio: seccionEquilibrioLotes(s), seccionVenta: r, sEstrella: s, costoEntrada: costoDeLotes, gananciaRealizada: r.gananciaRealizada, recompra: r.recompra?.precioRecompra ?? null, sinTarifa: false };
}

/** VENTA (16): la probabilidad y la ganancia a cada plazo se miden contra lo que se recibe HOY (neto-hoy.ts), no contra el costo de los lotes. */
function decisionDeVenta(e: EntradaCalcular, tarifaVenta: TarifaSimulada): DecisionProbabilidad {
  const esc = e.escenarios;
  if (esc.estado !== "OK") return esc;
  const m = mantenerContraNetoDeHoy({ cantidad: e.operacion.cantidad, precioLimite: e.operacion.precioLimite, tarifaVenta, trayectorias: esc.precios });
  const horizontes = m.horizontes.map((h): HorizonteDecision => ({ mes: h.mes, probabilidad: h.probabilidad, ganancia: h.ganancia, abanico: esc.abanicos.get(h.mes)! }));
  return { estado: "OK", referencia: esc.referencia, horizontes };
}

function decisionDe(e: EntradaCalcular, q: Equilibrado): DecisionProbabilidad | null {
  const tarifaVenta = e.tarifas.VENTA;
  // P8: sin la tarifa de los dos lados no se calcula nada (`q.sinTarifa`), tampoco la probabilidad de una venta, aunque la de
  // venta exista; por eso el desvío de VENDER va tras esta guarda y no antes (moverlo mostraría una probabilidad sin equilibrio).
  if (q.sEstrella === null || q.costoEntrada === null || tarifaVenta === undefined) return null;
  if (e.operacion.lado === "VENDER") return decisionDeVenta(e, tarifaVenta);
  return decisionDesdeEscenarios(e.escenarios, {
    cantidad: D(e.operacion.cantidad.toString()), costoEntrada: q.costoEntrada, sEstrella: q.sEstrella,
    comisionVenta: (valor) => desgloseConTarifa(valor, tarifaVenta).total,
  });
}

function exigirEntrada(e: EntradaCalcular): void {
  if (!esFechaDeNegocio(e.hoy)) throw new RangeError("`hoy` debe ser una fecha de negocio (medianoche UTC).");
  if (e.operacion.lado === "VENDER" && e.costoDeLotes === null) throw new RangeError("Una venta necesita el costo de los lotes.");
}

/** Los precios del resultado (la orden, el equilibrio y la recompra) para saber si alguno cae en un borde del tick. */
const preciosDelResultado = (e: EntradaCalcular, q: Equilibrado): readonly Decimal[] =>
  [e.operacion.precioLimite, q.sEstrella, q.recompra].filter((p): p is Decimal => p !== null);

export function calcularTodo(e: EntradaCalcular): ResultadoCalculo {
  exigirEntrada(e);
  const q = e.operacion.lado === "VENDER" ? paraVenta(e) : paraCompra(e);
  const decision = decisionDe(e, q);
  const dividendo = efectoDelDividendo({
    proximos: e.proximos, ...(e.proximosUsd === undefined ? {} : { proximosUsd: e.proximosUsd }), especie: e.especie, lado: e.operacion.lado === "VENDER" ? "VENTA" : "COMPRA", cantidad: e.operacion.cantidad,
    fechaOrden: e.hoy, hoy: e.hoy, tenenciaActual: e.tenenciaActual, equilibrio: q.sEstrella, calendario: e.calendario,
  });
  const porCobrar = e.pagosPendientes === undefined || e.movimientos === undefined ? [] : dividendosPorCobrar({
    pagosPendientes: e.pagosPendientes, movimientos: e.movimientos, especie: e.especie, lado: e.operacion.lado === "VENDER" ? "VENTA" : "COMPRA", hoy: e.hoy, calendario: e.calendario,
  });
  const lado = e.operacion.lado;
  const horizontes = escenariosDe(decision, dividendo, lado, e.hoy);
  return aTexto({
    version: VERSION_VEREDICTO, lado, equilibrio: q.seccionEquilibrio, venta: q.seccionVenta, decision: seccionDecision(decision),
    dividendo: seccionDividendo(dividendo), ...(porCobrar.length === 0 ? {} : { dividendoPorCobrar: porCobrar }), escenarios: seccionEscenarios(decision, horizontes),
    orden: { precio: e.operacion.precioLimite, cantidad: e.operacion.cantidad, valor: e.operacion.precioLimite.mul(e.operacion.cantidad.toString()) },
    tick: tickDe(preciosDelResultado(e, q)),
    ...(e.punta === undefined ? {} : { punta: { ...e.punta, ...costoDePunta(e.punta, e.operacion.cantidad) } }),
  }) as unknown as ResultadoCalculo;
}
