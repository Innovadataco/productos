/**
 * El mapa factor → claves permitidas (D-035). Cada factor es un tema de la lectura; el validador solo deja citar, dentro de
 * un factor, los ids que este mapa le permite. Un patrón admite `*` (cualquier tramo de A-Z, 0-9 y «_»): `PROB_*_P5`.
 *
 * Candado: todo id del catálogo pertenece al menos a un factor, salvo los de IDENTIDAD (`EXENTOS_DE_FACTOR`): el lado y la
 * especie de la operación encabezan el paquete y nunca son evidencia de un factor.
 * Ampliaciones sobre el diseño (por revisar por el Líder): COSTOS suma POS_* completo, LOTE_* y T_* (impuestos), y cada
 * factor lleva el CALIDAD_<sección> de las secciones que usa.
 */
import { IDS } from "./ids";

export const FACTORES = Object.freeze({
  COSTOS: ["OP_*", "COSTO_*", "VENTA_*", "POS_*", "LOTE_*", "T_*", "CALIDAD_B", "CALIDAD_C"],
  DIVIDENDO: ["DIV_*", "COSTO_EQUILIBRIO_CON_DIVIDENDO", "CALIDAD_D"],
  TENDENCIA: ["HIST_VAR_*", "HIST_ULTIMO_CIERRE", "PROB_*", "N_*", "MEM_*", "CALIDAD_E", "CALIDAD_N", "CALIDAD_F"],
  RIESGO: ["HIST_VOLATILIDAD", "HIST_CAIDA_MAX", "PROB_*_P5", "PROB_*_GANANCIA", "PORT_HHI_*", "ESP_*_PESO_DESPUES", "MEM_*", "CALIDAD_E", "CALIDAD_F", "CALIDAD_G"],
  PLAN: ["PLAN_*", "VERED_*", "CALIDAD_H", "CALIDAD_V"],
  PORTAFOLIO: ["PORT_*", "ESP_*", "CALIDAD_G"],
} as const);
export type Factor = keyof typeof FACTORES;

/** Ids de identidad: el paquete los lleva, pero ningún factor los cita como evidencia. */
export const EXENTOS_DE_FACTOR: readonly string[] = Object.freeze(["OP_LADO", "OP_ESPECIE"]);

export function globARegex(patron: string): RegExp {
  return new RegExp(`^${patron.replace(/\*/g, "[A-Z0-9_]*")}$`);
}

const REGEX: Readonly<Record<Factor, readonly RegExp[]>> = Object.freeze(
  Object.fromEntries(Object.entries(FACTORES).map(([f, ps]) => [f, ps.map(globARegex)])) as unknown as Record<Factor, readonly RegExp[]>,
);

/** Los factores en los que un id puede citarse (vacío para los de identidad y para lo que no es del catálogo). */
export function factoresDeId(id: string): Factor[] {
  if (EXENTOS_DE_FACTOR.includes(id)) return [];
  return (Object.keys(FACTORES) as Factor[]).filter((f) => REGEX[f].some((r) => r.test(id)));
}

/** Los ids del catálogo que el factor permite citar. */
export function clavesDeFactor(factor: Factor): string[] {
  return IDS.filter((id) => factoresDeId(id).includes(factor));
}
