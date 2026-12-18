// La lista de peticiones del e2e C8 se deriva de los imports reales: un modulo de mas o de menos cambia la cuenta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { peticionesEsperadas } from './e2e/peticiones-esperadas.mjs';

function conSitio(archivos, fn) {
  const raiz = mkdtempSync(join(tmpdir(), 'cerebro-pet-'));
  try {
    for (const [ruta, texto] of Object.entries(archivos)) {
      mkdirSync(join(raiz, ruta, '..'), { recursive: true });
      writeFileSync(join(raiz, ruta), texto);
    }
    return fn(raiz);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
}
const HTML = '<link rel="stylesheet" href="estilos/p.css"><script type="module" src="app/a.mjs"></script>';
const BASE = { 'index.html': HTML, 'app/a.mjs': "import { x } from './b.mjs';\nimport { y } from '../esquema/e.mjs';\n/** @type {import('./huerfano.mjs').T} */\n", 'app/b.mjs': "export * from './c.mjs';\n", 'app/c.mjs': 'export const c = 1;\n', 'esquema/e.mjs': 'export const y = 1;\n', 'app/huerfano.mjs': 'export const h = 1;\n' };

test('peticionesEsperadas: documento, estilos, modulos alcanzables (con subidas) y las dos fijas; ni huerfanos ni tipos JSDoc', () => {
  assert.deepEqual(conSitio(BASE, peticionesEsperadas), ['/', '/app/a.mjs', '/app/b.mjs', '/app/c.mjs', '/esquema/e.mjs', '/estilos/p.css', '/eventos', '/foto.json']);
});

test('peticionesEsperadas: importar un modulo nuevo suma uno; un archivo sin importar no cuenta; un import roto falla', () => {
  const antes = conSitio(BASE, peticionesEsperadas).length;
  assert.equal(conSitio({ ...BASE, 'app/c.mjs': "import './d.mjs';\n", 'app/d.mjs': '' }, peticionesEsperadas).length, antes + 1);
  assert.equal(conSitio({ ...BASE, 'app/suelto.mjs': '' }, peticionesEsperadas).length, antes);
  assert.throws(() => conSitio({ ...BASE, 'app/c.mjs': "import './falta.mjs';\n" }, peticionesEsperadas), /no existe/);
});

test('peticionesEsperadas: un import de varias lineas tambien cuenta', () => {
  const r = conSitio({ ...BASE, 'app/c.mjs': "import {\n  a,\n  b,\n} from './d.mjs';\n", 'app/d.mjs': '' }, peticionesEsperadas);
  assert.ok(r.includes('/app/d.mjs'));
});

test('peticionesEsperadas: sobre el sitio real incluye hora.mjs y principal.mjs', () => {
  const real = peticionesEsperadas(new URL('../../sitio', import.meta.url).pathname);
  for (const r of ['/app/principal.mjs', '/app/hora.mjs', '/foto.json', '/eventos', '/']) assert.ok(real.includes(r), r);
});

const HOME = '<link rel="stylesheet" href="estilos/h.css"><script type="module" src="app/h.mjs"></script>';
const CON_HOME = { ...BASE, 'home.html': HOME, 'app/h.mjs': "import { c } from './c.mjs';\nimport { z } from './solo-home.mjs';\n", 'app/solo-home.mjs': 'export const z = 1;\n' };

test('peticionesEsperadas: sin pagina lee index.html (igual que antes); con pagina lee ese html y no el otro', () => {
  const porOmision = conSitio(CON_HOME, peticionesEsperadas);
  assert.deepEqual(porOmision, conSitio(CON_HOME, (r) => peticionesEsperadas(r, 'index.html')));
  assert.deepEqual(porOmision, conSitio(BASE, peticionesEsperadas));
  const home = conSitio(CON_HOME, (r) => peticionesEsperadas(r, 'home.html'));
  assert.deepEqual(home, ['/', '/app/c.mjs', '/app/h.mjs', '/app/solo-home.mjs', '/estilos/h.css', '/eventos', '/foto.json']);
  assert.ok(!home.includes('/app/a.mjs') && !home.includes('/estilos/p.css'));
  assert.ok(!conSitio(CON_HOME, peticionesEsperadas).includes('/app/solo-home.mjs'));
});

test('peticionesEsperadas: documento y fijas son opcionales; una pagina que no existe falla', () => {
  const mapa = conSitio(CON_HOME, (r) => peticionesEsperadas(r, 'home.html', { documento: '/home.html', fijas: ['/monitor.json'] }));
  assert.deepEqual(mapa, ['/app/c.mjs', '/app/h.mjs', '/app/solo-home.mjs', '/estilos/h.css', '/home.html', '/monitor.json']);
  assert.throws(() => conSitio(CON_HOME, (r) => peticionesEsperadas(r, 'falta.html')), /ENOENT|pagina/);
  for (const mala of ['../index.html', 'app/a.mjs', '/index.html', '']) assert.throws(() => conSitio(CON_HOME, (r) => peticionesEsperadas(r, mala)), /pagina/, mala);
});
