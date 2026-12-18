/**
 * Parámetros del veredicto de /operar (frente R, S4). Constantes con nombre: el veredicto recibe el umbral por PARÁMETRO,
 * esta es solo la omisión que usa `calcularTodo`.
 */

/** P(superar el equilibrio) por debajo de este valor es «baja»; igual al umbral NO es baja. */
export const UMBRAL_PROBABILIDAD_BAJA_OMISION = 0.5;
/** El horizonte, en meses, de la probabilidad que mira el veredicto (uno de `HORIZONTES_DECISION`). */
export const HORIZONTE_VEREDICTO_MESES = 3;
/**
 * Versión vigente: veredicto-v7. Las versiones anteriores, de la más nueva a la más vieja:
 *
 * E3b (a) · veredicto-v7 es la versión de la FILA con las señales v3 (`versiones.senales` «senales-v3»): ocho señales (la 5, `historia`, entre la ganancia real y la tendencia; y desde E3b (b) · B4 la 8, `escenarios`, al final, en la misma versión), las puntas con el estado de la banda y el motivo LIMITES_DE_BANDA, y en `entradas` lo de la banda (`banda`: el precio de trii con su marca «escrito por Jelk», la banda y la tolerancia). `calcularTodo` NO cambió. Las filas v5 y v6 se siguen leyendo con sus reglas (solo lectura).
 *
 * E3' T5a · veredicto-v6 es la versión de la FILA con las señales v2 (`versiones.senales` «senales-v2» y `versiones.umbrales`, la fila de umbrales usada, o null sin fila): AVISO y SIN_AVISO con su umbral. `calcularTodo` NO cambió. Las filas v5 se siguen leyendo.
 *
 * D-039 fase 2 (E2') · veredicto-v5 es la versión de la FILA que trae las señales: `versiones.senales` («senales-v1») y `resultado.senales` (null si y solo si la parte SENALES se degradó), y `resultado.tecnica.tipo` «DUENO».
 * Cambia la forma y el origen de las cifras (la comisión sale de la señal 2, la ganancia del costo promedio); `calcularTodo` no cambió. Las filas v2, v3 y v4 se siguen leyendo con su versión.
 *
 * D-039 fase 2 · veredicto-v4 es la versión de la FILA del dueño: su respuesta y lo que se guarda ya no traen la caja ni el portafolio (ni el análisis ni la vista práctica; `versiones.fuenteCaja` es NO_APLICA).
 * `calcularTodo` NO cambió respecto de v3: lo que sube es la forma de lo guardado. Las filas v2 y v3 se siguen leyendo con su versión.
 *
 * D-039 fase 1 · veredicto-v3: sin veredicto, sin plan y sin umbral. `calcularTodo` ya no calcula el plan, el plazo mínimo ni el veredicto; las
 * constantes y los módulos viejos (veredicto.ts, plan.ts, plazo.ts, motivos.ts, el umbral) quedan sin uso hasta F8. Las filas guardadas v2 se siguen leyendo.
 *
 * veredicto-v2 · reglas de precedencia del veredicto: NO_COMPRAR, NO_VENDER y NO_TOCAR dan NO por regla dura según el lado (con el
 * texto de la regla y la precedencia de la condicional que se cumple); el equilibrio con dividendo va al tick; el NO cita todas las reglas duras.
 */
export const VERSION_VEREDICTO = "veredicto-v7";
