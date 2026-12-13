/**
 * S5a · de ResultadoCalculo (códigos y cifras en texto, src/operar/decision/calcular.ts) a filas de texto para la pantalla de «Lo
 * que calcula el sistema». D-039 fase 1: a la vista, las líneas del boceto v2 (COMPRA: Paga, su desglose, para no perder y el escenario a
 * 3 meses; VENTA: Recibe, la ganancia real y el escenario a 3 meses) y, aparte, lo que va plegado. D-039 fase 2 (E2'): las cifras de dinero salen de las SEÑALES
 * (`senales`: Paga y su desglose y Recibe de la 2, Para no perder de la 3, Ganancia real de la 4) y no del motor; del detalle salen «equilibrio», «dividendo» y la punta
 * (D5: las dicen las señales 3, 1 y 7), y queda la probabilidad. Puro y determinista; todo texto sale de textos.ts y las cifras se escriben con los formatos del tablero (sin
 * Intl, igual en servidor y navegador). Lo arma el SERVIDOR (solo el dueño) y viaja solo esto: ni el resultado crudo ni campos que no se pintan.
 */
import { Prisma } from "@prisma/client";
import type { ResultadoCalculo } from "@/operar/decision/calcular";
import type { LineaSenalDueno } from "@/operar/guardadas/dto-dueno";
import type { EstadoSenal } from "@/operar/senales/tipos";
import { fecha } from "../../tablero/formato";
import { senalesCumplenForma, type SenalesParaVista } from "./vista-senales";
import { aCentavos, pesos, pesosAbs, porcentaje, porcentajeDe, signoDe } from "./formato";
import { TEXTOS as T } from "./textos";

/** D5 (E2', Líder 11:09): del detalle del dueño salen «equilibrio», el próximo dividendo (lo dicen las señales 3 y 1) y la punta (la 7); queda la probabilidad y, solo si hay una ex pasada con el pago pendiente, «dividendo» con sus filas de «por cobrar». */
export const ORDEN_SECCIONES = ["probabilidad", "dividendo"] as const;
export type ClaveSeccion = (typeof ORDEN_SECCIONES)[number];
export interface FilaDecision {
  readonly rotulo: string | null;
  readonly texto: string;
}
export interface SeccionDecision {
  readonly clave: ClaveSeccion;
  readonly titulo: string;
  readonly filas: readonly FilaDecision[];
}
/** Las líneas de la zona, en su orden. `grande`: la cifra de dinero (Paga o Recibe); el resto va en pequeño. */
export type ClaveCifra = "paga" | "desglose" | "no-perder" | "escenario" | "recibe" | "ganancia";
export interface CifraDecision {
  readonly clave: ClaveCifra;
  /** La línea completa, tal cual se pinta («Paga $ 1.838.900»). */
  readonly texto: string;
  readonly grande?: true;
}
/** El rótulo del salto de precio con que se redondearon los precios de la decisión; `enBorde` si alguno cae en un borde. La pantalla lo pinta UNA vez. */
export interface BloqueTick {
  readonly rotulo: string;
  readonly enBorde: boolean;
}
/** S-PUNTA · LEGADO: la punta ya no se arma en la vista (D5: la dice la señal 7); el tipo se conserva porque el DTO cerrado de la fila (dto-dueno.ts) todavía lo copia. */
export interface BloquePunta {
  readonly titulo: string;
  readonly filas: readonly FilaDecision[];
}
export interface VistaDecision {
  readonly cifras: readonly CifraDecision[];
  readonly secciones: readonly SeccionDecision[];
  /** Null cuando no hay precios redondeados (sin tarifa o con datos insuficientes). */
  readonly tick: BloqueTick | null;
  /** LEGADO (D5): ya no se produce; ver `BloquePunta`. */
  readonly punta?: BloquePunta;
}
/** Lo que viaja en la respuesta del dueño: la vista, o el motivo por el que no hay cifras (la pantalla lo dice distinto). */
export type SinCifras = "NO_CALCULADA" | "OCUPADO" | "PASA_DEL_TOPE";
export type DecisionRespuesta = VistaDecision | { readonly sinCifras: SinCifras };

const fila = (rotulo: string | null, texto: string): FilaDecision => ({ rotulo, texto });

const insuficiente = (c: { readonly calidad?: string }): boolean => c.calidad?.startsWith("DATOS") === true;
interface Calidad { readonly calidad?: string; readonly motivo?: string | null }

// ---- formas que llegan (el resultado de calcularTodo ya serializado)
interface EquilibrioLlega extends Calidad { readonly estado: string; readonly precioEquilibrio: string }
interface Horizonte { readonly mes: number; readonly probabilidad: number; readonly ganancia: { readonly mediana: string; readonly p5: string; readonly p95: string } }
interface Decision extends Calidad { readonly estado: string; readonly dias?: number; readonly horizontes?: readonly Horizonte[] }
interface Escenario { readonly mes: number; readonly gananciaP5: string }
/** La tabla del salto de precio con que se redondearon los precios del equilibrio y la recompra: un bloque aparte, que la pantalla pinta una sola vez. */
function bloqueTick(r: ResultadoCalculo): BloqueTick | null {
  const eq = r.equilibrio as unknown as EquilibrioLlega;
  if (eq.estado === "SIN_TARIFA" || insuficiente(eq)) return null;
  return { rotulo: r.tick.rotulo, enBorde: r.tick.enBorde };
}

