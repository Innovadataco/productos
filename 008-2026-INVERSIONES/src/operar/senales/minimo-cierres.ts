/** Módulo HOJA (sin imports en ejecución): lo usan el dominio y la pantalla del dueño, que corre en el navegador y no debe traer el dominio. */

/** Cierres mínimos de la serie para la tendencia y la volatilidad (la historia de D-039 §1c; no es un umbral editable). */
export const MINIMO_CIERRES_TENDENCIA = 250;

/** Cierres mínimos DENTRO de la ventana de la señal 5 (precio frente a su historia; D-039 §1c, Líder 07-12). No es un umbral editable ni comparte constante con la 6 y la 8. */
export const MINIMO_CIERRES_HISTORIA = 200;
/** La ventana de la señal 5: los últimos 365 días, (hoy−365, hoy]: el cierre de hace 364 días entra; el de hace 365 y 366, no. */
export const VENTANA_DIAS_HISTORIA = 365;

/**
 * E3b (b) · B4 · los cierres hábiles mínimos de la señal 8 POR PLAZO (D2, PROVISIONALES hasta contar en la base local): 250 en 1, 3 y 6 meses (el `MINIMO_DIAS` del motor; una prueba lo cruza) y 500 en 12.
 * Cada plazo se mira por separado. No es un umbral editable ni comparte constante con las señales 5 y 6. Va aquí (módulo hoja) para que la pantalla la importe sin traer el dominio.
 */
export const MINIMO_CIERRES_ESCENARIOS: Readonly<Record<1 | 3 | 6 | 12, number>> = Object.freeze({ 1: 250, 3: 250, 6: 250, 12: 500 });

/**
 * B6a · T5 · el plazo PRINCIPAL de la señal 8 (en meses): con el que se decide si la señal entera tiene dato (sin historia para él sale SIN_DATO, D2) y el que la línea principal de la pantalla muestra. UNA sola fuente: la usan el dominio (escenarios.ts)
 * y la pantalla (vista-senales.ts); `formas-valor.ts` (hoja) lo escribe aparte y lo ata una prueba (`formas-valor-hojas.test.ts`).
 */
export const PLAZO_PRINCIPAL_ESCENARIOS = 3;
