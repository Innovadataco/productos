/**
 * Los controles del historial de dividendos de Yahoo (fuente NO oficial). Cada hallazgo es un valor «por verificar» con su código; la pantalla
 * le pone el texto. NUNCA filtra ni descarta un evento: la salida tiene tantos eventos como la entrada, en el mismo orden. Puro.
 *  1. Contra lo cobrado: las acciones al cierre del día anterior al evento × su valor, frente al neto de Trii con pago entre el evento y +45
 *     días; se muestra la diferencia con signo (cobrado − esperado). CADA cobro se asigna a UN solo evento: el más reciente de la especie que ya
 *     ocurrió (con acciones) y que lo alcanza en sus 45 días; así la ventana de un evento se corta en el siguiente. Sin acciones ese día,
 *     ningún hallazgo (un evento de antes de tener la especie).
 *  2. Contra el decreto: el valor frente a los decretos que cuentan con fecha ex a ±5 días del evento.
 *  3. Duplicados: misma especie, mismo valor, fechas a 7 días o menos.
 *  4. Atípicos: un valor que no está entre los de los decretos de la especie ni en el patrón de sus otros eventos (±0,5 %). Si el control 2 ya
 *     lo marcó como distinto del decreto, no se repite. Sin nada con qué compararlo, no se inventa un patrón.
 *  5. Yahoo cambió el valor de un evento ya guardado (el mismo instante con otro valor): se muestra el anterior y el actual.
 * Las ventanas y la tolerancia son propuestas, POR CALIBRAR con datos reales (que se miran en local, sin llevarlos al repo).
 */
import { Prisma } from "@prisma/client";
import type { MovimientoTenencia } from "../plan/tenencia";
import { accionesAntesDelEvento } from "./acciones-a-fecha";
import { diaCot, diasEntreDias, fechaADia, sumarDiasDia } from "./fechas";
import { TIPO_FRACCION_ESCISION, type Decimal, type DecretoEntrada, type Dia, type FilaYahoo, type PagoCobrado } from "./tipos";

/** Días después del evento en que se busca el pago de Trii. Por calibrar con datos reales. */
export const VENTANA_COBRADO_DIAS = 45;
/** Días a cada lado del evento en que se busca la fecha ex de un decreto. Por calibrar con datos reales. */
export const VENTANA_DECRETO_DIAS = 5;
/** Días dentro de los que dos eventos de igual valor son un posible duplicado. Por calibrar con datos reales. */
export const VENTANA_DUPLICADO_DIAS = 7;
/** Tolerancia, en %, para decir que dos valores por acción son el mismo. Por calibrar con datos reales. */
export const TOLERANCIA_VALOR_PCT = 0.5;
const CENTAVOS = 2;
const CIEN = new Prisma.Decimal(100);

export interface EventoYahoo {
  /** Especie e instante exacto: único por evento. */
  readonly id: string;
  readonly instrumentoId: string;
  readonly instante: Date;
  /** El día de Colombia del instante. */
  readonly dia: Dia;
  /** El valor vigente: el de la fila traída más recientemente. */
  readonly valor: Decimal;
  /** Los valores anteriores del mismo instante (Yahoo lo corrigió), del más viejo al más reciente. */
  readonly anteriores: readonly Decimal[];
}

export type Hallazgo =
  | { readonly codigo: "CUADRA_DECRETO" }
  | { readonly codigo: "DECRETO_DISTINTO"; readonly decretoValores: readonly Decimal[] }
  | { readonly codigo: "CUADRA_COBRADO" }
  | { readonly codigo: "DIFERENCIA_COBRADO"; readonly esperado: Decimal; readonly cobrado: Decimal; readonly diferencia: Decimal }
  | { readonly codigo: "SIN_COBRO" }
  | { readonly codigo: "DUPLICADO"; readonly conDia: Dia }
  | { readonly codigo: "ATIPICO" }
  | { readonly codigo: "CAMBIO_VALOR"; readonly anterior: Decimal; readonly actual: Decimal };

