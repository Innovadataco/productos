// @ts-check
/**
 * Documento falso para probar el pintado sin navegador. Se arma con los ids del `index.html` real,
 * así el pintado y el HTML no pueden desviarse sin que una prueba falle.
 * Sus elementos lanzan ante cualquier sumidero de HTML o de estilo.
 */
import { readFileSync } from 'node:fs';
import { CLASES_COLOR } from '../../sitio/app/textos.mjs';

const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
/** Clases que el pintado puede usar (lista cerrada). */
export const CLASES_ADMITIDAS = Object.freeze([
  ...CLASES_COLOR, 'oculto', 'linea', 'parpadea', 'estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja',
  'fila-consola', 'fila-boton', 'hora', 'etiqueta-ev', 'frase', 'texto-ev', 'detalle', 'item', 'item-cabecera', 'item-texto', 'en-produccion',
]);

/** @param {string} que @returns {never} */
const prohibido = (que) => { throw new Error(`sumidero prohibido: ${que}`); };

export class ElementoFalso {
  /** @param {string} id @param {string[]} [clases] */
  constructor(id, clases = []) {
    this.id = id;
    this._texto = '';
    this.hijos = /** @type {ElementoFalso[]} */ ([]);
    this.atributos = /** @type {Record<string, string>} */ ({});
    this.oyentes = /** @type {Record<string, Function[]>} */ ({});
    this.hidden = false;
    const conjunto = new Set(clases);
    this.clases = conjunto;
    /** Cuántas veces se tocó la lista de clases (para probar que no se toca sin cambio). */
    this.operacionesClase = 0;
    this.classList = {
      add: (/** @type {string[]} */ ...cs) => { this.operacionesClase += 1; for (const c of cs) { revisar(c); conjunto.add(c); } },
      remove: (/** @type {string[]} */ ...cs) => { this.operacionesClase += 1; for (const c of cs) conjunto.delete(c); },
      toggle: (/** @type {string} */ c, /** @type {boolean} */ forzar) => { this.operacionesClase += 1; revisar(c); if (forzar) conjunto.add(c); else conjunto.delete(c); return forzar; },
      contains: (/** @type {string} */ c) => conjunto.has(c),
    };
  }

  get childElementCount() { return this.hijos.length; }
  get children() { return this.hijos; }
  get lastElementChild() { return this.hijos.at(-1) ?? null; }
  /** @param {ElementoFalso} hijo */
  removeChild(hijo) { this.hijos.splice(this.hijos.indexOf(hijo), 1); return hijo; }
  /** @param {string} nombre */
  getAttribute(nombre) { return this.atributos[nombre] ?? null; }
  /** @param {string} nombre */
  removeAttribute(nombre) { delete this.atributos[nombre]; }
  /** @param {string} tipo @param {Function} fn */
  addEventListener(tipo, fn) { (this.oyentes[tipo] ??= []).push(fn); }
  /** Dispara los oyentes de un tipo. @param {string} tipo @param {object} [evento] */
  disparar(tipo, evento = {}) { for (const fn of this.oyentes[tipo] ?? []) fn(evento); }
  get textContent() { return this._texto; }
  set textContent(v) { this._texto = String(v); this.escrituras.push(String(v)); }
  get innerHTML() { return prohibido('innerHTML'); }
  set innerHTML(_v) { prohibido('innerHTML'); }
  get outerHTML() { return prohibido('outerHTML'); }
  set outerHTML(_v) { prohibido('outerHTML'); }
  get style() { return prohibido('style'); }
  insertAdjacentHTML() { return prohibido('insertAdjacentHTML'); }

  /** @param {string} nombre @param {string} valor */
  setAttribute(nombre, valor) {
    if (/^(style|on)/i.test(nombre)) prohibido(`setAttribute ${nombre}`);
    this.atributos[nombre] = valor;
  }

  /** @param {ElementoFalso} hijo */
  appendChild(hijo) { this.hijos.push(hijo); return hijo; }
}
/** Todas las cadenas escritas con `textContent` en cualquier elemento. */
ElementoFalso.prototype.escrituras = /** @type {string[]} */ ([]);

/** @param {string} c */
function revisar(c) {
  if (!CLASES_ADMITIDAS.includes(c)) throw new TypeError(`clase fuera de la lista: ${c}`);
}

/**
 * @returns {{doc: any, elementos: Map<string, ElementoFalso>, escrituras: string[], creados: ElementoFalso[]}}
 */
export function crearDocFalso() {
  const escrituras = /** @type {string[]} */ ([]);
  const elementos = new Map();
  const bodyClases = /<body class="([^"]*)"/.exec(HTML)?.[1].split(' ') ?? [];
  for (const m of HTML.matchAll(/\sid="([^"]+)"/g)) {
    const el = new ElementoFalso(m[1], bodyClases.length ? [] : []);
    Object.defineProperty(el, 'escrituras', { value: escrituras });
    elementos.set(m[1], el);
  }
  const body = new ElementoFalso('body', bodyClases);
  Object.defineProperty(body, 'escrituras', { value: escrituras });
  const creados = /** @type {ElementoFalso[]} */ ([]);
  const nuevo = (/** @type {string} */ etiqueta) => {
    const el = new ElementoFalso(`nuevo-${etiqueta}`);
    Object.defineProperty(el, 'escrituras', { value: escrituras });
    Object.assign(el, { etiqueta });
    creados.push(el);
    return el;
  };
  const doc = {
    body,
    oyentes: /** @type {Record<string, Function[]>} */ ({}),
    addEventListener(/** @type {string} */ tipo, /** @type {Function} */ fn) { (this.oyentes[tipo] ??= []).push(fn); },
    disparar(/** @type {string} */ tipo, /** @type {object} */ evento) { for (const fn of this.oyentes[tipo] ?? []) fn(evento); },
    createElement: nuevo,
    getElementById: (/** @type {string} */ id) => elementos.get(id) ?? null,
    createElementNS: (/** @type {string} */ ns, /** @type {string} */ etiqueta) => {
      const el = new ElementoFalso(`nuevo-${etiqueta}`);
      Object.defineProperty(el, 'escrituras', { value: escrituras });
      Object.assign(el, { ns, etiqueta });
      creados.push(el);
      return el;
    },
  };
  return { doc, elementos, escrituras, creados };
}
