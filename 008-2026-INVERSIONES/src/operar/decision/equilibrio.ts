/**
 * El precio de equilibrio con la comisión de ida y vuelta (frente R, S1: «el sistema calcula, la IA opina»). Puro y
 * exacto (Decimal), sin base, sin red y sin reloj. Muestra números; no recomienda comprar ni vender.
 *
 * - COMPRA: con Q acciones a P, el costo de entrada es C = Q·P + comisión de compra. El equilibrio es el MENOR precio de
 *   venta S tal que Q·S − comisión de venta(Q·S) ≥ C, redondeado HACIA ARRIBA al tick (el salto de precio inferido de
 *   la historia, `src/bolsa/tick.ts`: sin fuente oficial). La fórmula cerrada resuelve cada rama de la comisión (porcentaje y mínimo por orden); un
 *   ajuste por el oráculo (la comisión real, redondeada a 4 decimales) deja exacto el borde.
 * - VENTA (P2): un solo resultado con las dos cifras, en este orden: la ganancia realizada (lo recibido neto menos el
 *   costo de los lotes vendidos) y el mayor precio de recompra (HACIA ABAJO, al tick) que no cuesta más que lo recibido neto.
 * - Sin tarifa de alguno de los dos lados (P8): `SIN_TARIFA`; no se calcula ni se estima con la historia.
 */
import { Prisma } from "@prisma/client";
import { alSiguienteTick, alTickAnterior, unTickMas, unTickMenos } from "@/bolsa/tick";
import { desgloseConTarifa } from "../simulador/tarifa";
import type { TarifaSimulada, TarifasVigentes } from "../simulador/tipos";

type Decimal = Prisma.Decimal;
const D = (v: string | number): Decimal => new Prisma.Decimal(v);
const CERO = D(0);
const UNO = D(1);
const CIEN = D(100);

export type CodigoErrorEquilibrio = "CANTIDAD_INVALIDA" | "PRECIO_INVALIDO" | "COSTO_INVALIDO" | "TARIFA_INVIABLE";

/** Error de quien llama (entrada fuera del borde o tarifa que se come todo el valor); los mensajes no traen montos. */
export class ErrorEquilibrio extends RangeError {
  constructor(readonly codigo: CodigoErrorEquilibrio) {
    super(`Equilibrio: ${codigo}.`);
    this.name = "ErrorEquilibrio";
  }
}

/** Las tarifas de los dos lados (las de `leerTarifas`); falta una = SIN_TARIFA. */
export type TarifasDeLosDosLados = TarifasVigentes;
export interface EntradaCompra {
  readonly cantidad: bigint;
  readonly precioCompra: Decimal;
}
export interface EntradaVenta {
  readonly cantidad: bigint;
  readonly precioVenta: Decimal;
}
export interface EntradaVentaConCosto extends EntradaVenta {
  /** Costo total de los lotes que se venden, en pesos, > 0. */
  readonly costoDeLotes: Decimal;
}

export interface EquilibrioCompra {
  readonly cantidad: bigint;
  readonly costoEntrada: Decimal;
  readonly comisionCompra: Decimal;
  readonly precioEquilibrio: Decimal;
  readonly netoEnEquilibrio: Decimal;
  readonly comisionVentaEnEquilibrio: Decimal;
}
export interface RecompraIgualaNeto {
  readonly recibidoNeto: Decimal;
  readonly comisionVenta: Decimal;
  /** El mayor tick con el que recomprar Q no cuesta más que lo recibido neto. */
  readonly precioRecompra: Decimal;
  readonly costoRecompra: Decimal;
}
/** Resultado de una venta: primero la ganancia realizada, después la recompra que iguala lo recibido neto. */
export interface ResultadoVenta {
  readonly cantidad: bigint;
  readonly recibidoNeto: Decimal;
  readonly comisionVenta: Decimal;
  readonly costoDeLotes: Decimal;
  /** recibido neto − costo de los lotes; negativo = pérdida. */
  readonly gananciaRealizada: Decimal;
  /** null si ni al primer tick alcanza lo recibido neto para recomprar. */
  readonly recompra: RecompraIgualaNeto | null;
}

