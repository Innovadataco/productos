// @ts-check
/**
 * Dibujo del grafo: arma una sola vez el SVG de las 19 cajas y las líneas fijas a partir de la tabla
 * (`grafo-tabla.mjs`). Aquí no hay contenido: solo la forma. El contenido lo escribe `grafo-pintar.mjs`.
 * El tamaño del texto sale de `--grafo-fuente` (CSS); nada de estilo en línea.
 */
import { CAJAS, LINEAS } from './grafo-tabla.mjs';
import { crear, elemento } from './dom.mjs';

const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
/** Salto de la segunda línea de una caja lateral, en unidades del lienzo. */
const LINEA_SIGUIENTE = 10.5;

/** Íconos decorativos (trazos del boceto aprobado). */
const ICONOS = Object.freeze({
  crown: 'M3 17l2-10 5 5 2-7 2 7 5-5 2 10z', brief: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  hub: 'M12 3v5M12 16v5M3 12h5M16 12h5M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  factory: 'M3 20V10l5 3V10l5 3V6h4l1 14zM7 17h2M12 17h2', code: 'M9 7l-5 5 5 5M15 7l5 5-5 5M13 5l-2 14',
  db: 'M5 6c0-2.5 14-2.5 14 0v12c0 2.5-14 2.5-14 0zM5 6c0 2.5 14 2.5 14 0M5 12c0 2.5 14 2.5 14 0',
  git: 'M6 4v12M18 8c0 5-12 3-12 8M4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
  shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12l3 3 5-6', rocket: 'M12 3c4 3 5 8 3 13H9C7 11 8 6 12 3zM9 16l-3 4M15 16l3 4M11 10h2',
  plane: 'M3 11l18-8-6 18-3-7zM12 14l9-11', mail: 'M3 6h18v12H3zM3 6l9 7 9-7',
  cloud: 'M7 18h11a4 4 0 0 0 0-8 6 6 0 0 0-11-1 4.5 4.5 0 0 0 0 9z', server: 'M4 4h16v6H4zM4 14h16v6H4zM7 7h1M7 17h1',
  clock: 'M12 4a8 8 0 1 0 0.01 0zM12 8v4l3 2', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0.01 0z',
});

/** Lo ya dibujado en cada documento: el grafo se arma una sola vez. @type {WeakMap<object, any>} */
const DIBUJADOS = new WeakMap();

/**
 * @typedef {Readonly<{
 *   id: string, g: any, toque: any, brillo: any, borde: any, nombre: any, estado: any, cola: any | null,
 *   accion: any | null, accion2: any | null, maxW: number, lineas: number,
 * }>} RefCaja
 */

/** @param {any} doc @param {string} tag @param {string[]} clases @param {Record<string, string | number>} attrs @param {any} padre */
function svg(doc, tag, clases, attrs, padre) {
  const el = crear(doc, tag, clases, Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, String(v)])), NAMESPACE_SVG);
  padre.appendChild(el);
  return el;
}

/** Un texto con sus tramos. @param {any} doc @param {any} padre @param {string[]} clases @param {Record<string, string | number>} attrs @param {string[][]} tramos */
function texto(doc, padre, clases, attrs, tramos) {
  const t = svg(doc, 'text', clases, attrs, padre);
  const spans = tramos.map((c) => svg(doc, 'tspan', c, {}, t));
  return { t, spans };
}

/** @param {any} doc @param {any} g @param {string} icono @param {number} x @param {number} y @param {number} escala */
function icono(doc, g, icono_, x, y, escala) {
  svg(doc, 'path', ['icono'], { d: ICONOS[/** @type {keyof typeof ICONOS} */ (icono_)], transform: `translate(${x} ${y}) scale(${escala})`, 'aria-hidden': 'true' }, g);
}

