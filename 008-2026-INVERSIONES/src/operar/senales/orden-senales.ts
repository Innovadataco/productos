/**
 * Módulo HOJA (sin imports en ejecución): el orden de las señales del dueño, el de la spec, POR VERSIÓN de las señales. Lo toman la pantalla (vista-senales.ts) y el DTO (dto-dueno.ts, fila.ts).
 * - senales-v1 y senales-v2 (solo lectura): las seis de E2' (la 5 y la 8 no existen en esas filas).
 * - senales-v3 (la vigente, E3b): ocho; `historia` va entre la ganancia real y la tendencia y `escenarios` (la 8, E3b (b) · B4) AL FINAL, como en `CLAVES_SENAL` (tipos.ts). La misma versión: una sola subida por despliegue (D-039).
 */
export const ORDEN_SENALES_V1 = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const;
export const ORDEN_SENALES_V2 = ORDEN_SENALES_V1;
export const ORDEN_SENALES_V3 = ["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"] as const;
export type ClaveOrdenSenalV1 = (typeof ORDEN_SENALES_V1)[number];
export type ClaveOrdenSenalV2 = (typeof ORDEN_SENALES_V2)[number];
export type ClaveOrdenSenalV3 = (typeof ORDEN_SENALES_V3)[number];

/** El orden de cada versión de las señales (la clave es el texto de la versión; módulo hoja: no importa las constantes de version.ts). */
export const ORDEN_SENALES_POR_VERSION = { "senales-v1": ORDEN_SENALES_V1, "senales-v2": ORDEN_SENALES_V2, "senales-v3": ORDEN_SENALES_V3 } as const;
export type VersionOrdenSenales = keyof typeof ORDEN_SENALES_POR_VERSION;

/** El orden de la versión de las señales dada; undefined si no es una versión que traiga señales. */
export function ordenDeSenales(version: unknown): readonly ClaveOrdenSenalV3[] | undefined {
  return typeof version === "string" && Object.hasOwn(ORDEN_SENALES_POR_VERSION, version) ? ORDEN_SENALES_POR_VERSION[version as VersionOrdenSenales] : undefined;
}

/** El orden VIGENTE: el de la v3, el que escribe el dueño (`ORDEN_SENALES_DUENO`, dto-dueno.ts). */
export const ORDEN_SENALES_VIGENTE = ORDEN_SENALES_V3;

/**
 * El orden VIGENTE de las señales (el de la v3, ocho): lo que escribe el dueño. La pantalla ya no lo usa para pintar: pinta el orden de la versión de la FILA (`ordenDeSenales(version)`, vista-senales.ts),
 * y este nombre queda como el de la versión vigente (E3b (a), tanda A5).
 */
export const ORDEN_SENALES = ORDEN_SENALES_VIGENTE;
export type ClaveOrdenSenal = (typeof ORDEN_SENALES)[number];
