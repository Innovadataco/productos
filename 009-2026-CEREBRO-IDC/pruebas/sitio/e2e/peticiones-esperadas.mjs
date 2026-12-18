// Las peticiones que la pagina debe hacer al cargar, derivadas de `index.html` y de los `import` reales (sin numero fijo).
import { readFileSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { NOMBRE_HTML } from '../nombre-html.mjs';

const RE_IMPORT = /^\s*(?:import|export)\b[^'";]*?(?:from\s*)?['"](\.{1,2}\/[^'"]+)['"]/gm;
const RE_SCRIPT = /<script[^>]*\ssrc="([^"]+)"/g;
const RE_ESTILO = /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g;
const FIJAS = Object.freeze(['/foto.json', '/eventos']);

const PAGINA_POR_OMISION = 'index.html';

/**
 * @param {string} raiz carpeta `sitio/`
 * @param {string} [pagina] html de la pagina (por omision `index.html`)
 * @param {{documento?: string, fijas?: readonly string[]}} [o] `documento`: ruta con que se pide la pagina (por omision `/`); `fijas`: peticiones que no salen del html (por omision foto y eventos)
 * @returns {string[]} las rutas (con `/` inicial, ordenadas) que carga la pagina de `raiz`: documento, estilos, modulos alcanzables y las fijas
 */
export function peticionesEsperadas(raiz, pagina = PAGINA_POR_OMISION, { documento = '/', fijas = FIJAS } = {}) {
  if (typeof pagina !== 'string' || !NOMBRE_HTML.test(pagina)) throw new Error('pagina: se espera el nombre de un .html simple');
  const html = readFileSync(join(raiz, pagina), 'utf8');
  const absoluta = (ruta) => posix.join('/', ruta);
  const vistos = new Set();
  const pendientes = [...html.matchAll(RE_SCRIPT)].map((m) => absoluta(m[1]));
  while (pendientes.length > 0) {
    const ruta = pendientes.pop();
    if (vistos.has(ruta)) continue;
    vistos.add(ruta);
    if (!existsSync(join(raiz, ruta))) throw new Error(`modulo importado que no existe: ${ruta}`);
    const fuente = readFileSync(join(raiz, ruta), 'utf8');
    for (const m of fuente.matchAll(RE_IMPORT)) pendientes.push(posix.join(posix.dirname(ruta), m[1]));
  }
  const estilos = [...html.matchAll(RE_ESTILO)].map((m) => absoluta(m[1]));
  return [...new Set([documento, ...estilos, ...vistos, ...fijas])].sort();
}
