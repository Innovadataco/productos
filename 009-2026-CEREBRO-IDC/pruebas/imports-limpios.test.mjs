// monitor-5 · imports limpios: ningún nombre importado queda sin usar y ningún módulo se importa dos veces en el mismo archivo.
// Estático y sin red: lee el texto de cada módulo de `recolector/` y `sitio/app/` (revisión de código de monitor-5, BAJO 1 y 2).
// Lo de «sin usar» se exige solo a los módulos que monitor-5 tocó y limpió; otros módulos de `main` traen imports sin usar de antes
// (compuerta, foto, fuentes, integraciones, …): se limpian en su propio frente, no aquí. Lo de «dos veces» se exige a todos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const RAIZ = new URL('../', import.meta.url);
const CARPETAS = ['recolector/', 'sitio/app/'];
/** Módulos tocados por monitor-5 cuyos imports ya están limpios. */
const LIMPIOS = Object.freeze(['recolector/monitor.mjs', 'sitio/app/tokens-pintar.mjs']);
const RE_IMPORT = /^import\s+(?:([\w$]+)\s*,?\s*)?(?:\*\s+as\s+([\w$]+)|\{([^}]*)\})?\s*from\s+'([^']+)';?/gm;

/** Los módulos .mjs de las carpetas revisadas, con su texto. */
const modulos = CARPETAS.flatMap((c) => readdirSync(new URL(c, RAIZ)).filter((n) => n.endsWith('.mjs')).map((n) => [c + n, readFileSync(new URL(c + n, RAIZ), 'utf8')]));

/** Los imports de un texto: `{origen, nombres}` (el nombre local de cada uno). */
function importsDe(texto) {
  return [...texto.matchAll(RE_IMPORT)].map((m) => ({
    origen: m[4],
    nombres: [m[1], m[2], ...(m[3] ?? '').split(',').map((x) => x.trim().split(/\s+as\s+/).pop())].filter((n) => n !== undefined && n !== ''),
  }));
}

test('el revisor encuentra los imports (guardia: no pasa en vacío)', () => {
  assert.ok(modulos.length > 50);
  assert.deepEqual(importsDe("import { a, b as c } from './x.mjs';\nimport d from './y.mjs';"), [{ origen: './x.mjs', nombres: ['a', 'c'] }, { origen: './y.mjs', nombres: ['d'] }]);
});

test('ningún nombre importado queda sin usar en los módulos limpios', () => {
  assert.equal(modulos.filter(([r]) => LIMPIOS.includes(r)).length, LIMPIOS.length);
  const sobrantes = [];
  for (const [ruta, texto] of modulos.filter(([r]) => LIMPIOS.includes(r))) {
    const cuerpo = texto.replace(RE_IMPORT, '');
    for (const { nombres } of importsDe(texto)) {
      for (const n of nombres) if (!new RegExp(`(?<![\\w$.])${n.replace(/\$/g, '\\$')}(?![\\w$])`).test(cuerpo)) sobrantes.push(`${ruta}: ${n}`);
    }
  }
  assert.deepEqual(sobrantes, []);
});

test('ningún módulo se importa dos veces en el mismo archivo', () => {
  const repetidos = [];
  for (const [ruta, texto] of modulos) {
    const vistos = new Set();
    for (const { origen } of importsDe(texto)) {
      if (vistos.has(origen)) repetidos.push(`${ruta}: ${origen}`);
      vistos.add(origen);
    }
  }
  assert.deepEqual(repetidos, []);
});