/** Texto de una caja ancha o media: rótulo opcional, nombre y «estado · línea 2». @param {any} doc @param {any} g @param {any} c */
function textoLinea(doc, g, c) {
  const ancho = c.tipo === 'ancho';
  const tx = c.x + (c.w > 200 ? 40 : 30);
  if (c.w > 200) icono(doc, g, c.icono, c.x + 12, c.y + c.h / 2 - 9, 0.75); else icono(doc, g, c.icono, c.x + 8, c.y + c.h / 2 - 8, 0.68);
  if (c.rotulo !== '') texto(doc, g, ['rotulo'], { x: tx, y: c.y + c.h * 0.27 }, []).t.textContent = c.rotulo;
  const nombre = texto(doc, g, ['nombre'], { x: tx, y: c.y + (ancho ? 23 : c.h * 0.5) }, []);
  const linea = texto(doc, g, ['accion'], { x: tx, y: c.y + (ancho ? 40 : c.h * 0.78) }, [['estado'], []]);
  return { nombre: nombre.t, estado: linea.spans[0], cola: linea.spans[1], accion: linea.t, accion2: null, maxW: c.w - (tx - c.x) - 6, lineas: 1 };
}

/** Una línea 2 en dos renglones (tramos con su `x` y el salto `dy`), centrada en `cx`. @param {any} doc @param {any} g @param {number} cx @param {number} y */
function accionDoble(doc, g, cx, y) {
  const accion = texto(doc, g, ['accion'], { x: cx, y, 'text-anchor': 'middle' }, [[], []]);
  accion.spans[0].setAttribute('x', String(cx));
  accion.spans[1].setAttribute('x', String(cx));
  accion.spans[1].setAttribute('dy', String(LINEA_SIGUIENTE));
  return accion;
}

/** Caja de la rama (Fábrica): rótulo, nombre, estado y una línea 2 de dos renglones. @param {any} doc @param {any} g @param {any} c */
function textoRama(doc, g, c) {
  const cx = c.x + c.w / 2;
  icono(doc, g, c.icono, c.x + 8, c.y + 9, 0.65);
  texto(doc, g, ['rotulo'], { x: c.x + 28, y: c.y + 17 }, []).t.textContent = c.rotulo;
  const nombre = texto(doc, g, ['nombre'], { x: c.x + 28, y: c.y + 30 }, []);
  const estado = texto(doc, g, ['estado'], { x: cx, y: c.y + 45, 'text-anchor': 'middle' }, []);
  const accion = accionDoble(doc, g, cx, c.y + 56);
  return { nombre: nombre.t, estado: estado.t, cola: null, accion: accion.t, accion2: accion.spans[1], maxW: c.w - 8, lineas: 2, primera: accion.spans[0] };
}

/** Subcaja «área privada» de cada Desarrollo. @param {any} doc @param {any} g @param {any} c */
function textoDev(doc, g, c) {
  const cx = c.x + c.w / 2;
  icono(doc, g, c.icono, c.x + 4, c.y + 4, 0.45);
  texto(doc, g, ['rotulo'], { x: c.x + 18, y: c.y + 12 }, []).t.textContent = c.rotulo;
  const nombre = texto(doc, g, ['nombre'], { x: cx, y: c.y + 25, 'text-anchor': 'middle' }, []);
  const estado = texto(doc, g, ['estado'], { x: cx, y: c.y + 37, 'text-anchor': 'middle' }, []);
  const accion = accionDoble(doc, g, cx, c.y + 48);
  return { nombre: nombre.t, estado: estado.t, cola: null, accion: accion.t, accion2: accion.spans[1], maxW: c.w - 6, lineas: 2, primera: accion.spans[0] };
}

/** Caja lateral: nombre, estado y su línea 2 en hasta dos líneas. @param {any} doc @param {any} g @param {any} c */
function textoLateral(doc, g, c) {
  const cx = c.x + c.w / 2;
  const nombre = texto(doc, g, ['nombre'], { x: cx, y: c.y + 14, 'text-anchor': 'middle' }, []);
  const estado = texto(doc, g, ['estado'], { x: cx, y: c.y + 25, 'text-anchor': 'middle' }, []);
  const accion = accionDoble(doc, g, cx, c.y + 36);
  return { nombre: nombre.t, estado: estado.t, cola: null, accion: accion.t, accion2: accion.spans[1], maxW: c.w - 6, lineas: 2, primera: accion.spans[0] };
}

