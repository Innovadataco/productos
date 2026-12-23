// @ts-check
/**
 * Plegables de Control de operación («Flujo · mensajes», «Mensajes entre sesiones» y «Bandeja abierta»): cerrados por defecto, con el conteo
 * visible en el botón. El botón es un <button> nativo: Enter y Espacio llegan como clic. El estado abierto/cerrado
 * es de quien lee: un repintado de la foto no lo cambia. Cuando llega un ítem con el panel cerrado, el conteo salta
 * (animación de CSS; dos clases alternas para poder repetirla).
 */
import { elemento, atributo, fijarClase } from './dom.mjs';

/** Prefijo de cada plegable: sus ids son `<p>` (sección), `<p>-boton`, `<p>-cuerpo` y `<p>-conteo`. */
export const PLEGABLES = Object.freeze(['flujo', 'mensajes', 'bandeja']);
const SALTOS = Object.freeze(['salta-a', 'salta-b']);

/** Último conteo pintado de cada elemento (para saber si subió) y cuál clase de salto toca la próxima vez. @type {WeakMap<object, {n: number | null, salto: number}>} */
const CONTEOS = new WeakMap();

/** @param {any} doc @param {string} prefijo */
function alternar(doc, prefijo) {
  const boton = elemento(doc, `${prefijo}-boton`);
  const abrir = boton.getAttribute('aria-expanded') !== 'true';
  atributo(boton, 'aria-expanded', String(abrir));
  fijarClase(elemento(doc, prefijo), 'abierto', abrir);
}

/** Cierra cada plegable (el HTML ya nace cerrado; aquí queda dicho en `aria-expanded`) y engancha el clic de su botón. @param {any} doc */
export function instalarPlegables(doc) {
  for (const prefijo of PLEGABLES) {
    const boton = elemento(doc, `${prefijo}-boton`);
    atributo(boton, 'aria-expanded', 'false');
    boton.addEventListener('click', () => alternar(doc, prefijo));
  }
}

/**
 * Escribe el conteo del botón. Salta si subió y el panel está cerrado; la primera lectura y un conteo que baja no saltan.
 * @param {any} doc
 * @param {string} prefijo uno de `PLEGABLES`
 * @param {number | null} n el conteo, o null si no hay foto (no se escribe un 0 inventado)
 */
export function pintarConteo(doc, prefijo, n) {
  const el = elemento(doc, `${prefijo}-conteo`);
  const estado = CONTEOS.get(el) ?? { n: null, salto: 0 };
  const texto = n === null ? '' : String(n);
  if (el.textContent !== texto) el.textContent = texto;
  const cerrado = elemento(doc, `${prefijo}-boton`).getAttribute('aria-expanded') !== 'true';
  if (n !== null && estado.n !== null && n > estado.n && cerrado) {
    const [siguiente, anterior] = [SALTOS[estado.salto], SALTOS[1 - estado.salto]];
    el.classList.remove(anterior);
    fijarClase(el, siguiente, true);
    estado.salto = 1 - estado.salto;
  }
  estado.n = n;
  CONTEOS.set(el, estado);
}
