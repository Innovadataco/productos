// Delta de la foto `cerebro-2`: diferencia(a, b) y aplicar(foto, delta). Puro y compartido por el
// servidor (que calcula el delta) y la página (que lo aplica y luego valida la foto resultante).
// Un delta es JSON: { pon: [{ruta, valor}], quita: [ruta] }. Las listas del mismo largo se comparan
// elemento por elemento; si cambia el largo, la lista entera va en un `pon`.
// Portable: sin node:, sin estado de módulo.

const PROHIBIDAS = ['__proto__', 'constructor', 'prototype'];
const RECHAZO = Object.freeze({ ok: false });

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esContenedor = (v) => v !== null && typeof v === 'object';
const copiar = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** Dos valores JSON son iguales (mismas claves y valores). */
function iguales(a, b) {
  if (!esContenedor(a) || !esContenedor(b)) return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && iguales(a[k], b[k]));
}

/** Acumula en `cambios` lo que hay que hacer para pasar de `a` a `b` bajo `ruta`. */
function comparar(a, b, ruta, cambios) {
  if (iguales(a, b)) return;
  const mismoTipo = esObjeto(a) && esObjeto(b);
  const mismaLista = Array.isArray(a) && Array.isArray(b) && a.length === b.length;
  if (!mismoTipo && !mismaLista) {
    cambios.pon.push({ ruta, valor: copiar(b) });
    return;
  }
  const claves = mismaLista ? Object.keys(b) : [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const indice = (k) => (mismaLista ? Number(k) : k);
  for (const k of claves) {
    if (!Object.hasOwn(b, k)) cambios.quita.push([...ruta, indice(k)]);
    else comparar(Object.hasOwn(a, k) ? a[k] : undefined, b[k], [...ruta, indice(k)], cambios);
  }
}

/**
 * Lo que cambia de `a` a `b`.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {{pon: Array<{ruta: Array<string|number>, valor: unknown}>, quita: Array<Array<string|number>>}}
 */
export function diferencia(a, b) {
  const cambios = { pon: [], quita: [] };
  if (esContenedor(a) && esContenedor(b)) comparar(a, b, [], cambios);
  return cambios;
}

/** ¿El delta no cambia nada? */
export function esVacio(delta) {
  return esObjeto(delta) && Array.isArray(delta.pon) && Array.isArray(delta.quita)
    && delta.pon.length === 0 && delta.quita.length === 0;
}

const rutaValida = (ruta) => Array.isArray(ruta) && ruta.length > 0
  && ruta.every((k) => (typeof k === 'string' && !PROHIBIDAS.includes(k)) || Number.isInteger(k) && k >= 0);

/** El contenedor que está en `ruta` (menos su último paso), o null si no existe. */
function padreDe(raiz, ruta) {
  let actual = raiz;
  for (const k of ruta.slice(0, -1)) {
    if (!esContenedor(actual) || !Object.hasOwn(actual, k)) return null;
    actual = actual[k];
  }
  return esContenedor(actual) ? actual : null;
}

function ponerEn(raiz, { ruta, valor }) {
  const padre = padreDe(raiz, ruta);
  const k = ruta.at(-1);
  const coincide = padre !== null && Array.isArray(padre) === Number.isInteger(k);
  const existe = coincide && (Object.hasOwn(padre, k) || (Array.isArray(padre) ? false : true));
  if (!existe || valor === undefined) return false;
  padre[k] = copiar(valor);
  return true;
}

function quitarEn(raiz, ruta) {
  const padre = padreDe(raiz, ruta);
  const k = ruta.at(-1);
  if (padre === null || Array.isArray(padre) || !Object.hasOwn(padre, k)) return false;
  delete padre[k];
  return true;
}

const pon = (c) => esObjeto(c) && rutaValida(c.ruta);

/**
 * Aplica un delta a una copia de `foto`. No cambia `foto` ni `delta`. Un delta mal formado o con una
 * ruta que no existe da `{ok: false}`; nunca lanza.
 * @param {unknown} foto
 * @param {unknown} delta
 * @returns {Readonly<{ok: true, foto: object}> | Readonly<{ok: false}>}
 */
export function aplicar(foto, delta) {
  const bien = esObjeto(foto) && esObjeto(delta) && Array.isArray(delta.pon) && Array.isArray(delta.quita)
    && delta.pon.every(pon) && delta.quita.every(rutaValida);
  if (!bien) return RECHAZO;
  const resultado = copiar(foto);
  const quitado = delta.quita.every((ruta) => quitarEn(resultado, ruta));
  const puesto = delta.pon.every((c) => ponerEn(resultado, c));
  return quitado && puesto ? Object.freeze({ ok: true, foto: resultado }) : RECHAZO;
}