/** La y y la x más altas y a la izquierda de un trazo de línea (M, V, H): para ordenar las zonas de arriba abajo. @param {string} d */
function esquinaDe(d) {
  let x = 0;
  let y = 0;
  let minY = Infinity;
  let minX = Infinity;
  for (const m of d.matchAll(/([MVH])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    if (m[1] === 'M') { x = Number(m[2]); y = Number(m[3]); }
    if (m[1] === 'V') y = Number(m[2]);
    if (m[1] === 'H') x = Number(m[2]);
    minY = Math.min(minY, y);
    minX = Math.min(minX, x);
  }
  return [minY, minX];
}

/** Las líneas de arriba abajo (y luego de izquierda a derecha): el orden del foco de sus zonas. */
const LINEAS_DE_ARRIBA_ABAJO = Object.freeze([...LINEAS].sort((a, b) => {
  const [ya, xa] = esquinaDe(a.ruta);
  const [yb, xb] = esquinaDe(b.ruta);
  return ya - yb || xa - xb;
}));

const TEXTO_POR_TIPO = Object.freeze({ ancho: textoLinea, medio: textoLinea, rama: textoRama, dev: textoDev, lat: textoLateral });

/** @param {any} doc @param {any} raiz @param {any} c @returns {RefCaja} */
function dibujarCaja(doc, raiz, c) {
  const clases = ['caja', c.tipo, ...c.clases.split(' ').filter((x) => x !== '')];
  // Ocultas y fuera del foco hasta el primer pintado (grafo-pintar las muestra).
  const g = svg(doc, 'g', clases, { tabindex: -1, role: 'button', 'aria-hidden': 'true' }, raiz);
  const toque = svg(doc, 'rect', ['toque'], { x: c.x, y: c.y, width: c.w, height: c.h }, g);
  const brillo = svg(doc, 'rect', ['brillo'], { x: c.x, y: c.y, width: c.w, height: c.h, rx: 8 }, g);
  const borde = svg(doc, 'rect', ['borde'], { x: c.x, y: c.y, width: c.w, height: c.h, rx: 8 }, g);
  const t = TEXTO_POR_TIPO[/** @type {keyof typeof TEXTO_POR_TIPO} */ (c.tipo)](doc, g, c);
  return { id: c.id, g, toque, brillo, borde, ...t };
}

/**
 * Arma el SVG (una sola vez) y devuelve las referencias de cada caja y de cada línea.
 * @param {any} doc
 * @returns {{raiz: any, cajas: Map<string, RefCaja>, lineas: Map<string, {trazo: any, zona: any, toque: any}>}}
 */
export function dibujarGrafo(doc) {
  const hecho = DIBUJADOS.get(doc);
  if (hecho !== undefined) return hecho;
  const raiz = elemento(doc, 'grafo');
  const trazos = LINEAS.map((l) => [l.id, svg(doc, 'path', l.punteada ? ['linea', 'punteada'] : ['linea'], { d: l.ruta, 'aria-hidden': 'true' }, raiz)]);
  // Capa de toque: DEBAJO de las cajas, sin foco. Un toque sobre una caja siempre es de la caja.
  const toques = new Map(LINEAS.map((l) => [l.id, svg(doc, 'path', ['toque-linea'], { d: l.ruta, 'aria-hidden': 'true' }, raiz)]));
  const cajas = new Map(CAJAS.map((c) => [c.id, dibujarCaja(doc, raiz, c)]));
  // Las zonas de FOCO (sin toque) van AL FINAL, de arriba abajo: así el foco recorre las 19 cajas y después las líneas encendidas.
  const zonas = new Map(LINEAS_DE_ARRIBA_ABAJO.map((l) => [l.id, svg(doc, 'path', ['zona'], { d: l.ruta, 'aria-hidden': 'true' }, raiz)]));
  const lineas = new Map(trazos.map(([id, trazo]) => [id, { trazo, zona: zonas.get(id), toque: toques.get(id) }]));
  const dibujo = { raiz, cajas, lineas };
  DIBUJADOS.set(doc, dibujo);
  return dibujo;
}

