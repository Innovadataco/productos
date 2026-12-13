/**
 * S4 · el veredicto de /operar (frente R, D-035: «el sistema calcula, la IA opina»). Puro; solo códigos y datos, ningún texto
 * de pantalla. Precedencia (la primera que aplica):
 *   1 NO por regla dura (menor que el mínimo de su plan; NO_COMPRAR, NO_VENDER o NO_TOCAR según el lado, con el texto de la regla; regla
 *     contraria tocada): no necesita tarifa ni probabilidad, y el NO cita TODAS las que aplican, en ese orden;
 *   2 SIN_VEREDICTO si falta tarifa, historia o cierres (nunca un NO inventado);
 *   3 ESPERAR hasta que el precio llegue al nivel (regla de la misma acción con NIVEL_NO_ALCANZADO);
 *   4 ESPERAR hasta la fecha ex: SOLO una VENTA bajo el equilibrio (ganancia realizada < 0) cuyo dividendo pendiente, que
 *     dejaría de cobrar con certeza (NO_CUMPLE), cubre esa diferencia. POR_VERIFICAR o venta sobre el equilibrio: solo dato;
 *   5 ESPERAR si P(superar el equilibrio a 3 meses) < umbral (el igual no es baja), SOLO en una COMPRA: en una VENTA la
 *     probabilidad es un dato (`datos.probabilidad`, la de dar más neto que vender hoy), no frena (decisión de producto, D1 del hallazgo 16);
 *   6 SÍ.
 */
import { Prisma } from "@prisma/client";
import type { EfectoDelDividendo } from "./dividendo";
import type { AccionProhibe, AmbitoMinimo, EstadoPlan } from "./plan";
import type { PlazoMinimo } from "./plazo";
import type { DecisionProbabilidad } from "./probabilidad";
import { HORIZONTE_VEREDICTO_MESES, VERSION_VEREDICTO } from "./parametros";
import type { LadoSimulado } from "../simulador/tipos";

export type CodigoVeredicto = "SI" | "NO" | "ESPERAR" | "SIN_VEREDICTO";
export type Motivo =
  | { readonly codigo: "MENOR_QUE_MINIMO"; readonly aplica: AmbitoMinimo; readonly nivel: string; readonly reglaId: string }
  | { readonly codigo: "PLAN_PROHIBE"; readonly reglaId: string; readonly accion: AccionProhibe; readonly texto: string }
  | { readonly codigo: "REGLA_CONTRARIA_TOCADA"; readonly reglaId: string; readonly nivel: string }
  | { readonly codigo: "SIN_TARIFA" }
  | { readonly codigo: "HISTORIA_CORTA"; readonly dias: number }
  | { readonly codigo: "SIN_CIERRES" }
  | { readonly codigo: "NIVEL_NO_ALCANZADO"; readonly reglaId: string; readonly nivel: string }
  | { readonly codigo: "DIVIDENDO_PENDIENTE"; readonly fechaEx: string; readonly bruto: string; readonly diferencia: string }
  | { readonly codigo: "PROBABILIDAD_BAJA"; readonly probabilidad: number; readonly umbral: number };