/** El escenario malo por plazo: la ganancia neta del p5. */
function escenarioMalo(r: ResultadoCalculo): readonly FilaDecision[] {
  const e = r.escenarios as unknown as (Calidad & { readonly horizontes?: readonly Escenario[] | null }) | null | undefined;
  if (e == null || insuficiente(e)) return [];
  const dice = r.lado === "VENDER" ? T.escenarioMaloVenta : T.escenarioMalo;
  return (e.horizontes ?? []).map((h) => fila(T.rotuloEscenarioMalo(T.plazo(h.mes)), dice(signoDe(h.gananciaP5), pesosAbs(h.gananciaP5))));
}

function probabilidad(r: ResultadoCalculo): readonly FilaDecision[] {
  const d = r.decision as unknown as Decision | null;
  if (d === null || d.estado === "SIN_TARIFA") return [fila(null, T.SIN_TARIFA_PROBABILIDAD)];
  if (d.estado === "HISTORIA_CORTA") return [fila(null, T.historiaCorta(d.dias ?? 0))];
  if (d.estado !== "OK") return [fila(null, T.SIN_CIERRES)];
  const nota = r.lado === "COMPRAR" ? T.NOTA_COMPRA : T.NOTA_VENTA;
  const filaDe = r.lado === "COMPRAR" ? T.filaPlazo : T.filaPlazoVenta;
  const plazos = (d.horizontes ?? []).map((h) => fila(T.plazo(h.mes), filaDe(porcentaje(h.probabilidad), pesos(h.ganancia.mediana), pesos(h.ganancia.p5), pesos(h.ganancia.p95))));
  return [fila(null, nota), ...plazos, ...escenarioMalo(r)];
}


/** Un decreto con la ex vencida y el pago pendiente (18b): lo que cobra quien tenía las acciones a tiempo. NO_CUMPLE no se pinta: no es dinero ni pérdida. */
function filasPorCobrar(r: ResultadoCalculo): readonly FilaDecision[] {
  const lista = r.dividendoPorCobrar ?? [];
  return lista.flatMap((c): FilaDecision[] => {
    const pago = fecha(c.fechaPago);
    if (c.cobra === "CUMPLE" && c.bruto !== null) {
      return [fila(null, T.porCobrar(pesos(c.bruto), pago)), ...(c.brutoPorVerificar === null ? [] : [fila(null, T.porCobrarMasPorVerificar(pesos(c.brutoPorVerificar)))])];
    }
    return c.cobra === "POR_VERIFICAR" && c.brutoPorVerificar !== null ? [fila(null, T.porCobrarPorVerificar(pesos(c.brutoPorVerificar), pago))] : [];
  });
}

// ---- las líneas de la zona (boceto v2). Un dato que falta se dice («Paga: sin dato»), nunca se pinta como cero.
/** El plazo de la probabilidad que va a la vista: 3 meses. */
const MES_ESCENARIO = 3;
const DOS_DECIMALES = 2;
const UN_DECIMAL = 1;
const CIEN = 100;
interface OrdenLlega { readonly valor: string }

/** La probabilidad del mes 3 (con su referencia: el equilibrio en una compra, lo que recibe hoy en una venta); null si la decisión no se calculó. */
function probabilidadMes3(r: ResultadoCalculo): number | null {
  const d = r.decision as unknown as Decision | null;
  if (d === null || d.estado !== "OK") return null;
  return d.horizontes?.find((h) => h.mes === MES_ESCENARIO)?.probabilidad ?? null;
}

const cifra = (clave: ClaveCifra, texto: string, grande?: true): CifraDecision => ({ clave, texto, ...(grande === undefined ? {} : { grande }) });
const aDecimalONull = (valor: string | null | undefined): Prisma.Decimal | null => (valor == null || aCentavos(valor) === null ? null : new Prisma.Decimal(valor.trim()));

type ConValor<C extends LineaSenalDueno["clave"]> = Extract<LineaSenalDueno, { readonly clave: C; readonly estado: Exclude<EstadoSenal, "SIN_DATO"> }>;
/** La señal de esa clave con valor (INFORMATIVA, o con aviso o sin aviso, de la v6, que traen el mismo valor y más), o null si falta, está sin dato o las señales se degradaron. */
function conValor<C extends LineaSenalDueno["clave"]>(senales: SenalesParaVista | null, clave: C): ConValor<C> | null {
  const s = senales?.lista.find((x) => x.clave === clave);
  return s === undefined || s.estado === "SIN_DATO" ? null : (s as ConValor<C>);
}

