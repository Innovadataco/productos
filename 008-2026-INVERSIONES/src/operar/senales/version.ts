/**
 * La versión del cálculo de las señales; viaja con cada simulación guardada para saber con qué reglas se hizo. Una sola subida por despliegue (E3b: T4, la señal 5 y la señal 8 comparten la v3).
 * - «senales-v3» (E3b) es la VIGENTE, la que se escribe: ocho señales (la 5, `historia`, entre la ganancia real y la tendencia, y la 8, `escenarios`, al final: E3b (b) · B4, sin versión nueva) y las puntas con el estado de la banda (`banda`, y el motivo LIMITES_DE_BANDA).
 * - «senales-v2» (E3' T5a) es solo de LECTURA: seis señales; AVISO y SIN_AVISO con su umbral. Nada la escribe.
 * - «senales-v1» es solo de LECTURA: las filas v5 ya guardadas (sin umbral en las líneas). Nada la escribe.
 */
export const VERSION_SENALES_V3 = "senales-v3" as const;
/** La vigente: la que escribe el dueño. */
export const VERSION_SENALES = VERSION_SENALES_V3;
/** Solo lectura: las filas v6 ya guardadas (seis señales con umbral en 1, 2 y 7). */
export const VERSION_SENALES_V2 = "senales-v2" as const;
/** Solo lectura: las filas v5 ya guardadas (sin umbral en las líneas). */
export const VERSION_SENALES_V1 = "senales-v1" as const;