/** Con tarifa de los dos lados (CALCULADO) o sin ella (SIN_TARIFA). */
export type Calculo<T> = ({ readonly estado: "CALCULADO" } & T) | { readonly estado: "SIN_TARIFA" };

// ---------------------------------------------------------------- validación en el borde
const exigir = (ok: boolean, codigo: CodigoErrorEquilibrio): void => {
  if (!ok) throw new ErrorEquilibrio(codigo);
};
const esPrecio = (p: unknown): p is Decimal => p instanceof Prisma.Decimal && p.isFinite() && p.gt(0);
function validar(cantidad: unknown, precio: unknown, costoDeLotes?: unknown): void {
  exigir(typeof cantidad === "bigint" && cantidad > 0n, "CANTIDAD_INVALIDA");
  exigir(esPrecio(precio), "PRECIO_INVALIDO");
  if (costoDeLotes !== undefined) exigir(esPrecio(costoDeLotes), "COSTO_INVALIDO");
}

// ---------------------------------------------------------------- modelo de comisión
/** total(V) = max sobre las ramas de (pendiente × V + constante); `total` es el oráculo exacto (4 decimales). */
export interface Rama {
  readonly pendiente: Decimal;
  readonly constante: Decimal;
}
interface Comision {
  readonly total: (valor: Decimal) => Decimal;
  readonly ramas: readonly Rama[];
}

export function ramasDeTarifa(t: TarifaSimulada): readonly Rama[] {
  const unoMasIva = UNO.add(t.ivaPct.div(CIEN));
  const otrosPct = t.otrosCargos.filter((c) => c.tipo === "PCT").reduce((s, c) => s.add(c.valor.div(CIEN)), CERO);
  const otrosFijo = t.otrosCargos.filter((c) => c.tipo === "FIJO").reduce((s, c) => s.add(c.valor), CERO);
  const fijo = t.fijoPorOrden.mul(unoMasIva).add(otrosFijo);
  return [
    { pendiente: t.porcentaje.div(CIEN).mul(unoMasIva).add(otrosPct), constante: fijo },
    { pendiente: otrosPct, constante: t.minimoPorOrden.mul(unoMasIva).add(fijo) },
  ];
}
const comisionDeTarifa = (t: TarifaSimulada): Comision => ({ total: (v) => desgloseConTarifa(v, t).total, ramas: ramasDeTarifa(t) });

// ---------------------------------------------------------------- pasos del precio
// El paso del precio es el tick inferido de la historia (src/bolsa/tick.ts).
const techo = alSiguienteTick;
const piso = alTickAnterior;
const siguiente = unTickMas;
const anterior = unTickMenos;

// ---------------------------------------------------------------- equilibrio de compra
const valorDe = (cantidad: bigint, precio: Decimal): Decimal => D(cantidad.toString()).mul(precio);
const netoVenta = (c: Comision, cantidad: bigint, precio: Decimal): Decimal => {
  const v = valorDe(cantidad, precio);
  return v.sub(c.total(v));
};

/** Sube hasta el primer precio que cubre C y baja mientras el anterior también lo cubra: el menor del paso. */
function menorQueCubre(neto: (p: Decimal) => Decimal, costo: Decimal, candidato: Decimal): Decimal {
  const alza = (p: Decimal): Decimal => (neto(p).gte(costo) ? p : alza(siguiente(p)));
  const baja = (p: Decimal): Decimal => {
    const previo = anterior(p);
    return previo.gt(0) && neto(previo).gte(costo) ? baja(previo) : p;
  };
  return baja(alza(candidato));
}

function equilibrio(entrada: EntradaCompra, compra: Comision, venta: Comision): EquilibrioCompra {
  validar(entrada.cantidad, entrada.precioCompra);
  exigir(venta.ramas.every((r) => r.pendiente.lt(UNO)), "TARIFA_INVIABLE");
  const valorEntrada = valorDe(entrada.cantidad, entrada.precioCompra);
  const comisionCompra = compra.total(valorEntrada);
  const costoEntrada = valorEntrada.add(comisionCompra);
  const cantidad = D(entrada.cantidad.toString());
  const cerrada = venta.ramas.map((r) => costoEntrada.add(r.constante).div(UNO.sub(r.pendiente)).div(cantidad));
  const candidato = techo(Prisma.Decimal.max(...cerrada));
  const precioEquilibrio = menorQueCubre((p) => netoVenta(venta, entrada.cantidad, p), costoEntrada, candidato);
  const valorVenta = valorDe(entrada.cantidad, precioEquilibrio);
  const comisionVentaEnEquilibrio = venta.total(valorVenta);
  return { cantidad: entrada.cantidad, costoEntrada, comisionCompra, precioEquilibrio, netoEnEquilibrio: valorVenta.sub(comisionVentaEnEquilibrio), comisionVentaEnEquilibrio };
}

