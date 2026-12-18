// @ts-check
/**
 * Candado de pintado: busca sumideros de HTML o de código en lo que se publica de `sitio/`.
 * Lo usan `candado-pintado.test.mjs` (que lo prueba por mutación) y `estructura.test.mjs`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, relative, sep } from 'node:path';

/** Espacio de nombres SVG: única URL admitida (`createElementNS` la necesita). */
const NAMESPACE_SVG = /(['"`])http:\/\/www\.w3\.org\/2000\/svg\1/g;

/** @typedef {{nombre: string, patron: RegExp}} Regla */

/** @type {readonly Regla[]} */
export const REGLAS_JS = Object.freeze([
  ['innerHTML', /innerHTML/], ['outerHTML', /outerHTML/], ['insertAdjacentHTML', /insertAdjacentHTML/],
  ['document.write', /document\s*\.\s*write/], ['eval', /\beval\s*\(/], ['new Function', /new\s+Function\b/],
  ['Function()', /\bFunction\s*\(/], ['import()', /\bimport\s*\(/], ['.style', /\.style\b/],
  ['setAttribute style', /setAttribute\s*\(\s*['"`]style/i], ['setAttribute on*', /setAttribute\s*\(\s*['"`]on/i],
  ['asignar on*', /\.on[a-z]+\s*=[^=]/], ['setTimeout de texto', /set(?:Timeout|Interval)\s*\(\s*['"`]/],
  ['srcdoc', /srcdoc/i], ['createContextualFragment', /createContextualFragment/], ['DOMParser', /DOMParser/],
  ['cookie', /document\s*\.\s*cookie/], ['almacenamiento', /(?:local|session)Storage/], ['XMLHttpRequest', /XMLHttpRequest/],
  ['WebSocket', /WebSocket/], ['sendBeacon', /sendBeacon/], ['window.open', /window\s*\.\s*open/],
  ['http(s)://', /https?:\/\//i], ['// de protocolo', /['"`]\/\/[a-z0-9]/i], ['javascript:', /javascript:/i],
].map(([nombre, patron]) => Object.freeze({ nombre: String(nombre), patron: /** @type {RegExp} */ (patron) })));

// `<form` solo se admite con la forma exacta del botón de /logout; que haya UN solo formulario lo impone estructura.test.mjs.
/** @type {readonly Regla[]} */
export const REGLAS_HTML = Object.freeze([
  ['<style', /<style/i], ['style=', /\sstyle\s*=/i], ['on...=', /\son[a-z]+\s*=/i], ['<iframe', /<iframe/i],
  ['<object', /<object/i], ['<embed', /<embed/i], ['<form', /<form(?! method="post" action="\/logout">)/i], ['<base', /<base/i], ['<img', /<img/i],
  ['http(s)://', /https?:\/\//i], ['// de protocolo', /(?:src|href)\s*=\s*['"]\/\//i], ['javascript:', /javascript:/i],
  ['<script con contenido', /<script[^>]*>\s*[^\s<]/i], ['<script sin type=module', /<script(?![^>]*type\s*=\s*"module")/i],
  ['<link no stylesheet', /<link(?![^>]*rel\s*=\s*"stylesheet")/i],
].map(([nombre, patron]) => Object.freeze({ nombre: String(nombre), patron: /** @type {RegExp} */ (patron) })));

/** @type {readonly Regla[]} */
export const REGLAS_CSS = Object.freeze([
  ['@import', /@import/i], ['url()', /url\s*\(/i], ['expression()', /expression\s*\(/i], ['@font-face', /@font-face/i],
  ['http(s)://', /https?:\/\//i], ['javascript:', /javascript:/i], ['behavior', /behavior\s*:/i],
].map(([nombre, patron]) => Object.freeze({ nombre: String(nombre), patron: /** @type {RegExp} */ (patron) })));

/**
 * Excepciones por archivo (ruta relativa exacta): sustituyen el patron de UNA regla solo para ese archivo.
 * `app/ultimo-tablero.mjs` puede usar `localStorage` (el ultimo tablero elegido); `sessionStorage` sigue prohibido.
 * @type {ReadonlyMap<string, ReadonlyMap<string, RegExp>>}
 */
const EXCEPCIONES = new Map([
  ['app/ultimo-tablero.mjs', new Map([['almacenamiento', /sessionStorage/]])],
]);

/** Comentarios bien formados: de bloque (`/* ... *\/`) y de línea (`//` tras inicio, espacio o puntuación; no el de `https://`). */
const COMENTARIO_BLOQUE = /\/\*[\s\S]*?\*\//g;
const COMENTARIO_LINEA = /(^|[\s;{}(,])\/\/.*$/gm;

/** Reglas por extensión; `_headers` y lo demás no se escanea como código. */
const POR_EXTENSION = new Map([['.mjs', REGLAS_JS], ['.html', REGLAS_HTML], ['.css', REGLAS_CSS]]);

/**
 * @param {string} archivo ruta relativa a `sitio/` (importan la extensión y, para las excepciones, la ruta exacta)
 * @param {string} texto
 * @returns {string[]} nombres de las reglas que saltan
 */
export function buscarSumideros(archivo, texto) {
  const reglas = POR_EXTENSION.get(extname(archivo));
  if (reglas === undefined) return [];
  const limpio = texto.replace(NAMESPACE_SVG, "''");
  const sinComentarios = limpio.replace(COMENTARIO_BLOQUE, ' ').replace(COMENTARIO_LINEA, '$1');
  const propias = EXCEPCIONES.get(archivo);
  return reglas
    .filter((r) => (propias?.get(r.nombre) ?? r.patron).test(r.nombre === 'import()' ? sinComentarios : limpio))
    .map((r) => r.nombre);
}

/**
 * Todos los archivos bajo una carpeta, con ruta relativa y sin seguir enlaces.
 * @param {string} raiz
 * @returns {string[]}
 */
export function listarArchivos(raiz) {
  /** @type {string[]} */
  const salida = [];
  /** @param {string} dir */
  const recorrer = (dir) => {
    for (const nombre of readdirSync(dir)) {
      const ruta = join(dir, nombre);
      const info = statSync(ruta);
      if (info.isDirectory()) recorrer(ruta);
      else salida.push(relative(raiz, ruta).split(sep).join('/'));
    }
  };
  recorrer(raiz);
  return salida.sort();
}

/**
 * @param {string} raiz carpeta `sitio/`
 * @returns {{archivos: number, hallazgos: string[]}}
 */
export function escanearSitio(raiz) {
  const archivos = listarArchivos(raiz);
  const hallazgos = archivos.flatMap((a) => buscarSumideros(a, readFileSync(join(raiz, a), 'utf8')).map((h) => `${a}: ${h}`));
  return { archivos: archivos.length, hallazgos };
}

/**
 * Archivos que no están en la lista permitida (comparación exacta, sin prefijos).
 * @param {string[]} archivos
 * @param {readonly string[]} permitidos
 * @returns {string[]}
 */
export function fueraDeLista(archivos, permitidos) {
  return archivos.filter((a) => !permitidos.includes(a));
}
