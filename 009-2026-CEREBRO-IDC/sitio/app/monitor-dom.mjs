// @ts-check
/**
 * Ayudas de pintado del Mapa vivo. Mismo trato que `dom.mjs` (solo `textContent`, clases de una lista cerrada, nunca
 * estilos escritos desde el código): las posiciones salen de clases `mv-col-N`, `mv-fil-N`, `mv-alto-N`.
 */

const hasta = (/** @type {number} */ n, /** @type {number} */ desde = 0) => Array.from({ length: n - desde }, (_, i) => i + desde);
/** Filas por columna que el CSS sabe dibujar (clases `mv-fil-N` y `mv-alto-N`). */
export const MAX_FILAS = 25;
const COLUMNAS = 5;
const ALTURAS = 8;
const PUNTOS = 4;

/** Clase de color de cada estado del TABLERO. */
export const CLASE_ESTADO = Object.freeze({ EN_CURSO: 'mv-e-curso', ESPERA: 'mv-e-espera', EN_PAUSA: 'mv-e-pausa', CERRADO: 'mv-e-cerrado' });

/** Clases que el código del Mapa vivo puede poner: lista cerrada. */
export const CLASES_MV = new Set([
  'oculto', 'mv-tenue', 'mv-fila', 'mv-ficha', 'mv-cod', 'mv-nombre', 'mv-chip', 'mv-via', 'mv-linea', 'mv-relleno', 'mv-pil', 'mv-dato',
  'mv-inferido', 'mv-sd', 'mv-ahora', 'mv-orb', 'mv-viva', 'mv-cambio', 'mv-destello', 'mv-banda', 'mv-banda-t', 'mv-lienzo',
  'mv-pila', 'mv-pastilla', 'mv-pt', 'mv-pf', 'mv-pfr', 'mv-pfd', 'mv-barra', 'mv-item', 'mv-item-h', 'mv-item-t', 'mv-tipo', 'mv-pausada', 'mv-error',
  'mv-e-curso', 'mv-e-espera', 'mv-e-pausa', 'mv-e-cerrado', 'mv-ok', 'mv-fallo', 'mv-vacio', 'mv-abierto', 'mv-vieja',
  ...hasta(COLUMNAS).map((n) => `mv-col-${n}`), ...hasta(MAX_FILAS).map((n) => `mv-fil-${n}`), ...hasta(MAX_FILAS + 1, 1).map((n) => `mv-alto-${n}`),
  ...hasta(ALTURAS + 1).map((n) => `mv-h-${n}`), ...hasta(COLUMNAS).map((n) => `mv-lleno-${n}`), ...hasta(PUNTOS).map((n) => `mv-orb-${n}`),
]);

/** `dd-mm` de una fecha `AAAA-MM-DD` (la que trae el contrato, ya en Bogotá); otra cosa da «—». @param {unknown} fecha @returns {string} */
export function ddmm(fecha) {
  const m = typeof fecha === 'string' ? /^\d{4}-(\d{2})-(\d{2})$/.exec(fecha) : null;
  return m === null ? '—' : `${m[2]}-${m[1]}`;
}

/** @param {unknown} clase @returns {string} */
export function claseMv(clase) {
  if (typeof clase !== 'string' || !CLASES_MV.has(clase)) throw new TypeError(`clase fuera de la lista cerrada: ${String(clase)}`);
  return clase;
}

/**
 * Elemento nuevo con clases de la lista cerrada y atributos.
 * @param {any} doc @param {string} etiqueta @param {string[]} [clases] @param {Record<string, string>} [atributos] @param {string} [contenido]
 */
export function nuevo(doc, etiqueta, clases = [], atributos = {}, contenido) {
  const el = doc.createElement(etiqueta);
  for (const c of clases) el.classList.add(claseMv(c));
  for (const [k, v] of Object.entries(atributos)) el.setAttribute(k, v);
  if (contenido !== undefined) el.textContent = contenido;
  return el;
}

/** Escribe el texto solo si cambió. @param {any} el @param {string} valor @returns {boolean} */
export function escribir(el, valor) {
  if (el.textContent === valor) return false;
  el.textContent = valor;
  return true;
}

/** Atributo solo si cambió. @param {any} el @param {string} k @param {string} v */
export function atributoMv(el, k, v) { if (el.getAttribute(k) !== v) el.setAttribute(k, v); }

/** Pone o quita una clase de la lista, solo si hace falta. @param {any} el @param {string} clase @param {boolean} activa */
export function marcar(el, clase, activa) {
  const c = claseMv(clase);
  if (el.classList.contains(c) !== activa) el.classList.toggle(c, activa);
}

/**
 * Deja una sola clase del grupo (las que empiezan con `prefijo`); si no cambia nada, no toca la lista.
 * @param {any} el @param {string} prefijo @param {string | null} clase
 * @returns {boolean} true si cambió
 */
export function grupo(el, prefijo, clase) {
  const nueva = clase === null ? null : claseMv(clase);
  const actuales = [...el.classList].filter((/** @type {string} */ c) => c.startsWith(prefijo));
  if (actuales.length === (nueva === null ? 0 : 1) && (nueva === null || actuales[0] === nueva)) return false;
  for (const c of actuales) el.classList.remove(c);
  if (nueva !== null) el.classList.add(nueva);
  return true;
}

/** Quita todos los hijos. @param {any} el */
export function limpiar(el) { while (el.lastElementChild) el.removeChild(el.lastElementChild); }

/**
 * Un `dl` con filas dt/dd, solo con `textContent`.
 * @param {any} doc @param {any} dl @param {ReadonlyArray<readonly [string, string]>} filas
 */
export function llenarDl(doc, dl, filas) {
  limpiar(dl);
  for (const [k, v] of filas) {
    const fila = nuevo(doc, 'div');
    fila.appendChild(nuevo(doc, 'dt', [], {}, k));
    fila.appendChild(nuevo(doc, 'dd', [], {}, v));
    dl.appendChild(fila);
  }
}
