/**
 * Defecto de DESARROLLO de React, no de la app: en `next dev` (react y react-dom 19.2.4, next 16.4.6) las Performance Tracks llaman a
 * `performance.measure` con un inicio negativo cuando `notFound()` corta el render (las páginas /edicion/* le responden 404 a la familia)
 * y el navegador registra este TypeError de forma intermitente. No aparece en producción (sus bundles no llaman a `performance.measure`).
 * Reporte: https://github.com/vercel/next.js/issues/86060 · arreglo de React aún sin mezclar: https://github.com/facebook/react/pull/37563
 * RETIRO: se quita este filtro y su prueba cuando react-dom incluya facebook/react#37563.
 * Es angosto a propósito: el texto debe EMPEZAR y TERMINAR así (sin cola que esconda otro error), con la marca U+200B de las pistas
 * (escrita como escape, porque el carácter invisible no se ve en una revisión) delante del nombre del componente.
 */
const TRAZA_NEGATIVA_DE_REACT = /^Failed to execute 'measure' on 'Performance': '\u200b[^']+' cannot have a negative time stamp\.$/;

export const esErrorDeTrazaDeReact = (texto: string): boolean => TRAZA_NEGATIVA_DE_REACT.test(texto);
