/**
 * «Mi plan» · los textos que el núcleo escribe en `detalle` y el rótulo de la condicional. Puro. El motor compara el PRECIO
 * DE LA ORDEN con el nivel (src/operar/decision/plan.ts), no el cierre, y cumple la condición también EN el nivel («menor o
 * igual», «mayor o igual»): ningún texto dice «cierra».
 */
import { cantidadEs, nivelEs } from "../edicion/formato";
import type { SentidoPrecio } from "./tipos";

export const DETALLE_NO_COMPRAR = "Mi plan: no comprar.";
export const DETALLE_NO_VENDER = "Mi plan: no vender.";
export const DETALLE_NO_TOCAR = "Mi plan: no comprar ni vender.";
export const PREFIJO_SOLO_SI = "Solo si: ";
export const PREFIJO_EXCEPCION = "Excepción al mínimo: ";
export const DETALLE_SIN_TOPE = "Sin tope de peso por especie.";

/** «si el precio de su orden es menor o igual que $ 1.250» con el nivel ya escrito como lo ve el dueño (es-CO). */
export const rotuloConNivel = (sentido: SentidoPrecio, nivelEscrito: string): string =>
  `si el precio de su orden es ${sentido === "BAJO" ? "menor" : "mayor"} o igual que $ ${nivelEscrito}`;

/** «si el precio de su orden es menor o igual que $ 1.250,5», desde el nivel decimal de la base. */
export const rotuloCondicional = (sentido: SentidoPrecio, nivel: string): string => rotuloConNivel(sentido, nivelEs(nivel));

/** El detalle de la regla condicional: el rótulo y la cantidad («todas» o el número). */
export const detalleCondicional = (sentido: SentidoPrecio, nivel: string, cantidad: string | null): string =>
  `Vender ${rotuloCondicional(sentido, nivel)}: ${cantidad === null ? "todas" : `${cantidadEs(BigInt(cantidad))} acciones`}.`;

export const detalleMinimo = (nivel: string): string => `Mínimo por orden: $ ${nivelEs(nivel)}`;
