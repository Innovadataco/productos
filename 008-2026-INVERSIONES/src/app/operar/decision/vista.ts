/**
 * S5a · de ResultadoCalculo (códigos y cifras en texto, src/operar/decision/calcular.ts) a filas de texto para la pantalla de «Lo
 * que calcula el sistema». D-039 fase 1: a la vista, las líneas del boceto v2 (COMPRA: Paga, su desglose, para no perder y el escenario a
 * 3 meses; VENTA: Recibe, la ganancia real y el escenario a 3 meses) y, aparte, lo que va plegado. D-039 fase 2 (E2'): las cifras de dinero salen de las SEÑALES
 * (`senales`: Paga y su desglose y Recibe de la 2, Para no perder de la 3, Ganancia real de la 4 y, B5, el escenario a 3 meses de la 8) y no del motor; del detalle salen «equilibrio», «dividendo» y la punta
 * (D5: las dicen las señales 3, 1 y 7), y queda la probabilidad (B5: el % por plazo es el de la señal 8). Puro y determinista; todo texto sale de textos.ts y las cifras se escriben con los formatos del tablero (sin
 * Intl, igual en servidor y navegador). Lo arma el SERVIDOR (solo el dueño) y viaja solo esto: ni el resultado crudo ni campos que no se pintan.
 */
