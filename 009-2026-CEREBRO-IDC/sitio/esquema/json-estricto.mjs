// Analizador de la foto de Cerebro IDC (009): acepta un SUBCONJUNTO de JSON, no todo JSON
// (ESPECIFICACION §4.2): solo ASCII, sin escapes de cadena, hasta 8 niveles de anidamiento.
// Ve lo que JSON.parse esconde: claves duplicadas, escapes y lexemas de números.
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

/** Código de la unidad en `pos`, FIN si no hay más; fuera de ASCII es NO_ASCII. */
function car(texto, pos) {
  if (pos >= texto.length) return FIN;
  const c = texto.charCodeAt(pos);
  return c > 0x7f ? falla('NO_ASCII') : c;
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

/**
 * Tras `\`: el subconjunto no admite escapes. Siempre lanza: NO_ASCII si es `\uXXXX` que
 * decodifica fuera de ASCII; JSON para cualquier otro escape.
 * @param {string} texto
 * @param {number} pos posición de la barra
 * @returns {never}
 */
function revisarEscape(texto, pos) {
  if (car(texto, pos + 1) !== 0x75) falla('JSON');
  let valor = 0;
  for (let i = 2; i <= 5; i += 1) {
    const c = car(texto, pos + i);
    if (!esHex(c)) falla('JSON');
    valor = valor * 16 + Number.parseInt(texto[pos + i], 16);
  }
  return valor > 0x7f ? falla('NO_ASCII') : falla('JSON');
}

function leerTexto(texto, pos) {
  let p = pos + 1;
  for (;;) {
    const c = car(texto, p);
    if (c === FIN || c < 0x20) falla('JSON');
    if (c === 0x22) {
      return { nodo: Object.freeze({ tipo: 'texto', valor: texto.slice(pos + 1, p) }), pos: p + 1 };
    }
    if (c === 0x5c) revisarEscape(texto, p);
    p += 1;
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
 * Analiza un texto del subconjunto de JSON que admite la foto (no todo JSON válido: sin
 * escapes de cadena, solo ASCII, máximo 8 niveles). Nunca lanza.
 * @param {string} texto
 * @returns {Readonly<{ok: true, nodo: object} | {ok: false, codigo: 'JSON'|'DUPLICADA'|'NO_ASCII'}>}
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
