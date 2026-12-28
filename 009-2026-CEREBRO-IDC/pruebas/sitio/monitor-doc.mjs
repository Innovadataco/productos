// @ts-check
/**
 * Documento falso del Mapa vivo para probar el pintado sin navegador. Se arma con los ids de `monitor.html` real.
 * Sus elementos lanzan ante cualquier sumidero de HTML o de estilo, y registran cada `textContent`.
 */
import { readFileSync } from 'node:fs';
import { CLASES_MV } from '../../sitio/app/monitor-dom.mjs';
import { CLASES_COLOR } from '../../sitio/app/textos.mjs';

export const HTML_MONITOR = readFileSync(new URL('../../sitio/monitor.html', import.meta.url), 'utf8');
/** @param {string} que @returns {never} */
const prohibido = (que) => { throw new Error(`sumidero prohibido: ${que}`); };

export class El {
  /** @param {string} etiqueta @param {string[]} escrituras */
  constructor(etiqueta, escrituras) {
    this.etiqueta = etiqueta;
    this.hijos = /** @type {El[]} */ ([]);
    this.atributos = /** @type {Record<string, string>} */ ({});
    this.oyentes = /** @type {Record<string, Function[]>} */ ({});
    this.classes = new Set();
    this._texto = '';
    this.padre = /** @type {El | null} */ (null);
    this.escrituras = escrituras;
    this.value = '';
    this.raiz = false;
    this.enfocado = 0;
    const clases = this.classes;
    this.classList = {
      add: (/** @type {string[]} */ ...cs) => { for (const c of cs) { revisar(c); clases.add(c); } },
      remove: (/** @type {string[]} */ ...cs) => { for (const c of cs) clases.delete(c); },
      toggle: (/** @type {string} */ c, /** @type {boolean} */ f) => { revisar(c); if (f) clases.add(c); else clases.delete(c); return f; },
      contains: (/** @type {string} */ c) => clases.has(c),
      [Symbol.iterator]: () => clases[Symbol.iterator](),
    };
  }

  get textContent() { return this._texto + this.hijos.map((h) => h.textContent).join(''); }
  set textContent(v) { this._texto = String(v); this.hijos = []; this.escrituras.push(String(v)); }
  get innerHTML() { return prohibido('innerHTML'); }
  set innerHTML(_v) { prohibido('innerHTML'); }
  get outerHTML() { return prohibido('outerHTML'); }
  set outerHTML(_v) { prohibido('outerHTML'); }
  get style() { return prohibido('style'); }
  insertAdjacentHTML() { return prohibido('insertAdjacentHTML'); }
  get isConnected() { let e = /** @type {El | null} */ (this); while (e?.padre) e = e.padre; return e?.raiz === true; }
  get lastElementChild() { return this.hijos.at(-1) ?? null; }
  get children() { return this.hijos; }
  get childElementCount() { return this.hijos.length; }
  /** @param {object} [_o] */ focus(_o) { this.enfocado += 1; }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { if (/^(style|on)/i.test(k)) prohibido(`setAttribute ${k}`); this.atributos[k] = String(v); }
  /** @param {string} k */ getAttribute(k) { return this.atributos[k] ?? null; }
  /** @param {string} k */ removeAttribute(k) { delete this.atributos[k]; }
  /** @param {El} h */ appendChild(h) { h.padre?.removeChild(h); h.padre = this; this.hijos.push(h); return h; }
  /** @param {El} h @param {El | null} antes */
  insertBefore(h, antes) { h.padre?.removeChild(h); h.padre = this; const i = antes === null ? -1 : this.hijos.indexOf(antes); if (i < 0) this.hijos.push(h); else this.hijos.splice(i, 0, h); return h; }
  remove() { this.padre?.removeChild(this); }
  /** @param {El} h */ removeChild(h) { this.hijos.splice(this.hijos.indexOf(h), 1); h.padre = null; return h; }
  /** @param {string} t @param {Function} fn */ addEventListener(t, fn) { (this.oyentes[t] ??= []).push(fn); }
  /** Todo el texto del subárbol. @returns {string} */
  todoElTexto() { return this._texto + this.hijos.map((h) => h.todoElTexto()).join(' '); }
  /** Descendientes con esa clase. @param {string} c @returns {El[]} */
  conClase(c) { return this.hijos.flatMap((h) => [...(h.classes.has(c) ? [h] : []), ...h.conClase(c)]); }
}

/** @param {string} c */
function revisar(c) { if (!CLASES_MV.has(c) && !CLASES_COLOR.includes(c)) throw new TypeError(`clase fuera de la lista: ${c}`); }

/** @returns {{doc: any, el: (id: string) => El, escrituras: string[]}} */
export function crearDocMonitor() {
  /** @type {string[]} */ const escrituras = [];
  const elementos = new Map(/** @type {[string, El][]} */ ([...HTML_MONITOR.matchAll(/<(\w+)[^>]*\sid="([^"]+)"/g)].map((m) => [m[2], new El(m[1], escrituras)])));
  for (const m of HTML_MONITOR.matchAll(/<(\w+)[^>]*\sid="([^"]+)"[^>]*class="([^"]*)"|<(\w+)[^>]*class="([^"]*)"[^>]*\sid="([^"]+)"/g)) {
    const id = m[2] ?? m[6];
    for (const c of (m[3] ?? m[5]).split(' ')) if (CLASES_MV.has(c) || c === 'oculto') elementos.get(id)?.classes.add(c);
  }
  for (const e of elementos.values()) e.raiz = true;
  const body = new El('body', escrituras);
  const doc = {
    body,
    hidden: false,
    getElementById: (/** @type {string} */ id) => elementos.get(id) ?? null,
    createElement: (/** @type {string} */ etiqueta) => new El(etiqueta, escrituras),
    addEventListener() {},
  };
  return { doc, el: (id) => /** @type {El} */ (elementos.get(id)), escrituras };
}
