// @ts-check
/**
 * Documento falso del Home para probar el pintado sin navegador. Se arma con los ids de `home.html` real.
 * Sus elementos lanzan ante cualquier sumidero de HTML o de estilo, y registran cada `textContent` y cada atributo escrito.
 */
import { readFileSync } from 'node:fs';
import { CLASES_HOME } from '../../sitio/app/home-pintar.mjs';

export const HTML_HOME = readFileSync(new URL('../../sitio/home.html', import.meta.url), 'utf8');
/** @param {string} que @returns {never} */
const prohibido = (que) => { throw new Error(`sumidero prohibido: ${que}`); };
/** @param {string} c */
function revisar(c) { if (c !== 'oculto' && !CLASES_HOME.includes(c)) throw new TypeError(`clase fuera de la lista: ${c}`); }

export class El {
  /** @param {string} etiqueta @param {string[]} escrituras @param {string[][]} atributosEscritos */
  constructor(etiqueta, escrituras, atributosEscritos) {
    this.etiqueta = etiqueta;
    this.hijos = /** @type {El[]} */ ([]);
    this.atributos = /** @type {Record<string, string>} */ ({});
    this.classes = new Set();
    this._texto = '';
    this.padre = /** @type {El | null} */ (null);
    this.escrituras = escrituras;
    this.atributosEscritos = atributosEscritos;
    const clases = this.classes;
    this.classList = {
      add: (/** @type {string[]} */ ...cs) => { for (const c of cs) { revisar(c); clases.add(c); } },
      remove: (/** @type {string[]} */ ...cs) => { for (const c of cs) clases.delete(c); },
      toggle: (/** @type {string} */ c, /** @type {boolean} */ f) => { revisar(c); if (f) clases.add(c); else clases.delete(c); return f; },
      contains: (/** @type {string} */ c) => clases.has(c),
      [Symbol.iterator]: () => clases[Symbol.iterator](),
    };
  }

  get textContent() { return this._texto; }
  set textContent(v) { this._texto = String(v); this.hijos = []; this.escrituras.push(String(v)); }
  get innerHTML() { return prohibido('innerHTML'); }
  set innerHTML(_v) { prohibido('innerHTML'); }
  get outerHTML() { return prohibido('outerHTML'); }
  set outerHTML(_v) { prohibido('outerHTML'); }
  get style() { return prohibido('style'); }
  insertAdjacentHTML() { return prohibido('insertAdjacentHTML'); }
  get lastElementChild() { return this.hijos.at(-1) ?? null; }
  get children() { return this.hijos; }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) {
    if (/^(style|on)/i.test(k)) prohibido(`setAttribute ${k}`);
    this.atributos[k] = String(v);
    this.atributosEscritos.push([this.etiqueta, k, String(v)]);
  }
  /** @param {string} k */ getAttribute(k) { return this.atributos[k] ?? null; }
  /** @param {string} k */ removeAttribute(k) { delete this.atributos[k]; }
  /** @param {El} h */ appendChild(h) { h.padre?.removeChild(h); h.padre = this; this.hijos.push(h); return h; }
  /** @param {El} h */ removeChild(h) { this.hijos.splice(this.hijos.indexOf(h), 1); h.padre = null; return h; }
  /** Todo el texto del subárbol. @returns {string} */
  todoElTexto() { return this._texto + this.hijos.map((h) => h.todoElTexto()).join(' '); }
}

/**
 * @returns {{doc: any, el: (id: string) => El, escrituras: string[], atributosEscritos: string[][], creados: string[], oyentes: Record<string, Function[]>, navegaciones: string[]}}
 */
export function crearDocHome() {
  /** @type {string[]} */ const escrituras = [];
  /** @type {string[][]} */ const atributosEscritos = [];
  /** @type {string[]} */ const creados = [];
  /** @type {string[]} */ const navegaciones = [];
  /** @type {Record<string, Function[]>} */ const oyentes = {};
  const elementos = new Map(/** @type {[string, El][]} */ ([...HTML_HOME.matchAll(/<(\w+)[^>]*\sid="([^"]+)"/g)].map((m) => [m[2], new El(m[1], escrituras, atributosEscritos)])));
  for (const m of HTML_HOME.matchAll(/<(\w+)[^>]*\sclass="([^"]*)"[^>]*\sid="([^"]+)"|<(\w+)[^>]*\sid="([^"]+)"[^>]*\sclass="([^"]*)"/g)) {
    const id = m[3] ?? m[5];
    for (const c of (m[2] ?? m[6]).split(' ')) if (c === 'oculto' || CLASES_HOME.includes(c)) elementos.get(id)?.classes.add(c);
  }
  const doc = {
    hidden: false,
    getElementById: (/** @type {string} */ id) => elementos.get(id) ?? null,
    createElement: (/** @type {string} */ etiqueta) => { creados.push(etiqueta); return new El(etiqueta, escrituras, atributosEscritos); },
    addEventListener: (/** @type {string} */ tipo, /** @type {Function} */ fn) => { (oyentes[tipo] ??= []).push(fn); },
    location: { assign: (/** @type {string} */ u) => navegaciones.push(u), replace: (/** @type {string} */ u) => navegaciones.push(u) },
  };
  return { doc, el: (id) => /** @type {El} */ (elementos.get(id)), escrituras, atributosEscritos, creados, oyentes, navegaciones };
}
