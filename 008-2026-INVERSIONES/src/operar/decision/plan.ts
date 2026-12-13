/**
 * S4 · estado estructurado del plan frente a una orden (frente R, «el sistema calcula, la IA opina»). Puro; solo códigos.
 * Sobre `reglasAfectadas` (lo que la orden toca) y las reglas del plan (lo que no toca también cuenta: un nivel no
 * alcanzado, o el mínimo de la especie que manda sobre el del portafolio).
 * Mínimo por orden: si la especie tiene su propia regla de monto, MANDA la de la especie (la más específica); si no, la del
 * portafolio. Las excepciones del mínimo viven en el texto libre de la regla (`detalle`): NUNCA se lee ni se devuelve (riesgo
 * de inyección); se informa el código EXCEPCIONES POR_VERIFICAR.
 * Reglas duras por lado (condición NINGUNA, especie de la orden, vigentes): NO_COMPRAR frena la COMPRA, NO_VENDER la VENTA y NO_TOCAR las
 * dos; NO_ACTUAR no tiene efecto. Gana sobre la prohibición una condicional de la MISMA especie y del MISMO lado de la orden cuyo nivel se
 * cumple (el precio de la orden toca el nivel o está en él, como `estadoDelNivel`). De estas reglas, y solo de ellas, se cita el texto
 * libre (`detalle`), ya limpio (sin controles ni saltos) y con tope de largo, para que el veredicto diga el porqué; se muestra como texto, nunca se interpreta.
 */
import type { Prisma } from "@prisma/client";
import { estadoDelNivel } from "@/plan/niveles";
import { rigeHoy } from "../simulador/reglas";
import type { OperacionSimulada, ReglaSimulada, Simulacion } from "../simulador/tipos";

export type AmbitoMinimo = "ESPECIE" | "PORTAFOLIO";
export type MinimoPlan =
  | { readonly estado: "SIN_MINIMO" }
  | { readonly estado: "CUMPLE"; readonly aplica: AmbitoMinimo; readonly nivel: string }
  | { readonly estado: "MENOR_QUE_MINIMO"; readonly aplica: AmbitoMinimo; readonly nivel: string; readonly reglaId: string; readonly excepciones: "POR_VERIFICAR" };
export interface ReglaDeNivel {
  readonly reglaId: string;
  readonly condicion: "CIERRE_BAJO" | "CIERRE_SOBRE";
  readonly nivel: string;
}
/** Un nivel de la misma acción que el precio todavía no alcanza; `distanciaPct` (con signo) es la de `estadoDelNivel`. */
export interface NivelNoAlcanzado extends ReglaDeNivel {
  readonly distanciaPct: string;
}
export type AccionProhibe = "NO_COMPRAR" | "NO_VENDER" | "NO_TOCAR";
/** Una regla dura por lado que rige sobre la orden: su id, lo que prohíbe y su texto (limpio y acotado). */
export interface Prohibicion {
  readonly reglaId: string;
  readonly accion: AccionProhibe;
  readonly texto: string;
}
export type CodigoEstadoPlan = "MENOR_QUE_MINIMO" | "PLAN_PROHIBE" | "REGLA_CONTRARIA_TOCADA" | "NIVEL_NO_ALCANZADO" | "EN_REGLA" | "SIN_REGLA";
export interface EstadoPlan {
  readonly estado: CodigoEstadoPlan;
  readonly minimo: MinimoPlan;
  readonly nivelesNoAlcanzados: readonly NivelNoAlcanzado[];
  readonly contrariasTocadas: readonly ReglaDeNivel[];
  /** Las reglas duras por lado que rigen sobre esta orden (ninguna si una condicional del mismo lado se cumple). */
  readonly prohibiciones: readonly Prohibicion[];
}

/** Congela el objeto y todo lo que contiene (el estado es de solo lectura). */
function congelar<T>(x: T): T {
  if (x !== null && typeof x === "object" && !Object.isFrozen(x)) {
    Object.values(x).forEach(congelar);
    Object.freeze(x);
  }
  return x;
}

type Afectadas = Pick<Simulacion, "reglasAfectadas">;
type Nivel = Prisma.Decimal;

const tocaPor = (sim: Afectadas, reglaId: string, tipo: string): boolean =>
  sim.reglasAfectadas.some((a) => a.regla.id === reglaId && a.afectaciones.some((x) => x.tipo === tipo));

/** La regla de monto con el nivel más alto (la más exigente). */
const masExigente = (reglas: readonly ReglaSimulada[]): ReglaSimulada =>
  reglas.reduce((a, b) => ((b.nivel as Nivel).gt(a.nivel as Nivel) ? b : a));

function minimoDe(sim: Afectadas, vigentes: readonly ReglaSimulada[], op: OperacionSimulada): MinimoPlan {
  const montos = vigentes.filter((r) => r.condicion === "MONTO_ORDEN_BAJO" && r.nivel !== null);
  const deEspecie = montos.filter((r) => r.instrumentoId === op.instrumentoId);
  const aplica: AmbitoMinimo = deEspecie.length > 0 ? "ESPECIE" : "PORTAFOLIO";
  const aplicables = aplica === "ESPECIE" ? deEspecie : montos.filter((r) => r.instrumentoId === null);
  if (aplicables.length === 0) return { estado: "SIN_MINIMO" };
  const violadas = aplicables.filter((r) => tocaPor(sim, r.id, "MONTO_ORDEN_BAJO"));
  if (violadas.length === 0) return { estado: "CUMPLE", aplica, nivel: (masExigente(aplicables).nivel as Nivel).toFixed() };
  const regla = masExigente(violadas);
  return { estado: "MENOR_QUE_MINIMO", aplica, nivel: (regla.nivel as Nivel).toFixed(), reglaId: regla.id, excepciones: "POR_VERIFICAR" };
}

