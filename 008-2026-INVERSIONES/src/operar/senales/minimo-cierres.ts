/** Módulo HOJA (sin imports en ejecución): lo usan el dominio y la pantalla del dueño, que corre en el navegador y no debe traer el dominio. */

/** Cierres mínimos de la serie para la tendencia y la volatilidad (la historia de D-039 §1c; no es un umbral editable). */
export const MINIMO_CIERRES_TENDENCIA = 250;

/** Cierres mínimos DENTRO de la ventana de la señal 5 (precio frente a su historia; D-039 §1c, Líder 07-12). No es un umbral editable ni comparte constante con la 6 y la 8. */
export const MINIMO_CIERRES_HISTORIA = 200;
/** La ventana de la señal 5: los últimos 365 días, (hoy−365, hoy]: el cierre de hace 364 días entra; el de hace 365 y 366, no. */
export const VENTANA_DIAS_HISTORIA = 365;