export type Espera = { readonly tipo: "NIVEL"; readonly nivel: string } | { readonly tipo: "FECHA_EX"; readonly fechaEx: string };
export interface DividendoPendiente {
  readonly fechaEx: string;
  readonly cobra: "CUMPLE" | "NO_CUMPLE" | "POR_VERIFICAR";
  readonly brutoQueDejaDeCobrar: string | null;
  readonly brutoQuePodriaDejarDeCobrar: string | null;
}
/** Contra qué se mide `datos.probabilidad`: el neto de vender hoy (VENTA) o el precio de equilibrio (COMPRA). Viaja con el dato. */
export type ReferenciaProbabilidad = "NETO_HOY" | "EQUILIBRIO";
export interface DatosVeredicto {
  readonly probabilidad: number | null;
  /** Siempre presente, también cuando la probabilidad es null: dice cuál habría sido. */
  readonly referencia: ReferenciaProbabilidad;
  readonly umbral: number;
  readonly dividendoPendiente: DividendoPendiente | null;
  /** Solo en una COMPRA con SÍ o ESPERAR: la primera fecha en que vale la pena; null en cualquier otro caso. */
  readonly plazoMinimo: PlazoMinimo | null;
}
export interface Veredicto {
  readonly version: string;
  readonly horizonteMeses: number;
  readonly veredicto: CodigoVeredicto;
  readonly motivos: readonly Motivo[];
  readonly espera: Espera | null;
  readonly datos: DatosVeredicto;
}
export interface EntradaVeredicto {
  readonly lado: LadoSimulado;
  readonly sinTarifa: boolean;
  /** null solo cuando no hay tarifa (no se calculó). */
  readonly decision: DecisionProbabilidad | null;
  /** VENTA con tarifa: la ganancia realizada; si no, null. */
  readonly gananciaRealizada: Prisma.Decimal | null;
  readonly dividendo: EfectoDelDividendo;
  readonly plan: EstadoPlan;
  /** De `calcularTodo` (solo una COMPRA lo trae); opcional: sin él, null. */
  readonly plazoMinimo?: PlazoMinimo | null;
}

const congelar = <T extends object>(x: T): Readonly<T> => Object.freeze(x);
const fechaTexto = (d: Date): string => d.toISOString().slice(0, 10);

function exigirUmbral(umbral: number): void {
  if (typeof umbral !== "number" || !Number.isFinite(umbral) || umbral < 0 || umbral > 1) throw new RangeError("El umbral debe estar entre 0 y 1.");
}

const probabilidadDe = (d: DecisionProbabilidad | null): number | null =>
  d?.estado === "OK" ? (d.horizontes.find((h) => h.mes === HORIZONTE_VEREDICTO_MESES)?.probabilidad ?? null) : null;

function pendienteDe(e: EntradaVeredicto): DividendoPendiente | null {
  const div = e.dividendo;
  if (e.lado !== "VENDER" || div.tipo !== "CON_DECRETO") return null;
  if (!div.calendarioCubreLaEx) return congelar({ fechaEx: fechaTexto(div.fechaEx), cobra: "POR_VERIFICAR", brutoQueDejaDeCobrar: null, brutoQuePodriaDejarDeCobrar: null });
  return congelar({
    fechaEx: fechaTexto(div.fechaEx),
    cobra: div.cobra,
    brutoQueDejaDeCobrar: div.brutoQueDejaDeCobrar?.toFixed() ?? null,
    brutoQuePodriaDejarDeCobrar: div.brutoQuePodriaDejarDeCobrar?.toFixed() ?? null,
  });
}

/** 1 · las reglas duras: el mínimo violado, las prohibiciones por lado y las reglas contrarias tocadas (todas las que aplican). */
function reglasDuras(plan: EstadoPlan): Motivo[] {
  const minimo: Motivo[] = plan.minimo.estado === "MENOR_QUE_MINIMO"
    ? [{ codigo: "MENOR_QUE_MINIMO", aplica: plan.minimo.aplica, nivel: plan.minimo.nivel, reglaId: plan.minimo.reglaId }]
    : [];
  const prohibe = plan.prohibiciones.map((p): Motivo => ({ codigo: "PLAN_PROHIBE", reglaId: p.reglaId, accion: p.accion, texto: p.texto }));
  return [...minimo, ...prohibe, ...plan.contrariasTocadas.map((r): Motivo => ({ codigo: "REGLA_CONTRARIA_TOCADA", reglaId: r.reglaId, nivel: r.nivel }))];
}

/** Los niveles no alcanzados, el MÁS CERCANO al precio primero (distancia absoluta; a igual distancia, el orden del plan). */
function nivelesPorCercania(plan: EstadoPlan): EstadoPlan["nivelesNoAlcanzados"] {
  const distancia = (n: EstadoPlan["nivelesNoAlcanzados"][number]): Prisma.Decimal => new Prisma.Decimal(n.distanciaPct).abs();
  return [...plan.nivelesNoAlcanzados].sort((a, b) => distancia(a).cmp(distancia(b)));
}

