/**
 * E3b (a) · D1 · la marca «escrito por Jelk»: una CLAVE EXPLÍCITA del pedido que el cliente pone SOLO cuando el dueño escribe el precio actual de trii Pro (nunca cuando el campo se prellena con Yahoo).
 * Es la única que cuenta para la banda de las puntas (spec D-039, §1d): la regla «hay precio y no hay instante de Yahoo» no sirve de respaldo. La decisión es del servidor y se toma en UN SOLO sitio, `leerPedidoSimulacion` (entrada.ts):
 * solo el valor exacto `VALOR_PRECIO_ESCRITO`, con un precio actual escrito y sin `instanteYahoo`, es la marca (`pedido.precioEscritoPorDueno`); cualquier otro valor se trata como si la clave no estuviera.
 * `recibidasDe` (recibidas.ts) guarda la clave solo cuando ese booleano es true, y las entradas y la fila (dto-dueno.ts, fila.ts) la leen de ahí: el valor limpiado de `recibidas` nunca decide.
 * La clave no alcanza nada más que lo de la banda: el precio usado, la fuente y las señales distintas de la 7 no la leen.
 * Módulo HOJA (sin imports): lo toman el pedido (entrada.ts), `recibidasDe` (recibidas.ts), el cliente (Simulador.tsx) y el DTO (dto-dueno.ts).
 */
export const CLAVES_PRECIO_ESCRITO = ["precioActualEscritoPorDueno"] as const;
export const CLAVE_PRECIO_ESCRITO = CLAVES_PRECIO_ESCRITO[0];
/** El único valor que cuenta como marca puesta. */
export const VALOR_PRECIO_ESCRITO = "SI";