/** COMPRA: Paga (orden + comisión de la señal 2), su desglose, el precio para no perder (señal 3) y el escenario a 3 meses (motor). */
function cifrasCompra(r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] {
  const eq = r.equilibrio as unknown as EquilibrioLlega;
  const valorOrden = aDecimalONull((r.orden as unknown as OrdenLlega).valor);
  const com = conValor(senales, "comision");
  const comision = com === null ? null : aCentavos(com.valor.total); // a centavos UNA vez (HALF_UP): la misma cifra va a la señal 2, al desglose y a la cuenta
  const paga = valorOrden === null || comision === null ? null : valorOrden.add(comision);
  const noPerder = conValor(senales, "no-perder");
  const equilibrioMotor = eq.estado === "CALCULADO" && !insuficiente(eq) ? aDecimalONull(eq.precioEquilibrio) : null;
  // D10 (a): la probabilidad se mide contra el equilibrio del motor; solo se dice si la señal 3 (lo que la zona muestra en «Para no perder») es ese mismo precio (igualdad numérica). Si no, «sin dato».
  const señal3 = noPerder === null ? null : aDecimalONull(noPerder.valor.precio);
  const p = equilibrioMotor === null || señal3 === null || !señal3.eq(equilibrioMotor) ? null : probabilidadMes3(r);
  const desglose = com !== null && valorOrden !== null && comision !== null
    ? [cifra("desglose", T.desglose(pesos(valorOrden.toFixed()), pesos(comision.toFixed()), porcentajeDe(new Prisma.Decimal(com.valor.pct).div(CIEN), DOS_DECIMALES, false)))]
    : [];
  return [
    cifra("paga", paga === null ? T.PAGA_SIN_DATO : T.paga(pesos(paga.toFixed())), true),
    ...desglose,
    cifra("no-perder", noPerder === null ? T.NO_PERDER_SIN_DATO : T.noPerder(pesos(noPerder.valor.precio), porcentajeDe(new Prisma.Decimal(noPerder.valor.distanciaPct).div(CIEN), UN_DECIMAL, true))),
    cifra("escenario", p === null || equilibrioMotor === null ? T.ESCENARIO_COMPRA_SIN_DATO : T.escenarioCompra(porcentaje(p), pesos(equilibrioMotor.toFixed()))),
  ];
}

/** «Ganancia real», «Pérdida real» o, si la cifra redondeada que se muestra da $ 0, «Sin ganancia ni pérdida»; de la señal 4 (costo promedio). */
function lineaGanancia(senales: SenalesParaVista | null): string {
  const g = conValor(senales, "ganancia-real");
  if (g === null || !g.valor.aplica) return T.GANANCIA_SIN_DATO;
  const signo = signoDe(g.valor.ganancia);
  if (signo === 0) return T.SIN_GANANCIA_NI_PERDIDA_REAL;
  return signo > 0 ? T.gananciaReal(pesosAbs(g.valor.ganancia)) : T.perdidaReal(pesosAbs(g.valor.ganancia));
}

/** VENTA: Recibe (orden menos la comisión de la señal 2), la ganancia real (señal 4) y el escenario a 3 meses (motor). */
function cifrasVenta(r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] {
  const valorOrden = aDecimalONull((r.orden as unknown as OrdenLlega).valor);
  const com = conValor(senales, "comision");
  const comision = com === null ? null : aCentavos(com.valor.total); // a centavos UNA vez (HALF_UP): la misma cifra va a la señal 2, al desglose y a la cuenta
  const recibe = valorOrden === null || comision === null ? null : valorOrden.sub(comision);
  const p = recibe === null ? null : probabilidadMes3(r);
  return [
    cifra("recibe", recibe === null ? T.RECIBE_SIN_DATO : T.recibe(pesos(recibe.toFixed())), true),
    cifra("ganancia", lineaGanancia(senales)),
    cifra("escenario", recibe === null || p === null ? T.ESCENARIO_VENTA_SIN_DATO : T.escenarioVenta(porcentaje(p), pesos(recibe.toFixed()))),
  ];
}

const cifras = (r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] => (r.lado === "VENDER" ? cifrasVenta(r, senales) : cifrasCompra(r, senales));

/** `senales`: las del dueño (null si se degradaron: las cifras de dinero dicen «sin dato»). */
export function aVistaDecision(r: ResultadoCalculo, senales: SenalesParaVista | null): VistaDecision {
  const validas = senales !== null && senalesCumplenForma(senales) ? senales : null; // MEDIO 1: señales mal formadas = degradadas, también en las cifras
  const porCobrar = filasPorCobrar(r);
  const secciones: readonly SeccionDecision[] = [
    { clave: "probabilidad", titulo: T.PROBABILIDAD, filas: probabilidad(r) },
    ...(porCobrar.length === 0 ? [] : [{ clave: "dividendo" as const, titulo: T.DIVIDENDO, filas: porCobrar }]),
  ];
  return { cifras: cifras(r, validas), secciones, tick: bloqueTick(r) };
}
