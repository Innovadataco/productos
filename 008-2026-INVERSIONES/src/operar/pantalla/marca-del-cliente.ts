/**
 * E3b (a) · D1 · lo que el CLIENTE pone en el pedido para la marca «precio de trii escrito por Jelk» (marca-precio-escrito.ts). Puro y sin imports de servidor: lo usa el formulario del simulador (Simulador.tsx).
 * Reutiliza lo que el formulario ya distingue: `escritoActual` es `null` mientras el dueño no ha escrito en «Precio actual» (el campo sigue a Yahoo, o queda vacío) y el texto que escribió (aun vacío) después;
 * nace al teclear y se pierde al cambiar de especie (vuelve a null). La clave viaja SOLO si el dueño la escribió y quedó con contenido: un precio prellenado con Yahoo nunca la lleva (sin importar su valor), ni la
 * familia. El servidor decide aparte, en un solo sitio (entrada.ts; recibidas.ts, dto-dueno.ts y fila.ts derivan de ahí): solo «SI» con un precio actual escrito es la marca.
 */
import { CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "./marca-precio-escrito";

export function marcaDelPrecioEscrito(escritoActual: string | null, esDueno: boolean): Record<string, string> {
  return esDueno && escritoActual !== null && escritoActual.trim() !== "" ? { [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO } : {};
}
