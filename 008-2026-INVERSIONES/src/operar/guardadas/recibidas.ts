/**
 * D-039 fase 2 (Rojo 1 y G3) · `entradas.recibidas`: lo que el dueño escribió, tal cual llegó, como texto seguro para la fila. Puro.
 * - Antes, de una punta IGNORADA no se guardaba su texto (solo el motivo); ahora sí se guarda, porque la fila debe poder decir qué se escribió. El motivo sigue en `entradas.punta`.
 * - Cada valor pasa por tres pasos, en este orden: `toWellFormed()` (un sustituto suelto pasa a U+FFFD: Postgres no lo guarda y `armarFila` lo rechaza), `sinControles` (controles, marcas de dirección y U+0000)
 *   y el corte a `TOPE_VALOR_RECIBIDO` (32) PUNTOS DE CÓDIGO (no unidades UTF-16: un emoji no se parte). 32 es el tope de los lectores de la punta (precio-es.ts, punta.ts) y queda holgado bajo
 *   el de la fila (256). Sin el corte, 1.000 caracteres en la hora de una punta ignorada tumbarían `armarFila` y el dueño recibiría «no se guardó».
 * - E3b (a) · la clave de la marca «escrito por Jelk» NO pasa por esta limpieza: se escribe «SI» solo si el pedido la decidió (`precioEscritoPorDueno`) y en otro caso no existe (ni en `recibidas` ni en `recortadas`).
 * - La marca: `recortadas` nombra las claves cuyo valor, YA sin controles, tenía más de 32 puntos de código y se cortó. Sin recorte, la lista va vacía y la fila no trae la clave: así las filas v2 y v3 viejas
 *   (que no la traen) siguen pasando `armarFila` con la misma huella, y una fila sin recorte tiene la misma forma de siempre. La marca va en `entradas.recortadas` y no dentro de `recibidas` para que `recibidas`
 *   siga siendo solo lo recibido (claves del pedido) y su validador (texto con tope) no cambie.
 */
import type { PedidoSimulacion } from "@/operar/pantalla/entrada";
import { CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { esClaveRecibida } from "./dto-dueno";
import { sinControles } from "./json";

/** El tope de cada valor de `recibidas`, en puntos de código. */
export const TOPE_VALOR_RECIBIDO = 32;

export interface RecibidasDelPedido {
  readonly recibidas: Readonly<Record<string, string>>;
  /** Las claves de `recibidas` cuyo valor se cortó, en el orden del pedido; vacía si nada se cortó. */
  readonly recortadas: readonly string[];
}

/** El valor limpio y si se cortó. */
function limpiarValor(valor: string): { readonly texto: string; readonly recortado: boolean } {
  const puntos = Array.from(sinControles(valor.toWellFormed()));
  return puntos.length <= TOPE_VALOR_RECIBIDO ? { texto: puntos.join(""), recortado: false } : { texto: puntos.slice(0, TOPE_VALOR_RECIBIDO).join(""), recortado: true };
}

/**
 * Lista blanca (ronda 2 de E1): solo las claves del pedido (`CLAVES_RECIBIDAS`: las siete, la punta y el instante de Yahoo), por su nombre EXACTO. Una clave ajena se descarta ANTES de medir el tope y de
 * marcar `recortadas`: no llega a validarse (por HTTP no se alcanza, `objetoConClaves` rechaza el cuerpo con una clave de más; es defensa del origen).
 */

export function recibidasDe(pedido: PedidoSimulacion): RecibidasDelPedido {
  const limpias = Object.entries(pedido.crudo)
    // E3b (a) · UNA decisión: la clave de la marca se escribe SOLO si el pedido la decidió (`precioEscritoPorDueno`, entrada.ts) y entonces con el valor exacto; con otro valor limpiable («SI\n», cero ancho) o con instanteYahoo, no queda rastro.
    .filter(([clave]) => esClaveRecibida(clave) && (clave !== CLAVE_PRECIO_ESCRITO || pedido.precioEscritoPorDueno === true))
    .map(([clave, valor]) => ({ clave, ...(clave === CLAVE_PRECIO_ESCRITO ? { texto: VALOR_PRECIO_ESCRITO, recortado: false } : limpiarValor(valor)) }));
  return {
    recibidas: Object.fromEntries(limpias.map((l) => [l.clave, l.texto])),
    recortadas: limpias.filter((l) => l.recortado).map((l) => l.clave),
  };
}