/** 2 · lo que falta para calcular. */
function faltantes(e: EntradaVeredicto): Motivo[] {
  if (e.sinTarifa) return [{ codigo: "SIN_TARIFA" }];
  if (e.decision === null) throw new RangeError("Falta la decisión: solo puede ser null sin tarifa.");
  if (e.decision.estado === "HISTORIA_CORTA") return [{ codigo: "HISTORIA_CORTA", dias: e.decision.dias }];
  return e.decision.estado === "SIN_CIERRES" ? [{ codigo: "SIN_CIERRES" }] : [];
}

/** 4 · venta bajo el equilibrio y el dividendo que deja de cobrar con certeza cubre la diferencia. */
function esperaPorDividendo(e: EntradaVeredicto): { motivo: Motivo; espera: Espera } | null {
  const div = e.dividendo;
  const perdida = e.gananciaRealizada;
  if (e.lado !== "VENDER" || perdida === null || !perdida.lt(0)) return null;
  if (div.tipo !== "CON_DECRETO" || !div.calendarioCubreLaEx || div.cobra !== "NO_CUMPLE" || div.brutoQueDejaDeCobrar === null) return null;
  if (div.brutoQueDejaDeCobrar.lt(perdida.neg())) return null;
  const fechaEx = fechaTexto(div.fechaEx);
  return { motivo: { codigo: "DIVIDENDO_PENDIENTE", fechaEx, bruto: div.brutoQueDejaDeCobrar.toFixed(), diferencia: perdida.neg().toFixed() }, espera: { tipo: "FECHA_EX", fechaEx } };
}

function salida(v: CodigoVeredicto, motivos: readonly Motivo[], espera: Espera | null, datos: DatosVeredicto): Veredicto {
  return congelar({
    version: VERSION_VEREDICTO, horizonteMeses: HORIZONTE_VEREDICTO_MESES, veredicto: v,
    motivos: congelar(motivos.map((m) => congelar({ ...m }))), espera: espera === null ? null : congelar({ ...espera }),
    datos: v === "SI" || v === "ESPERAR" ? datos : congelar({ ...datos, plazoMinimo: null }),
  });
}

export function veredicto(e: EntradaVeredicto, umbral: number): Veredicto {
  exigirUmbral(umbral);
  const probabilidad = probabilidadDe(e.decision);
  const referencia: ReferenciaProbabilidad = e.lado === "VENDER" ? "NETO_HOY" : "EQUILIBRIO";
  const datos = congelar({ probabilidad, referencia, umbral, dividendoPendiente: pendienteDe(e), plazoMinimo: e.lado === "COMPRAR" ? (e.plazoMinimo ?? null) : null });
  const duras = reglasDuras(e.plan);
  if (duras.length > 0) return salida("NO", duras, null, datos);
  const falta = faltantes(e);
  if (falta.length > 0) return salida("SIN_VEREDICTO", falta, null, datos);
  const niveles = nivelesPorCercania(e.plan);
  if (niveles.length > 0) {
    const motivos = niveles.map((n): Motivo => ({ codigo: "NIVEL_NO_ALCANZADO", reglaId: n.reglaId, nivel: n.nivel }));
    return salida("ESPERAR", motivos, { tipo: "NIVEL", nivel: niveles[0]!.nivel }, datos);
  }
  const dividendo = esperaPorDividendo(e);
  if (dividendo !== null) return salida("ESPERAR", [dividendo.motivo], dividendo.espera, datos);
  if (e.lado === "COMPRAR" && probabilidad !== null && probabilidad < umbral) return salida("ESPERAR", [{ codigo: "PROBABILIDAD_BAJA", probabilidad, umbral }], null, datos);
  return salida("SI", [], null, datos);
}
