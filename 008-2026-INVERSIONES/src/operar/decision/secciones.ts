/**
 * S4 · cada sección del resultado de `calcularTodo` lleva su `calidad`: OK, o DATOS_INSUFICIENTES con su `motivo` (un código).
 * Con datos insuficientes NADA se calcula con esos datos: las cifras van en null, nunca un número a medias. Puro.
 */
import type { Prisma } from "@prisma/client";
import type { EfectoDelDividendo } from "./dividendo";
import type { Calculo, EquilibrioCompra } from "./equilibrio";
import type { EstadoPlan } from "./plan";
import type { EscenarioHorizonte } from "./plazo";
import type { DecisionProbabilidad } from "./probabilidad";

export type Calidad = "OK" | "DATOS_INSUFICIENTES";
export type MotivoInsuficiente = "SIN_TARIFA" | "HISTORIA_CORTA" | "SIN_CIERRES" | "CALENDARIO_NO_CUBRE_LA_EX" | "CANTIDAD_INVALIDA" | "FECHA_INVALIDA";
export type Seccion = object;

const ok = <T extends object>(cuerpo: T) => ({ calidad: "OK" as const, motivo: null, ...cuerpo });
const insuficiente = (motivo: MotivoInsuficiente, nulas: readonly string[], base: object = {}): Seccion => ({
  calidad: "DATOS_INSUFICIENTES", motivo, ...base, ...Object.fromEntries(nulas.map((k) => [k, null])),
});

const CIFRAS_EQUILIBRIO = ["cantidad", "costoEntrada", "comisionCompra", "precioEquilibrio", "netoEnEquilibrio", "comisionVentaEnEquilibrio"];
export const seccionEquilibrioCompra = (r: Calculo<EquilibrioCompra>): Seccion =>
  r.estado === "SIN_TARIFA" ? insuficiente("SIN_TARIFA", CIFRAS_EQUILIBRIO, { estado: "SIN_TARIFA" }) : ok(r);

export const seccionEquilibrioLotes = (s: Prisma.Decimal | "SIN_TARIFA"): Seccion =>
  s === "SIN_TARIFA" ? insuficiente("SIN_TARIFA", ["precioEquilibrio"], { estado: "SIN_TARIFA", origen: "LOTES" }) : ok({ estado: "CALCULADO", origen: "LOTES", precioEquilibrio: s });

const CIFRAS_DECISION = ["referencia", "horizontes"];
/** `null` = no se calculó por falta de tarifa. */
export function seccionDecision(d: DecisionProbabilidad | null): Seccion {
  if (d === null) return insuficiente("SIN_TARIFA", CIFRAS_DECISION, { estado: "SIN_TARIFA" });
  if (d.estado === "HISTORIA_CORTA") return insuficiente("HISTORIA_CORTA", CIFRAS_DECISION, { estado: "HISTORIA_CORTA", dias: d.dias });
  if (d.estado === "SIN_CIERRES") return insuficiente("SIN_CIERRES", CIFRAS_DECISION, { estado: "SIN_CIERRES" });
  return ok(d);
}

const CIFRAS_DIVIDENDO = ["bruto", "equilibrioConDividendo", "brutoQueDejaDeCobrar", "brutoQuePodriaDejarDeCobrar", "diasHabilesALaEx", "valorPorAccion", "decretos", "otrasCuotas"];
export function seccionDividendo(e: EfectoDelDividendo): Seccion {
  if (e.tipo === "RECHAZADA") return insuficiente(e.motivo, [], { tipo: "RECHAZADA" });
  if (e.tipo === "CON_DECRETO" && !e.calendarioCubreLaEx) return insuficiente("CALENDARIO_NO_CUBRE_LA_EX", CIFRAS_DIVIDENDO, { ...e, cobra: "POR_VERIFICAR" });
  return ok(e);
}

export const seccionPlan = (p: EstadoPlan): Seccion => ok(p);

export function seccionEscenarios(d: DecisionProbabilidad | null, horizontes: readonly EscenarioHorizonte[] | null): Seccion {
  if (horizontes !== null) return ok({ horizontes });
  const motivo: MotivoInsuficiente = d === null || d.estado === "OK" ? "SIN_TARIFA" : d.estado;
  return insuficiente(motivo, ["horizontes"]);
}
