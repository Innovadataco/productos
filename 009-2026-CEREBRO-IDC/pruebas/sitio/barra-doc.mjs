// @ts-check
/**
 * Documento falso para probar la barra de tableros sin navegador. Sus elementos lanzan ante cualquier
 * sumidero de HTML o de estilo y registran cada `textContent`. Con `ids` se crean elementos de la pagina
 * (por ejemplo `fondo` o `titulo-pagina`) que ya existen cuando arranca la barra.
 */

/** @param {string} que @returns {never} */
const prohibido = (que) => { throw new Error(`sumidero prohibido: ${que}`); };

/** Selector sencillo: `etiqueta[atributo]` o `[atributo="valor"]`. @param {string} selector */
function coincidencia(selector) {
  const m = /^(\w+)?\[([\w-]+)(?:="([^"]*)")?\]$/.exec(selector.trim());
  if (m === null) throw new Error(`selector no soportado por el documento falso: ${selector}`);
  return (/** @type {ElBarra} */ el) => (m[1] === undefined || el.etiqueta === m[1])
    && el.atributos[m[2]] !== undefined && (m[3] === undefined || el.atributos[m[2]] === m[3]);
}

export class ElBarra {
  /** @param {string} etiqueta @param {string[]} escrituras */
  constructor(etiqueta, escrituras) {
    this.etiqueta = etiqueta;
    this.escrituras = escrituras;
    this.atributos = /** @type {Record<string, string>} */ ({});
    this.hijos = /** @type {ElBarra[]} */ ([]);
    this.padre = /** @type {ElBarra | null} */ (null);
    this.oyentes = /** @type {Record<string, Function[]>} */ ({});
    this._texto = '';
    this.isContentEditable = false;
  }

  get textContent() { return this._texto; }
  set textContent(v) { this._texto = String(v); this.hijos = []; this.escrituras.push(String(v)); }
  get innerHTML() { return prohibido('innerHTML'); }
  set innerHTML(_v) { prohibido('innerHTML'); }
  get outerHTML() { return prohibido('outerHTML'); }
  set outerHTML(_v) { prohibido('outerHTML'); }
  get style() { return prohibido('style'); }
  insertAdjacentHTML() { return prohibido('insertAdjacentHTML'); }
  get firstChild() { return this.hijos[0] ?? null; }
  get parentNode() { return this.padre; }
  get nextSibling() { const h = this.padre?.hijos ?? []; return h[h.indexOf(this) + 1] ?? null; }
  get tagName() { return this.etiqueta.toUpperCase(); }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { if (/^(style|on)/i.test(k)) prohibido(`setAttribute ${k}`); this.atributos[k] = String(v); }
  /** @param {string} k */ getAttribute(k) { return this.atributos[k] ?? null; }
  /** @param {string} k */ hasAttribute(k) { return this.atributos[k] !== undefined; }
  /** @param {string} k */ removeAttribute(k) { delete this.atributos[k]; }
  /** @param {ElBarra} h */ appendChild(h) { h.padre?.removeChild(h); h.padre = this; this.hijos.push(h); return h; }
  /** @param {ElBarra} h @param {ElBarra | null} antes */
  insertBefore(h, antes) {
    h.padre?.removeChild(h);
    h.padre = this;
    const i = antes === null ? -1 : this.hijos.indexOf(antes);
    if (i < 0) this.hijos.push(h); else this.hijos.splice(i, 0, h);
    return h;
  }
  /** @param {ElBarra} h */ removeChild(h) { this.hijos.splice(this.hijos.indexOf(h), 1); h.padre = null; return h; }
  /** @param {string} t @param {Function} fn */ addEventListener(t, fn) { (this.oyentes[t] ??= []).push(fn); }
  /** Dispara los oyentes de un tipo (sin burbujeo: el evento se entrega a este elemento). @param {string} t @param {object} ev */
  disparar(t, ev) { for (const fn of this.oyentes[t] ?? []) fn(ev); }
  /** Todos los descendientes, en orden de documento. @returns {ElBarra[]} */
  descendientes() { return this.hijos.flatMap((h) => [h, ...h.descendientes()]); }
  /** Todo el texto del subarbol. @returns {string} */
  todoElTexto() { return this._texto + this.hijos.map((h) => h.todoElTexto()).join(' '); }
}

/**
 * @param {{ids?: string[]}} [opciones] ids de elementos de la pagina que ya existen
 * @returns {{doc: any, el: (id: string) => ElBarra, escrituras: string[], oyentes: Record<string, Function[]>, creados: ElBarra[]}}
 */
export function crearDocBarra({ ids = [] } = {}) {
  const escrituras = /** @type {string[]} */ ([]);
  const creados = /** @type {ElBarra[]} */ ([]);
  const body = new ElBarra('body', escrituras);
  for (const id of ids) {
    const e = new ElBarra('div', escrituras);
    e.setAttribute('id', id);
    body.appendChild(e);
  }
  const oyentes = /** @type {Record<string, Function[]>} */ ({});
  const nuevo = (/** @type {string} */ etiqueta) => { const e = new ElBarra(etiqueta, escrituras); creados.push(e); return e; };
  const buscar = (/** @type {string} */ id) => body.descendientes().find((e) => e.atributos.id === id) ?? null;
  const doc = {
    body,
    hidden: false,
    oyentes,
    createElement: nuevo,
    createElementNS: (/** @type {string} */ _ns, /** @type {string} */ etiqueta) => nuevo(etiqueta),
    getElementById: buscar,
    querySelector: (/** @type {string} */ selector) => {
      const pruebas = selector.split(',').map(coincidencia);
      return body.descendientes().find((e) => pruebas.some((p) => p(e))) ?? null;
    },
    addEventListener(/** @type {string} */ tipo, /** @type {Function} */ fn) { (oyentes[tipo] ??= []).push(fn); },
    disparar(/** @type {string} */ tipo, /** @type {object} */ evento) { for (const fn of oyentes[tipo] ?? []) fn(evento); },
  };
  return { doc, el: (id) => /** @type {ElBarra} */ (buscar(id)), escrituras, oyentes, creados };
}

/**
 * Evento de teclado de prueba.
 * @param {string} key
 * @param {Record<string, unknown>} [extra]
 */
export const tecla = (key, extra = {}) => ({ key, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, isComposing: false, defaultPrevented: false, repeat: false, target: null, ...extra });
