// @ts-check
/**
 * e2e del login real: Chromium contra servidor/servidor.mjs (no el de pruebas), sobre `localhost`.
 * Se usa `localhost` y no `127.0.0.1` porque el navegador solo lo trata como seguro (cookies Secure y __Host-).
 * Corre aparte: `PLAYWRIGHT_CORE=<carpeta> node --test 'pruebas/sitio/e2e/*.e2e.mjs'`. Sin skip.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conServidor, CLAVE_PRUEBA, USUARIO_PRUEBA } from '../../servidor/ayuda.mjs';
import { abrirNavegador } from './navegador.mjs';

const SITIO = fileURLToPath(new URL('../../../sitio/', import.meta.url));
const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');

/** @param {string} dir @param {string} [prefijo] @returns {Record<string, string>} */
function leerSitio(dir, prefijo = '') {
  return Object.fromEntries(readdirSync(dir).flatMap((n) => {
    const ruta = join(dir, n);
    return statSync(ruta).isDirectory() ? Object.entries(leerSitio(ruta, `${prefijo}${n}/`)) : [[`${prefijo}${n}`, readFileSync(ruta, 'utf8')]];
  }));
}

/** @type {any} */ let navegador;
/** @type {any} */ let srv;
before(async () => {
  navegador = await abrirNavegador();
  srv = await conServidor({ ...leerSitio(SITIO), 'foto.json': FOTO }, { sinSesion: true, limite: { maxFallos: 100, ventanaMs: 60 * 1000 } });
});
after(async () => { await navegador?.close(); await srv?.cerrar(); });

/** @param {any} page @param {string} usuario @param {string} clave */
async function entrar(page, usuario, clave) {
  await page.fill('#usuario', usuario);
  await page.fill('#clave', clave);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click('button[type=submit]')]);
}

test('login real: sin sesión va al formulario; clave mala lo repite; la buena entra con cookie __Host-; «Cerrar sesión» sale', async () => {
  const base = `http://localhost:${srv.puerto}`;
  const contexto = await navegador.newContext();
  const page = await contexto.newPage();
  /** @type {string[]} */ const consola = [];
  page.on('console', (/** @type {any} */ m) => consola.push(m.text()));
  try {
    await page.goto(`${base}/`);
    assert.equal(new URL(page.url()).pathname, '/login');
    await entrar(page, USUARIO_PRUEBA, 'otra-clave-inventada');
    assert.ok((await page.innerText('body')).includes('Usuario o clave incorrectos'), await page.innerText('body') + page.url());
    assert.deepEqual(await contexto.cookies(), []);
    await page.goto(`${base}/login`);
    await entrar(page, USUARIO_PRUEBA, CLAVE_PRUEBA);
    await page.waitForURL(`${base}/`);
    const [cookie] = await contexto.cookies();
    assert.deepEqual([cookie.name, cookie.httpOnly, cookie.secure, cookie.sameSite, cookie.path], ['__Host-cerebro', true, true, 'Strict', '/']);
    assert.equal(await page.locator('#home-saludo').count(), 1, 'tras entrar, «/» es el Home');
    await page.goto(`${base}/index.html`);
    await page.waitForFunction(() => !document.body.classList.contains('estado-cargando'), null, { timeout: 5000 });
    await Promise.all([page.waitForURL(`${base}/login`), page.click('.cab-fila button')]);
    assert.deepEqual(await contexto.cookies(), []);
    await page.goto(`${base}/`);
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.deepEqual(consola.filter((l) => /Content Security Policy|Refused/i.test(l)), []);
  } finally { await contexto.close(); }
});

test('login real sobre http://127.0.0.1: Chromium guarda la cookie __Host- Secure (una sola cookie)', async () => {
  const base = `http://127.0.0.1:${srv.puerto}`;
  const contexto = await navegador.newContext();
  const page = await contexto.newPage();
  try {
    await page.goto(`${base}/login`);
    await entrar(page, USUARIO_PRUEBA, CLAVE_PRUEBA);
    const guardada = (await contexto.cookies()).length;
    process.stdout.write(`# e2e: cookie __Host- Secure guardada sobre http://127.0.0.1: ${guardada === 1 ? 'sí' : 'no'}\n`);
    assert.equal(guardada, 1);
  } finally { await contexto.close(); }
});
