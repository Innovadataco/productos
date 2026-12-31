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

/*
 * Líneas opcionales de la fila del recorrido (monitor-6): «Fase», «Dueño» y «Siguiente» van como pares dt/dd al final de la lista de la fila, solo cuando el dato
 * no es null (con null NO hay línea ni etiqueta vacía). Cada par se crea una vez, se reutiliza y se coloca en orden fijo. Todo texto entra por `textContent`.
 */

/** Las líneas opcionales, en el orden en que salen: campo del proyecto y etiqueta. */
const LINEAS = Object.freeze([['fase', 'Fase'], ['dueno', 'Dueño'], ['siguiente', 'Siguiente']]);

/** @typedef {Record<string, {par: any, dd: any}>} ParesExtra */

/** @param {any} doc @param {string} etiqueta @returns {{par: any, dd: any}} */
function crearPar(doc, etiqueta) {
  const par = nuevo(doc, 'div');
  const dd = nuevo(doc, 'dd');
  par.appendChild(nuevo(doc, 'dt', [], {}, etiqueta));
  par.appendChild(dd);
  return { par, dd };
}

/**
 * Deja en `dl` las líneas con valor (en orden, detrás de los pares fijos) y quita las que ya no lo tienen.
 * @param {any} doc @param {any} dl lista de la fila @param {ParesExtra} pares los pares ya creados de esa fila @param {{fase: string | null, dueno: string | null, siguiente: string | null}} p valores de las líneas (la fase ya viene decidida: solo con etapa con dato)
 */
export function pintarLineasExtra(doc, dl, pares, p) {
  const propios = new Set(Object.values(pares).map((x) => x.par));
  let lugar = [...dl.children].filter((hijo) => !propios.has(hijo)).length; // los pares de siempre (Etapa y Ahora): las líneas opcionales van detrás
  for (const [campo, etiqueta] of LINEAS) {
    const valor = p[/** @type {'fase' | 'dueno' | 'siguiente'} */ (campo)];
    if (valor === null) { pares[campo]?.par.remove(); continue; }
    const par = pares[campo] ?? (pares[campo] = crearPar(doc, etiqueta));
    escribir(par.dd, valor);
    if (dl.children[lugar] !== par.par) dl.insertBefore(par.par, dl.children[lugar] ?? null);
    lugar += 1;
  }
}

/**
 * Deja los hijos de `contenedor` en el orden de `nodos` moviendo SOLO los que hacen falta (los que ya van en orden relativo se quedan quietos: el subconjunto
 * creciente más largo de sus lugares actuales). Sin cambios no mueve ninguno; un nodo que cambia de lugar se mueve, no se recrea ni se duplica.
 * @param {any} contenedor @param {any[]} nodos todos son hijos de `contenedor` @returns {any[]} los nodos que se movieron
 */
export function ordenarHijos(contenedor, nodos) {
  const actuales = [...contenedor.children];
  const lugares = nodos.map((n) => actuales.indexOf(n));
  /** @type {number[]} */ const largo = [];
  /** @type {number[]} */ const previo = [];
  lugares.forEach((lugar, i) => {
    largo[i] = 1;
    previo[i] = -1;
    // con el mismo largo se prefiere quedarse con el nodo de lugar más bajo: los nodos nuevos entran al final, así los que ya estaban son los que no se mueven
    for (let j = 0; j < i; j += 1) {
      if (lugares[j] >= lugar || largo[j] + 1 < largo[i]) continue;
      if (largo[j] + 1 > largo[i] || lugares[j] < lugares[previo[i]]) { largo[i] = largo[j] + 1; previo[i] = j; }
    }
  });
  const quietos = new Set();
  let fin = largo.reduce((mejor, l, i) => (l > (largo[mejor] ?? 0) ? i : mejor), 0);
  while (fin >= 0 && nodos.length > 0) { quietos.add(fin); fin = previo[fin]; }
  /** @type {any[]} */ const movidos = [];
  for (let i = nodos.length - 1; i >= 0; i -= 1) {
    if (quietos.has(i)) continue;
    contenedor.insertBefore(nodos[i], nodos[i + 1] ?? null);
    movidos.push(nodos[i]);
  }
  return movidos;
}