const esDeNivel = (r: ReglaSimulada): boolean => (r.condicion === "CIERRE_BAJO" || r.condicion === "CIERRE_SOBRE") && r.nivel !== null;
const aReglaDeNivel = (r: ReglaSimulada): ReglaDeNivel => ({ reglaId: r.id, condicion: r.condicion as ReglaDeNivel["condicion"], nivel: (r.nivel as Nivel).toFixed() });

/** Largo máximo del texto de una regla citado en el veredicto (con «…» si se cortó). */
export const MAX_TEXTO_REGLA = 280;
const CONTROLES = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2028\u2029\u2060\u2066-\u2069\uFEFF]+/g;

/** El texto libre de la regla, en una línea, sin controles ni marcas de dirección y con tope de largo. */
function textoCitado(detalle: string): string {
  const limpio = detalle.replace(CONTROLES, " ").replace(/\s+/g, " ").trim();
  const puntos = Array.from(limpio); // por puntos de código: el corte no parte un par sustituto (un emoji)
  return puntos.length <= MAX_TEXTO_REGLA ? limpio : `${puntos.slice(0, MAX_TEXTO_REGLA - 1).join("").trimEnd()}…`;
}

const PROHIBE_A: Readonly<Record<AccionProhibe, readonly Op[]>> = { NO_COMPRAR: ["COMPRAR"], NO_VENDER: ["VENDER"], NO_TOCAR: ["COMPRAR", "VENDER"] };
type Op = OperacionSimulada["lado"];
const esProhibicion = (r: ReglaSimulada): r is ReglaSimulada & { readonly accion: AccionProhibe } => Object.hasOwn(PROHIBE_A, r.accion);

/** Una condicional de la especie, del lado de la orden, cuyo nivel se cumple (la misma `estadoDelNivel` de los niveles no alcanzados). */
function hayCondicionalQueSeCumple(deLaEspecie: readonly ReglaSimulada[], op: OperacionSimulada): boolean {
  return deLaEspecie.some((r) => {
    if (r.accion !== op.lado) return false;
    const frente = estadoDelNivel(r.condicion, r.nivel, op.precioLimite);
    return frente.estado === "TOCADA" || frente.estado === "EN_EL_NIVEL";
  });
}

function prohibicionesDe(vigentes: readonly ReglaSimulada[], deNivel: readonly ReglaSimulada[], op: OperacionSimulada): Prohibicion[] {
  const rigen = vigentes.filter((r) => r.instrumentoId === op.instrumentoId && r.condicion === "NINGUNA" && esProhibicion(r) && PROHIBE_A[r.accion as AccionProhibe].includes(op.lado));
  if (rigen.length === 0 || hayCondicionalQueSeCumple(deNivel, op)) return [];
  return rigen.map((r): Prohibicion => ({ reglaId: r.id, accion: r.accion as AccionProhibe, texto: textoCitado(r.detalle) }));
}

function codigoDe(minimo: MinimoPlan, prohibiciones: readonly Prohibicion[], contrarias: readonly ReglaDeNivel[], noAlcanzados: readonly NivelNoAlcanzado[], hayRegla: boolean): CodigoEstadoPlan {
  if (minimo.estado === "MENOR_QUE_MINIMO") return "MENOR_QUE_MINIMO";
  if (prohibiciones.length > 0) return "PLAN_PROHIBE";
  if (contrarias.length > 0) return "REGLA_CONTRARIA_TOCADA";
  if (noAlcanzados.length > 0) return "NIVEL_NO_ALCANZADO";
  return hayRegla ? "EN_REGLA" : "SIN_REGLA";
}

export function estadoDelPlan(simulacion: Afectadas, reglas: readonly ReglaSimulada[], op: OperacionSimulada, hoy: Date): EstadoPlan {
  const vigentes = reglas.filter((r) => rigeHoy(r, hoy) && (r.instrumentoId === null || r.instrumentoId === op.instrumentoId));
  const deLaEspecie = vigentes.filter((r) => r.instrumentoId === op.instrumentoId && esDeNivel(r));
  const mismaAccion = deLaEspecie.filter((r) => r.accion === op.lado);
  const noAlcanzados = mismaAccion.flatMap((r): NivelNoAlcanzado[] => {
    const frente = estadoDelNivel(r.condicion, r.nivel, op.precioLimite);
    return frente.estado === "A_DISTANCIA" ? [{ ...aReglaDeNivel(r), distanciaPct: frente.distanciaPct.toFixed() }] : [];
  });
  const contrarias = deLaEspecie.filter((r) => !esProhibicion(r) && r.accion !== op.lado && tocaPor(simulacion, r.id, "PRECIO_DEL_LADO_DEL_NIVEL")).map(aReglaDeNivel);
  const minimo = minimoDe(simulacion, vigentes, op);
  const prohibiciones = prohibicionesDe(vigentes, deLaEspecie, op);
  const hayRegla = vigentes.some((r) => esDeNivel(r) || (r.condicion === "MONTO_ORDEN_BAJO" && r.nivel !== null) || (r.condicion === "NINGUNA" && esProhibicion(r)));
  return congelar({ estado: codigoDe(minimo, prohibiciones, contrarias, noAlcanzados, hayRegla), minimo, nivelesNoAlcanzados: noAlcanzados, contrariasTocadas: contrarias, prohibiciones });
}
