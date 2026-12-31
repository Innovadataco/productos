/** Los textos del gasto para quien opera o administra: fijos, sin datos de fuera. */

export const MENSAJE_SIN_GASTO_PREVIO = "Falta registrar lo ya gastado en X en este ciclo; hasta entonces no se lee.";

export const MENSAJE_TOPE_PROPIO =
  "Lo propio en X llegó a su tope de este ciclo; las menciones se siguen leyendo.";

export const MENSAJE_TOPE_PROPIO_MAL_PUESTO =
  "El tope de lo propio (tope_x_propio_microusd) está mal puesto: es igual o mayor que el del ciclo (tope_x_ciclo_microusd). Lo propio no se lee hasta corregirlo; las menciones siguen.";

export const MENSAJE_TOPE_DEL_CICLO = "Se llegó al tope de gasto de X de este ciclo; no se lee hasta el ciclo siguiente.";

export const MENSAJE_RELOJ_ATRASADO =
  "El reloj del equipo está antes del ciclo de cobro ya abierto; no se lee hasta que la hora sea correcta.";

/** El límite de lo que ve el contador: se muestra junto al gasto. */
export const AVISO_SOLO_GASTO_DE_VIGIA = "Solo cuenta lo que gasta Vigía; no incluye otros usos de la misma cuenta de X.";