export type CodigoHallazgo = Hallazgo["codigo"];

export interface EventoControlado {
  readonly evento: EventoYahoo;
  readonly hallazgos: readonly Hallazgo[];
}

export interface EntradaControles {
  readonly eventos: readonly EventoYahoo[];
  readonly cobrados: readonly PagoCobrado[];
  /** Los decretos que cuentan (vigentes y no anulados). */
  readonly decretos: readonly DecretoEntrada[];
  readonly movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>;
}

const CUADRAN: ReadonlySet<CodigoHallazgo> = new Set(["CUADRA_DECRETO", "CUADRA_COBRADO"]);

/** ¿El hallazgo pide verificar algo? Lo que cuadra, no. */
export const requiereVerificar = (h: Hallazgo): boolean => !CUADRAN.has(h.codigo);

const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** ¿Los dos valores por acción son el mismo, dentro de la tolerancia (relativa al mayor)? */
function mismoValor(a: Decimal, b: Decimal): boolean {
  const mayor = a.gt(b) ? a : b;
  return a.sub(b).abs().lte(mayor.mul(TOLERANCIA_VALOR_PCT).div(CIEN));
}

/** Una fila por evento (especie e instante exacto): la traída más recientemente, con los valores anteriores del mismo instante. */
export function eventosVigentes(filas: readonly FilaYahoo[]): EventoYahoo[] {
  const grupos = new Map<string, FilaYahoo[]>();
  for (const f of filas) {
    const clave = `${f.instrumentoId}@${f.instante.getTime()}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
  }
  return [...grupos]
    .map(([id, delEvento]): EventoYahoo => {
      const porTraida = [...delEvento].sort((a, b) => a.traidoEn.getTime() - b.traidoEn.getTime() || comparar(a.valor.toString(), b.valor.toString()));
      const vigente = porTraida[porTraida.length - 1]!;
      return { id, instrumentoId: vigente.instrumentoId, instante: vigente.instante, dia: diaCot(vigente.instante), valor: vigente.valor, anteriores: porTraida.slice(0, -1).map((f) => f.valor) };
    })
    .sort((a, b) => a.instante.getTime() - b.instante.getTime() || comparar(a.instrumentoId, b.instrumentoId));
}

function contraElDecreto(e: EventoYahoo, decretos: readonly DecretoEntrada[]): Hallazgo | null {
  const cercanos = decretos.filter((d) => Math.abs(diasEntreDias(e.dia, fechaADia(d.fechaEx))) <= VENTANA_DECRETO_DIAS);
  if (cercanos.length === 0) return null;
  if (cercanos.some((d) => mismoValor(e.valor, d.valorPorAccion))) return { codigo: "CUADRA_DECRETO" };
  const valores = [...new Map(cercanos.map((d) => [d.valorPorAccion.toString(), d.valorPorAccion] as const)).values()].sort((a, b) => a.cmp(b));
  return { codigo: "DECRETO_DISTINTO", decretoValores: valores };
}

/** Los eventos de la especie con acciones el día anterior, del más viejo al más reciente: los únicos que pueden quedarse con un cobro. */
function conAcciones(eventos: readonly EventoYahoo[], movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>): EventoYahoo[] {
  return eventos
    .filter((e) => accionesAntesDelEvento(movimientos.get(e.instrumentoId) ?? [], e.dia) > 0n)
    .sort((a, b) => a.instante.getTime() - b.instante.getTime() || comparar(a.id, b.id));
}

/** El evento dueño de un cobro: el más reciente (con acciones) que ya ocurrió y que lo alcanza en su ventana. */
function duenoDelCobro(pago: PagoCobrado, candidatos: readonly EventoYahoo[]): EventoYahoo | undefined {
  const dia = fechaADia(pago.fechaPago);
  const ocurridos = candidatos.filter((e) => e.dia <= dia);
  const reciente = ocurridos[ocurridos.length - 1];
  return reciente !== undefined && dia <= sumarDiasDia(reciente.dia, VENTANA_COBRADO_DIAS) ? reciente : undefined;
}

/** Id del evento → los cobros que le tocan. Cada cobro llega a lo sumo a un evento. */
function asignarCobros(entrada: EntradaControles): Map<string, PagoCobrado[]> {
  const candidatos = porEspecie(conAcciones(entrada.eventos, entrada.movimientos));
  return entrada.cobrados
    .filter((p) => p.tipo !== TIPO_FRACCION_ESCISION)
    .reduce((m, p) => {
      const dueno = duenoDelCobro(p, candidatos.get(p.instrumentoId) ?? []);
      return dueno === undefined ? m : m.set(dueno.id, [...(m.get(dueno.id) ?? []), p]);
    }, new Map<string, PagoCobrado[]>());
}

function contraLoCobrado(e: EventoYahoo, pagos: readonly PagoCobrado[], movimientos: readonly MovimientoTenencia[]): Hallazgo | null {
  const acciones = accionesAntesDelEvento(movimientos, e.dia);
  if (acciones <= 0n) return null;
  if (pagos.length === 0) return { codigo: "SIN_COBRO" };
  const esperado = e.valor.mul(acciones.toString()).toDecimalPlaces(CENTAVOS, Prisma.Decimal.ROUND_HALF_UP);
  const cobrado = pagos.reduce((s, p) => s.add(p.montoNeto), new Prisma.Decimal(0)).toDecimalPlaces(CENTAVOS, Prisma.Decimal.ROUND_HALF_UP);
  const diferencia = cobrado.sub(esperado);
  return diferencia.isZero() ? { codigo: "CUADRA_COBRADO" } : { codigo: "DIFERENCIA_COBRADO", esperado, cobrado, diferencia };
}

function duplicado(e: EventoYahoo, deLaEspecie: readonly EventoYahoo[]): Hallazgo | null {
  const otro = deLaEspecie.find((o) => o.id !== e.id && o.valor.eq(e.valor) && Math.abs(diasEntreDias(e.dia, o.dia)) <= VENTANA_DUPLICADO_DIAS);
  return otro ? { codigo: "DUPLICADO", conDia: otro.dia } : null;
}

function atipico(e: EventoYahoo, deLaEspecie: readonly EventoYahoo[], decretosDeLaEspecie: readonly DecretoEntrada[]): Hallazgo | null {
  const referencia = [...decretosDeLaEspecie.map((d) => d.valorPorAccion), ...deLaEspecie.filter((o) => o.id !== e.id).map((o) => o.valor)];
  if (referencia.length === 0) return null;
  return referencia.some((v) => mismoValor(e.valor, v)) ? null : { codigo: "ATIPICO" };
}

function porEspecie<T extends { readonly instrumentoId: string }>(filas: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.instrumentoId, [...(m.get(f.instrumentoId) ?? []), f]);
  return m;
}

export function controlar(entrada: EntradaControles): EventoControlado[] {
  const eventos = porEspecie(entrada.eventos);
  const decretos = porEspecie(entrada.decretos);
  const cobros = asignarCobros(entrada);
  return entrada.eventos.map((e): EventoControlado => {
    const deLaEspecie = eventos.get(e.instrumentoId) ?? [];
    const dec = contraElDecreto(e, decretos.get(e.instrumentoId) ?? []);
    const cambio: Hallazgo | null = e.anteriores.length > 0 ? { codigo: "CAMBIO_VALOR", anterior: e.anteriores[e.anteriores.length - 1]!, actual: e.valor } : null;
    const hallazgos = [
      dec,
      contraLoCobrado(e, cobros.get(e.id) ?? [], entrada.movimientos.get(e.instrumentoId) ?? []),
      duplicado(e, deLaEspecie),
      dec?.codigo === "DECRETO_DISTINTO" ? null : atipico(e, deLaEspecie, decretos.get(e.instrumentoId) ?? []),
      cambio,
    ].filter((h): h is Hallazgo => h !== null);
    return { evento: e, hallazgos };
  });
}