import { Prisma } from "@prisma/client";
import type { ResultadoCalculo } from "@/operar/decision/calcular";
import type { LineaSenalDueno } from "@/operar/guardadas/dto-dueno";
import { PLAZO_PRINCIPAL_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import type { EstadoSenal } from "@/operar/senales/tipos";
import { fecha } from "../../tablero/formato";
import { insuficienteDe, leerOcho, senalesCumplenForma, type SenalesParaVista } from "./vista-senales";
import { aCentavos, pctEscenario, pesos, pesosAbs, porcentajeDe, signoDe } from "./formato";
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

/** El escenario malo por plazo: la ganancia neta del p5, solo en los plazos con dato en la 8 (`meses`). */
function escenarioMalo(r: ResultadoCalculo, meses: ReadonlySet<number>): readonly FilaDecision[] {
  const e = r.escenarios as unknown as (Calidad & { readonly horizontes?: readonly Escenario[] | null }) | null | undefined;
  if (e == null || insuficiente(e)) return [];
  const dice = r.lado === "VENDER" ? T.escenarioMaloVenta : T.escenarioMalo;
  return (e.horizontes ?? []).filter((h) => meses.has(h.mes)).map((h) => fila(T.rotuloEscenarioMalo(T.plazo(h.mes)), dice(signoDe(h.gananciaP5), pesosAbs(h.gananciaP5))));
}

/** El lado de la orden en el vocabulario de la señal 8. */
const ladoDe = (r: ResultadoCalculo): "COMPRA" | "VENTA" => (r.lado === "VENDER" ? "VENTA" : "COMPRA");

/**
 * La sección «Probabilidad» (B5 · D-B5-2): el % por plazo es el de la señal 8, con el MISMO formateador que la línea principal; la mediana y el rango salen del motor solo en los plazos con dato en la 8; un plazo
 * insuficiente dice su texto (cierres y mínimo del valor, sin cifras); con la 8 sin dato, una sola fila con su motivo. Si el motor no trae ese plazo, la fila dice solo el %.
 */
function probabilidad(r: ResultadoCalculo, senales: SenalesParaVista | null): readonly FilaDecision[] {
  const ocho = leerOcho(senales, ladoDe(r));
  if (ocho.tipo === "SIN_DATO") return [fila(null, ocho.texto)];
  const d = r.decision as unknown as Decision | null;
  const motor = d !== null && d.estado === "OK" ? d.horizontes ?? [] : [];
  const nota = r.lado === "COMPRAR" ? T.NOTA_COMPRA : T.NOTA_VENTA;
  const filaDe = r.lado === "COMPRAR" ? T.filaPlazo : T.filaPlazoVenta;
  const plazos = ocho.valor.plazos.map((p) => {
    if (p.estado !== "OK") return fila(T.plazo(p.meses), insuficienteDe(p));
    const pct = pctEscenario(p.probabilidadPct);
    const h = motor.find((x) => x.mes === p.meses);
    return fila(T.plazo(p.meses), h === undefined ? pct : filaDe(pct, pesos(h.ganancia.mediana), pesos(h.ganancia.p5), pesos(h.ganancia.p95)));
  });
  return [fila(null, nota), ...plazos, ...escenarioMalo(r, new Set(ocho.valor.plazos.filter((p) => p.estado === "OK").map((p) => p.meses)))];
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
const DOS_DECIMALES = 2;
const UN_DECIMAL = 1;
const CIEN = 100;
interface OrdenLlega { readonly valor: string }

/** La 8 a 3 meses para la línea principal: su % (formateador único) y su referencia; null si no hay 8 con valor del lado de la orden o su plazo de 3 meses no tiene dato (D4: nunca se vuelve al motor). */
function ochoA3Meses(senales: SenalesParaVista | null, lado: "COMPRA" | "VENTA"): { readonly pct: string; readonly referencia: string } | null {
  const ocho = leerOcho(senales, lado);
  if (ocho.tipo !== "VALOR") return null;
  const plazo = ocho.valor.plazos.find((p) => p.meses === PLAZO_PRINCIPAL_ESCENARIOS);
  return plazo === undefined || plazo.estado !== "OK" ? null : { pct: pctEscenario(plazo.probabilidadPct), referencia: ocho.valor.referencia };
}
/** Las dos cifras son la misma a centavos (la que la zona muestra): nunca dos $ distintos en pantalla. Un texto que no es número no es igual a nada. */
function mismaCifra(a: string, b: string): boolean {
  const x = aCentavos(a);
  const y = aCentavos(b);
  return x !== null && y !== null && x.eq(y);
}

const cifra = (clave: ClaveCifra, texto: string, grande?: true): CifraDecision => ({ clave, texto, ...(grande === undefined ? {} : { grande }) });
const aDecimalONull = (valor: string | null | undefined): Prisma.Decimal | null => (valor == null || aCentavos(valor) === null ? null : new Prisma.Decimal(valor.trim()));

type ConValor<C extends LineaSenalDueno["clave"]> = Extract<LineaSenalDueno, { readonly clave: C; readonly estado: Exclude<EstadoSenal, "SIN_DATO"> }>;
/** La señal de esa clave con valor (INFORMATIVA, o con aviso o sin aviso, de la v6, que traen el mismo valor y más), o null si falta, está sin dato o las señales se degradaron. */
function conValor<C extends LineaSenalDueno["clave"]>(senales: SenalesParaVista | null, clave: C): ConValor<C> | null {
  const s = senales?.lista.find((x) => x.clave === clave);
  return s === undefined || s.estado === "SIN_DATO" ? null : (s as ConValor<C>);
}

/** COMPRA: Paga (orden + comisión de la señal 2), su desglose, el precio para no perder (señal 3) y el escenario a 3 meses (sale de la señal 8, no del motor). */
function cifrasCompra(r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] {
  const valorOrden = aDecimalONull((r.orden as unknown as OrdenLlega).valor);
  const com = conValor(senales, "comision");
  const comision = com === null ? null : aCentavos(com.valor.total); // a centavos UNA vez (HALF_UP): la misma cifra va a la señal 2, al desglose y a la cuenta
  const paga = valorOrden === null || comision === null ? null : valorOrden.add(comision);
  const noPerder = conValor(senales, "no-perder");
  // B5 · D4: la línea sale de la 8 (nunca del motor). Su referencia es el precio para no perder: solo se dice si es la MISMA cifra (a centavos) que la zona muestra en «Para no perder» (la señal 3). Si no, «sin dato».
  const ocho = ochoA3Meses(senales, "COMPRA");
  const dice = ocho !== null && noPerder !== null && mismaCifra(noPerder.valor.precio, ocho.referencia) ? ocho : null;
  const desglose = com !== null && valorOrden !== null && comision !== null
    ? [cifra("desglose", T.desglose(pesos(valorOrden.toFixed()), pesos(comision.toFixed()), porcentajeDe(new Prisma.Decimal(com.valor.pct).div(CIEN), DOS_DECIMALES, false)))]
    : [];
  return [
    cifra("paga", paga === null ? T.PAGA_SIN_DATO : T.paga(pesos(paga.toFixed())), true),
    ...desglose,
    cifra("no-perder", noPerder === null ? T.NO_PERDER_SIN_DATO : T.noPerder(pesos(noPerder.valor.precio), porcentajeDe(new Prisma.Decimal(noPerder.valor.distanciaPct).div(CIEN), UN_DECIMAL, true))),
    cifra("escenario", dice === null ? T.ESCENARIO_COMPRA_SIN_DATO : T.escenarioCompra(dice.pct, pesos(dice.referencia))),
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

/** VENTA: Recibe (orden menos la comisión de la señal 2), la ganancia real (señal 4) y el escenario a 3 meses (sale de la señal 8, no del motor). */
function cifrasVenta(r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] {
  const valorOrden = aDecimalONull((r.orden as unknown as OrdenLlega).valor);
  const com = conValor(senales, "comision");
  const comision = com === null ? null : aCentavos(com.valor.total); // a centavos UNA vez (HALF_UP): la misma cifra va a la señal 2, al desglose y a la cuenta
  const recibe = valorOrden === null || comision === null ? null : valorOrden.sub(comision);
  // B5 · D4: la línea sale de la 8; su referencia (lo que recibe hoy, a centavos) debe ser la MISMA cifra que «Recibe». Si no cuadran, «sin dato»: el origen (la 8) usa la comisión de la señal 2 a centavos, así que no es lo normal.
  const ocho = ochoA3Meses(senales, "VENTA");
  const dice = ocho !== null && recibe !== null && mismaCifra(recibe.toFixed(), ocho.referencia) ? ocho : null;
  return [
    cifra("recibe", recibe === null ? T.RECIBE_SIN_DATO : T.recibe(pesos(recibe.toFixed())), true),
    cifra("ganancia", lineaGanancia(senales)),
    cifra("escenario", dice === null ? T.ESCENARIO_VENTA_SIN_DATO : T.escenarioVenta(dice.pct, pesos(dice.referencia))),
  ];
}

const cifras = (r: ResultadoCalculo, senales: SenalesParaVista | null): readonly CifraDecision[] => (r.lado === "VENDER" ? cifrasVenta(r, senales) : cifrasCompra(r, senales));

/** `senales`: las del dueño (null si se degradaron: las cifras de dinero dicen «sin dato»). */
export function aVistaDecision(r: ResultadoCalculo, senales: SenalesParaVista | null): VistaDecision {
  const validas = senales !== null && senalesCumplenForma(senales) ? senales : null; // MEDIO 1: señales mal formadas = degradadas, también en las cifras
  const porCobrar = filasPorCobrar(r);
  const secciones: readonly SeccionDecision[] = [
    { clave: "probabilidad", titulo: T.PROBABILIDAD, filas: probabilidad(r, validas) },
    ...(porCobrar.length === 0 ? [] : [{ clave: "dividendo" as const, titulo: T.DIVIDENDO, filas: porCobrar }]),
  ];
  return { cifras: cifras(r, validas), secciones, tick: bloqueTick(r) };
}
