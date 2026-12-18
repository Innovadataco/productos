// Las peticiones que la pagina debe hacer al cargar, derivadas de `index.html` y de los `import` reales (sin numero fijo).
import { readFileSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';

const RE_IMPORT = /^\s*(?:import|export)\b[^'";]*?(?:from\s*)?['"](\.{1,2}\/[^'"]+)['"]/gm;
const RE_SCRIPT = /<script[^>]*\ssrc="([^"]+)"/g;
const RE_ESTILO = /<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g;
const FIJAS = Object.freeze(['/foto.json', '/eventos']);

/** @returns {string[]} las rutas (con `/` inicial, ordenadas) que carga la pagina de `raiz`: documento, estilos, modulos alcanzables, foto y eventos */
export function peticionesEsperadas(raiz) {
  const html = readFileSync(join(raiz, 'index.html'), 'utf8');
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
  return [...new Set(['/', ...estilos, ...vistos, ...FIJAS])].sort();
}