// ---------------------------------------------------------------- venta: recompra que iguala lo recibido neto
function recompra(entrada: EntradaVenta, venta: Comision, compra: Comision): RecompraIgualaNeto | null {
  validar(entrada.cantidad, entrada.precioVenta);
  const valorVenta = valorDe(entrada.cantidad, entrada.precioVenta);
  const comisionVenta = venta.total(valorVenta);
  const recibidoNeto = valorVenta.sub(comisionVenta);
  const costo = (p: Decimal): Decimal => {
    const v = valorDe(entrada.cantidad, p);
    return v.add(compra.total(v));
  };
  const cantidad = D(entrada.cantidad.toString());
  const cerrada = compra.ramas.map((r) => recibidoNeto.sub(r.constante).div(UNO.add(r.pendiente)).div(cantidad));
  const minimo = Prisma.Decimal.min(...cerrada);
  const candidato = minimo.gt(0) ? piso(minimo) : CERO;
  const baja = (p: Decimal): Decimal => (p.gt(0) && costo(p).gt(recibidoNeto) ? baja(anterior(p)) : p);
  const sube = (p: Decimal): Decimal => (costo(siguiente(p)).lte(recibidoNeto) ? sube(siguiente(p)) : p);
  const precioRecompra = sube(baja(candidato));
  if (precioRecompra.lte(0) || costo(precioRecompra).gt(recibidoNeto)) return null;
  return { recibidoNeto, comisionVenta, precioRecompra, costoRecompra: costo(precioRecompra) };
}

// ---------------------------------------------------------------- venta: las dos cifras en un resultado
function resultadoVenta(entrada: EntradaVentaConCosto, comisionVenta: Comision, comisionCompra: Comision): ResultadoVenta {
  validar(entrada.cantidad, entrada.precioVenta, entrada.costoDeLotes);
  const valorVenta = valorDe(entrada.cantidad, entrada.precioVenta);
  const comision = comisionVenta.total(valorVenta);
  const recibidoNeto = valorVenta.sub(comision);
  return {
    cantidad: entrada.cantidad,
    recibidoNeto,
    comisionVenta: comision,
    costoDeLotes: entrada.costoDeLotes,
    gananciaRealizada: recibidoNeto.sub(entrada.costoDeLotes),
    recompra: recompra(entrada, comisionVenta, comisionCompra),
  };
}

// ---------------------------------------------------------------- API pública
function conTarifas<T extends object>(tarifas: TarifasDeLosDosLados, f: (compra: Comision, venta: Comision) => T): Calculo<T> {
  const { COMPRA, VENTA } = tarifas;
  if (COMPRA === undefined || VENTA === undefined) return { estado: "SIN_TARIFA" };
  return { estado: "CALCULADO", ...f(comisionDeTarifa(COMPRA), comisionDeTarifa(VENTA)) };
}

/** Precio de venta mínimo que recupera lo gastado al comprar (comisión de ida y de vuelta). */
export const equilibrioDeCompra = (entrada: EntradaCompra, tarifas: TarifasDeLosDosLados): Calculo<EquilibrioCompra> =>
  conTarifas(tarifas, (compra, venta) => equilibrio(entrada, compra, venta));

/** Venta (P2): ganancia realizada y recompra que iguala lo recibido neto, juntas. */
export const resultadoDeVenta = (entrada: EntradaVentaConCosto, tarifas: TarifasDeLosDosLados): Calculo<ResultadoVenta> =>
  conTarifas(tarifas, (compra, vta) => resultadoVenta(entrada, vta, compra));
