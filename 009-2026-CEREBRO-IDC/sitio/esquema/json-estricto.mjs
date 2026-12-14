// Analizador de la foto de Cerebro IDC (009): JSON estricto con UTF-8 real (cerebro-2): admite
// los escapes de JSON y el texto fuera de ASCII; rechaza controles crudos, sustitutos sueltos y
// más de 8 niveles de anidamiento. Ve lo que JSON.parse esconde: claves duplicadas y lexemas de números.
// Portable: sin node:, sin estado de módulo.

/** Niveles máximos de arreglos y objetos anidados. */
export const PROFUNDIDAD_MAX = 8;

const FIN = -1;

/** Falla interna del análisis; nunca sale de `analizar`. */
class ErrorAnalisis extends Error {
  constructor(codigo) {
    super(codigo);
    this.codigo = codigo;
  }
}

const falla = (codigo) => {
  throw new ErrorAnalisis(codigo);
};

/** Código de la unidad en `pos`, FIN si no hay más. */
function car(texto, pos) {
  return pos >= texto.length ? FIN : texto.charCodeAt(pos);
}

const esDigito = (c) => c >= 0x30 && c <= 0x39;
const esHex = (c) => esDigito(c) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);

function saltarEspacios(texto, pos) {
  let p = pos;
  for (;;) {
    const c = car(texto, p);
    if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return p;
    p += 1;
  }
}

const ESCAPES = Object.freeze({
  0x22: '"', 0x5c: '\\', 0x2f: '/', 0x62: '\b', 0x66: '\f', 0x6e: '\n', 0x72: '\r', 0x74: '\t',
});

/**
 * Tras `\`: el escape de una letra o de `"`, `\` y `/`, o `\uXXXX`.
 * @param {string} texto
 * @param {number} pos posición de la barra
 * @returns {{texto: string, largo: number}} lo que decodifica y cuántas unidades ocupa
 */
function leerEscape(texto, pos) {
  const c = car(texto, pos + 1);
  if (Object.hasOwn(ESCAPES, c)) return { texto: ESCAPES[c], largo: 2 };
  if (c !== 0x75) return falla('JSON');
  let valor = 0;
  for (let i = 2; i <= 5; i += 1) {
    const h = car(texto, pos + i);
    if (!esHex(h)) falla('JSON');
    valor = valor * 16 + Number.parseInt(texto[pos + i], 16);
  }
  return { texto: String.fromCharCode(valor), largo: 6 };
}

/** Un sustituto UTF-16 suelto no se puede escribir en UTF-8: no es texto válido. */
const RE_SUSTITUTO_SUELTO = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function leerTexto(texto, pos) {
  let p = pos + 1;
  let valor = '';
  for (;;) {
    const c = car(texto, p);
    if (c === FIN || c < 0x20) falla('JSON');
    if (c === 0x22) {
      if (RE_SUSTITUTO_SUELTO.test(valor)) falla('JSON');
      return { nodo: Object.freeze({ tipo: 'texto', valor }), pos: p + 1 };
    }
    const e = c === 0x5c ? leerEscape(texto, p) : { texto: texto[p], largo: 1 };
    valor += e.texto;
    p += e.largo;
  }
}

function digitos(texto, pos) {
  let p = pos;
  while (esDigito(car(texto, p))) p += 1;
  return p === pos ? falla('JSON') : p;
}

function leerNumero(texto, pos) {
  let p = pos;
  if (car(texto, p) === 0x2d) p += 1;
  if (car(texto, p) === 0x30) p += 1;
  else p = digitos(texto, p);
  if (car(texto, p) === 0x2e) p = digitos(texto, p + 1);
  const e = car(texto, p);
  if (e === 0x65 || e === 0x45) {
    p += 1;
    const signo = car(texto, p);
    if (signo === 0x2b || signo === 0x2d) p += 1;
    p = digitos(texto, p);
  }
  return { nodo: Object.freeze({ tipo: 'numero', lexema: texto.slice(pos, p) }), pos: p };
}

const LITERALES = Object.freeze([
  ['true', Object.freeze({ tipo: 'booleano', valor: true })],
  ['false', Object.freeze({ tipo: 'booleano', valor: false })],
  ['null', Object.freeze({ tipo: 'nulo' })],
]);

function leerLiteral(texto, pos) {
  for (const [palabra, nodo] of LITERALES) {
    if (texto.startsWith(palabra, pos)) return { nodo, pos: pos + palabra.length };
  }
  return falla('JSON');
}

/** Lee elementos separados por coma hasta `cierre`; `leerItem` devuelve {item, pos}. */
function leerLista(texto, pos, cierre, leerItem) {
  const items = [];
  let p = saltarEspacios(texto, pos + 1);
  if (car(texto, p) === cierre) return { items, pos: p + 1 };
  for (;;) {
    const r = leerItem(p);
    items.push(r.item);
    p = saltarEspacios(texto, r.pos);
    const c = car(texto, p);
    if (c === cierre) return { items, pos: p + 1 };
    if (c !== 0x2c) falla('JSON');
    p = saltarEspacios(texto, p + 1);
  }
}

function leerArreglo(texto, pos, prof) {
  const r = leerLista(texto, pos, 0x5d, (p) => {
    const v = leerValor(texto, p, prof);
    return { item: v.nodo, pos: v.pos };
  });
  return { nodo: Object.freeze({ tipo: 'arreglo', items: Object.freeze(r.items) }), pos: r.pos };
}

function leerObjeto(texto, pos, prof) {
  const vistas = new Set();
  const r = leerLista(texto, pos, 0x7d, (p) => {
    if (car(texto, p) !== 0x22) falla('JSON');
    const clave = leerTexto(texto, p);
    if (vistas.has(clave.nodo.valor)) falla('DUPLICADA');
    vistas.add(clave.nodo.valor);
    const p2 = saltarEspacios(texto, clave.pos);
    if (car(texto, p2) !== 0x3a) falla('JSON');
    const v = leerValor(texto, saltarEspacios(texto, p2 + 1), prof);
    return { item: Object.freeze([clave.nodo.valor, v.nodo]), pos: v.pos };
  });
  return { nodo: Object.freeze({ tipo: 'objeto', pares: Object.freeze(r.items) }), pos: r.pos };
}

function leerValor(texto, pos, prof) {
  const c = car(texto, pos);
  if (c === 0x22) return leerTexto(texto, pos);
  if (c === 0x5b || c === 0x7b) {
    if (prof >= PROFUNDIDAD_MAX) falla('JSON');
    return c === 0x5b ? leerArreglo(texto, pos, prof + 1) : leerObjeto(texto, pos, prof + 1);
  }
  if (c === 0x2d || esDigito(c)) return leerNumero(texto, pos);
  return leerLiteral(texto, pos);
}

/**
 * Analiza un texto JSON estricto (máximo 8 niveles, claves únicas). Nunca lanza.
 * @param {string} texto
 * @returns {Readonly<{ok: true, nodo: object} | {ok: false, codigo: 'JSON'|'DUPLICADA'}>}
 */
export function analizar(texto) {
  try {
    const inicio = saltarEspacios(texto, 0);
    const r = leerValor(texto, inicio, 0);
    const fin = saltarEspacios(texto, r.pos);
    if (fin !== texto.length) falla('JSON');
    return Object.freeze({ ok: true, nodo: r.nodo });
  } catch (e) {
    const codigo = e instanceof ErrorAnalisis ? e.codigo : 'JSON';
    return Object.freeze({ ok: false, codigo });
  }
}
