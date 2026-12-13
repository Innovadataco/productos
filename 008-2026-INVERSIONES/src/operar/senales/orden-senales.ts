/** Módulo HOJA (sin imports en ejecución): el orden de las seis señales del dueño, el de la spec. Lo toman la pantalla (vista-senales.ts) y, después, el DTO (dto-dueno.ts). */
export const ORDEN_SENALES = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const;
export type ClaveOrdenSenal = (typeof ORDEN_SENALES)[number];
