// @ts-check
/**
 * Números que cuentan hasta su valor (Inicio y Control de operación). Con movimiento reducido
 * (`prefers-reduced-motion: reduce`), o sin `requestAnimationFrame`, el valor final se escribe al instante y no se pide
 * ningún cuadro. Solo se escribe `textContent`. El entorno (reloj, cuadros, preferencia) entra por parámetro y, por
 * omisión, lee el navegador en cada llamada.
 */

/** Duración de la cuenta (ms), con salida suave. */
export const DURACION_CONTEO_MS = 900;
const CONSULTA_REDUCIDO = '(prefers-reduced-motion: reduce)';

/**
 * @typedef {object} EntornoNumeros
 * @property {() => boolean} reducido true si hay que mostrar el valor final sin animar
 * @property {(fn: (t: number) => void) => void} cuadro pide el próximo cuadro de animación
 * @property {() => number} ahora reloj en ms (la misma base que el tiempo que recibe el cuadro)
 */

/** @returns {EntornoNumeros} el del navegador; sin `matchMedia` o sin `requestAnimationFrame` (pruebas, otros) no se anima */
export function entornoNavegador() {
  const g = /** @type {any} */ (globalThis);
  return {
    reducido: () => typeof g.requestAnimationFrame !== 'function' || typeof g.matchMedia !== 'function' || g.matchMedia(CONSULTA_REDUCIDO).matches === true,
    cuadro: (fn) => { g.requestAnimationFrame(fn); },
    ahora: () => (typeof g.performance?.now === 'function' ? g.performance.now() : 0),
  };
}

/** Lo que se ve y a dónde va cada número: `fin` es el destino (null si lo último fue un texto) y `giro` identifica la animación vigente. @type {WeakMap<object, {fin: number | null, mostrado: number, giro: number}>} */
const ESTADOS = new WeakMap();

/** @param {object} el @returns {{fin: number | null, mostrado: number, giro: number}} */
function estadoDe(el) {
  let e = ESTADOS.get(el);
  if (e === undefined) { e = { fin: null, mostrado: 0, giro: 0 }; ESTADOS.set(el, e); }
  return e;
}

/**
 * Escribe un texto que no es un número (p. ej. «sin dato») y detiene la cuenta en curso.
 * @param {any} el
 * @param {string} texto
 */
export function fijarTexto(el, texto) {
  const e = estadoDe(el);
  e.giro += 1;
  e.fin = null;
  e.mostrado = 0;
  if (el.textContent !== texto) el.textContent = texto;
}

/**
 * Lleva el texto del elemento hasta `fin` (parte de lo que ya muestra, o de 0).
 * @param {any} el
 * @param {number} fin entero no negativo
 * @param {(n: number) => string} [formato] cómo se escribe cada valor (por omisión, el número)
 * @param {EntornoNumeros} [entorno]
 */
export function contar(el, fin, formato = String, entorno = entornoNavegador()) {
  const e = estadoDe(el);
  if (e.fin === fin) return;
  const giro = e.giro + 1;
  e.giro = giro;
  e.fin = fin;
  /** @param {number} v */
  const escribir = (v) => { e.mostrado = v; const t = formato(v); if (el.textContent !== t) el.textContent = t; };
  if (entorno.reducido()) { escribir(fin); return; }
  const inicio = e.mostrado;
  const t0 = entorno.ahora();
  /** @param {number} t */
  const paso = (t) => {
    if (e.giro !== giro) return;
    const p = Math.min(1, Math.max(0, (t - t0) / DURACION_CONTEO_MS));
    escribir(Math.round(inicio + (fin - inicio) * (1 - (1 - p) ** 3)));
    if (p < 1) entorno.cuadro(paso);
  };
  entorno.cuadro(paso);
}

/**
 * Corre `fn` cuando el navegador ya dibujó el estado inicial (dos cuadros), para que las transiciones de CSS se vean;
 * con movimiento reducido (o sin cuadros) corre al instante.
 * @param {() => void} fn
 * @param {EntornoNumeros} [entorno]
 */
export function despuesDelPrimerCuadro(fn, entorno = entornoNavegador()) {
  if (entorno.reducido()) { fn(); return; }
  entorno.cuadro(() => entorno.cuadro(() => fn()));
}
