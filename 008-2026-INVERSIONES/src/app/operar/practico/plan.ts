/**
 * «Su plan dice» del resultado práctico: las reglas del plan del dueño que la orden toca (las del motor,
 * `reglasAfectadas`), cada afectación con las cifras de la orden y la regla citada tal cual está en el plan. Es un hecho:
 * dónde queda la orden frente a lo que el dueño escribió. Una otra acción solo cita la regla. Sin ids. Puro.
 */
import { textoAfectacion, textoPesos, textoPesosRedondos, textoRegla } from "@/operar/simulador/textos";
import type { Afectacion, FrenteAlNivel, OperacionSimulada, ReglaAfectada, ReglaSimulada } from "@/operar/simulador/tipos";
import type { BloqueLineas } from "./tipos";

export const TITULO_PLAN = "Su plan dice";
export const SIN_REGLAS_PLAN = "La orden no toca ninguna regla de su plan que rija hoy.";
const SIN_NIVEL = "un nivel sin dato";

const FRENTES = { BAJO: "por debajo del nivel", SOBRE: "por encima del nivel" } as const;
const frenteEs = (f: FrenteAlNivel): string => (f.estado === "EN_EL_NIVEL" ? "en el nivel" : FRENTES[f.lado]);
const nivelEs = (r: ReglaSimulada): string => (r.nivel === null ? SIN_NIVEL : textoPesos(r.nivel));

function linea(a: Afectacion, regla: ReglaSimulada, operacion: OperacionSimulada, especie: string): string {
  const valorOrden = operacion.precioLimite.mul(operacion.cantidad.toString());
  switch (a.tipo) {
    case "MONTO_ORDEN_BAJO":
      return `Esta orden (${textoPesosRedondos(valorOrden)}) es menor que el mínimo por orden de su plan (${nivelEs(regla)}). ${textoRegla(regla, especie)}`;
    case "PRECIO_DEL_LADO_DEL_NIVEL":
      return `El precio límite de esta orden (${textoPesos(operacion.precioLimite)}) queda ${frenteEs(a.frente)} de su regla (${nivelEs(regla)}). ${textoRegla(regla, especie)}`;
    case "OTRA_ACCION":
      return textoAfectacion(a, regla);
  }
}

export function suPlanDice(afectadas: readonly ReglaAfectada[], operacion: OperacionSimulada, especie: string): BloqueLineas {
  const lineas = afectadas.flatMap((r) => r.afectaciones.map((a) => linea(a, r.regla, operacion, especie)));
  return { titulo: TITULO_PLAN, lineas: lineas.length === 0 ? [SIN_REGLAS_PLAN] : lineas };
}
