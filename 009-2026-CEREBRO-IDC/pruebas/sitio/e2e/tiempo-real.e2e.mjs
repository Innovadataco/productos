// @ts-check
/**
 * e2e del tiempo real (ETAPA 2, PR1): Chromium contra el servidor REAL (`servidor/servidor.mjs`, puerto 0) sobre una
 * raíz temporal con copia de `sitio/` y la foto ficticia entregada con el `entregar` real de `recolector/entrega.mjs`.
 * Entre el navegador y el servidor va `proxy-corte.mjs`, que corta `/eventos`, inyecta flujos y cuenta peticiones.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/tiempo-real.e2e.mjs`.
 * Sin skip: si falta la herramienta, falla. Datos inventados; el proxy y el servidor se apagan en `finally`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { arrancar, cerrar } from '../../../servidor/servidor.mjs';
import { entregar } from '../../../recolector/entrega.mjs';
import { validarFoto } from '../../../sitio/esquema/validar.mjs';
import { SIN_DATOS_MS } from '../../../sitio/app/barra.mjs';
import { ESPERA_INICIAL_MS } from '../../../sitio/app/sse.mjs';
import { INTERVALO_LECTURA_MS } from '../../../sitio/app/ciclo.mjs';
import { crearArchivoAcceso, CLAVE_PRUEBA, USUARIO_PRUEBA } from '../../servidor/ayuda.mjs';
import { crearProxy } from './proxy-corte.mjs';
import { abrirNavegador, abrirPagina, AHORA_MS } from './navegador.mjs';

const SITIO = fileURLToPath(new URL('../../../sitio/', import.meta.url));
const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const GENERADA_MS = Date.parse(JSON.parse(FOTO).generada);
const PING_RAPIDO_MS = 50;
const MS_SEGUNDO = 1000;
const TOPE_PUNTA_A_PUNTA_MS = 5000;
const PASO_MS = 20;
const ESPERA_MS = 5000;
const EN_VIVO = 'EN VIVO · foto 10:20';
const RECONECTANDO = 'RECONECTANDO · foto 10:20';
/** Ruta del Control de operación: `/` ahora es el Home. */
const CONSOLA = '/index.html';
const AMBAR = 'rgb(245, 158, 11)';

/** @type {any} */ let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

const dormir = (/** @type {number} */ ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Espera (tiempo real, con tope) a que `condicion()` sea cierta. @param {() => boolean} condicion @param {string} nombre */
async function hasta(condicion, nombre) {
  const inicio = Date.now();
  while (!condicion()) {
    if (Date.now() - inicio > ESPERA_MS) throw new Error(`no ocurrió: ${nombre}`);
    await dormir(PASO_MS);
  }
}

/** Espera a que el texto de `selector` sea `esperado` (o empiece por él con `prefijo`). @param {any} page */
const esperarTexto = (page, /** @type {string} */ selector, /** @type {string} */ esperado, prefijo = false) => page.waitForFunction(
  ([s, t, p]) => { const x = document.querySelector(s)?.textContent ?? ''; return p ? x.startsWith(t) : x === t; },
  [selector, esperado, prefijo], { timeout: ESPERA_MS },
);

/** @param {any} page @param {string} selector @returns {Promise<string>} */
const textoDe = (page, selector) => page.evaluate((/** @type {string} */ s) => document.querySelector(s)?.textContent ?? '', selector);
/** @param {any} page */
const filas = (page) => page.evaluate(() => document.querySelectorAll('.fila-consola').length);

/**
 * La foto ficticia con un evento nuevo (y, si se pide, un mensaje que anima y un estado que cambia). Siempre válida.
 * @param {{marca: string, mensaje?: boolean, atencion?: boolean}} o
 * @returns {string}
 */
function fotoNueva({ marca, mensaje = false, atencion = false }) {
  const f = JSON.parse(FOTO);
  const base = { hora: '10:21', para: null, repo: null, producto: null, cantidad: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null };
  f.eventos = [mensaje ? { ...base, tipo: 'MENSAJE', de: 'lider', para: 'fabrica_pi', texto: marca } : { ...base, tipo: 'SESION', de: 'desarrollo_cerebro', texto: marca }, ...f.eventos];
  if (atencion) f.cabecera.estado_general = 'ATENCION';
  const texto = JSON.stringify(f);
  assert.equal(validarFoto(texto).ok, true, 'la foto de la prueba debe ser válida');
  return texto;
}

/**
 * Servidor REAL sobre raíz temporal + proxy + página; corre `fn` y apaga todo en `finally`.
 * @param {{abierto?: boolean, reducido?: boolean, ahoraMs?: number, pingMs?: number, conCookie?: boolean, cuerpo?: string}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conEntorno({ abierto = true, reducido = false, ahoraMs = AHORA_MS, pingMs = PING_RAPIDO_MS, conCookie = false, cuerpo = FOTO }, fn) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'cerebro-e2e-tr-')));
  const raiz = join(base, 'raiz');
  mkdirSync(raiz, { mode: 0o755 });
  cpSync(SITIO, raiz, { recursive: true });
  /** @type {any} */ let servidor = null;
  /** @type {any} */ let proxy = null;
  /** @type {any} */ let p = null;
  try {
    const entrega = await entregar({ dir: raiz, bytes: Buffer.from(cuerpo) });
    assert.equal(entrega.ok, true, 'la entrega real de la foto ficticia');
    servidor = await arrancar({ raiz, puerto: 0, acceso: await crearArchivoAcceso(base), abierto, canal: { pingMs } });
    proxy = await crearProxy({ puertoDestino: servidor.address().port });
    p = await abrirPagina(navegador, proxy, { reducido, ahoraMs });
    /** @type {string[]} */ const errores = [];
    p.page.on('pageerror', (/** @type {Error} */ e) => errores.push(e.message));
    if (conCookie) {
      await p.page.goto(`${proxy.url}/login`);
      await p.page.fill('#usuario', USUARIO_PRUEBA);
      await p.page.fill('#clave', CLAVE_PRUEBA);
      await Promise.all([p.page.waitForURL(`${proxy.url}/`), p.page.click('button[type=submit]')]);
      assert.equal((await p.contexto.cookies()).length, 1, 'la cookie de sesión de prueba');
    }
    await fn({ ...p, proxy, errores, raiz, entregarFoto: (/** @type {string} */ t) => entregar({ dir: raiz, bytes: Buffer.from(t) }) });
  } finally {
    await p?.contexto.close();
    await proxy?.cerrar();
    if (servidor) await cerrar(servidor);
    rmSync(base, { recursive: true, force: true });
  }
}

/** La página carga y queda EN VIVO por el canal (pie «en tiempo real»). @param {any} c */
async function hastaEnVivo({ page, ir }) {
  await ir(CONSOLA);
  await esperarTexto(page, '#barra-estado', EN_VIVO);
  await page.waitForFunction(() => document.querySelector('#pie-1')?.textContent?.includes('en tiempo real') === true, null, { timeout: ESPERA_MS });
}

/** Avanza el reloj de la página `ms` en pasos de un segundo, esperando un ping real entre paso y paso. @param {any} c @param {number} ms */
async function avanzarConLatidos({ page, proxy }, ms) {
  for (let t = 0; t < ms; t += MS_SEGUNDO) {
    const antes = proxy.eventos('ping');
    await page.clock.runFor(MS_SEGUNDO);
    await hasta(() => proxy.eventos('ping') > antes, 'un ping del servidor real');
  }
}

test('(i) llega `foto` por el canal: EN VIVO y «en tiempo real»; en más de un minuto de página no se pide /foto.json otra vez', async () => {
  await conEntorno({ ahoraMs: GENERADA_MS + 30 * MS_SEGUNDO }, async (c) => {
    await hastaEnVivo(c);
    assert.equal(c.proxy.eventos('foto'), 1);
    assert.equal(c.proxy.cuenta('/foto.json'), 1, 'solo la lectura inicial');
    await avanzarConLatidos(c, INTERVALO_LECTURA_MS + MS_SEGUNDO);
    assert.equal(await textoDe(c.page, '#barra-estado'), EN_VIVO);
    assert.equal(c.proxy.cuenta('/foto.json'), 1, 'con el canal sano la lectura periódica no pide la foto');
    assert.equal(await textoDe(c.page, '#bn-vivo'), 'En vivo · foto de 10:20', 'la barra de tableros copia el estado de la consola y no pide la foto');
    assert.ok(c.proxy.eventos('ping') >= INTERVALO_LECTURA_MS / MS_SEGUNDO);
    assert.deepEqual(c.errores, []);
  });
});

test('(ii) una foto nueva entregada llega como `delta`, se pinta y se mide el tiempo de punta a punta', async () => {
  const marca = 'Evento inventado e2e delta';
  await conEntorno({}, async (c) => {
    /** @type {number | null} */ let visto = null;
    await c.page.exposeFunction('__visto', () => { visto ??= performance.now(); });
    await c.page.addInitScript((/** @type {string} */ m) => {
      document.addEventListener('DOMContentLoaded', () => {
        const mirar = () => { if (document.getElementById('filas')?.textContent?.includes(m)) { /** @type {any} */ (window).__visto(); obs.disconnect(); } };
        const obs = new MutationObserver(mirar);
        obs.observe(document.body, { subtree: true, childList: true, characterData: true });
      });
    }, marca);
    await hastaEnVivo(c);
    const antes = await filas(c.page);
    const inicio = performance.now();
    assert.equal((await c.entregarFoto(fotoNueva({ marca }))).ok, true);
    const fin = performance.now();
    await hasta(() => visto !== null, 'la fila nueva en el DOM');
    const desdeInicio = Math.round(/** @type {number} */ (visto) - inicio);
    const desdeFin = Math.round(/** @type {number} */ (visto) - fin);
    process.stdout.write(`# e2e: punta a punta, entrega de la foto -> fila nueva en el DOM: ${desdeInicio} ms desde que empieza la entrega (${desdeFin} ms desde que termina)\n`);
    assert.equal(await filas(c.page), antes + 1);
    assert.equal(c.proxy.eventos('delta'), 1, 'la foto nueva viaja como delta');
    assert.equal(c.proxy.eventos('foto'), 1, 'solo la foto del comienzo');
    assert.equal(c.proxy.cuenta('/foto.json'), 1);
    assert.ok(desdeInicio < TOPE_PUNTA_A_PUNTA_MS, `punta a punta ${desdeInicio} ms, no baja de ${TOPE_PUNTA_A_PUNTA_MS} ms`);
    assert.equal(await textoDe(c.page, '#barra-estado'), EN_VIVO);
    assert.deepEqual(c.errores, []);
  });
});

test('(iii) el proxy corta /eventos: RECONECTANDO; +1 minuto = +1 lectura de /foto.json; al pasar SIN_DATOS_MS desde `generada`, SIN DATOS', async () => {
  await conEntorno({}, async (c) => {
    await hastaEnVivo(c);
    c.proxy.cortar();
    await esperarTexto(c.page, '#barra-estado', RECONECTANDO);
    assert.equal(await textoDe(c.page, '#bn-vivo'), 'Reconectando · foto de 10:20', 'B9: reconectando, la barra no dice «En vivo» y muestra la hora de la foto');
    assert.equal(await c.page.evaluate(() => getComputedStyle(document.querySelector('#barra-estado')).color), AMBAR);
    const lecturas = c.proxy.cuenta('/foto.json');
    await c.page.clock.runFor(INTERVALO_LECTURA_MS);
    await hasta(() => c.proxy.cuenta('/foto.json') > lecturas, 'la lectura de /foto.json');
    await dormir(PASO_MS * 5);
    assert.equal(c.proxy.cuenta('/foto.json'), lecturas + 1, 'un minuto, una lectura');
    assert.ok(c.proxy.cuenta('/eventos') >= 2, 'la página intentó reconectar y el proxy dijo 503');
    const restante = GENERADA_MS + SIN_DATOS_MS - (AHORA_MS + INTERVALO_LECTURA_MS);
    assert.ok(restante >= 0, 'el escenario debe llegar al límite con la foto aún válida');
    await c.page.clock.runFor(restante);
    assert.equal(await textoDe(c.page, '#barra-estado'), RECONECTANDO, 'en el límite exacto todavía no es SIN DATOS');
    await c.page.clock.runFor(MS_SEGUNDO);
    await esperarTexto(c.page, '#barra-estado', 'SIN DATOS', true);
    assert.equal(await textoDe(c.page, '#estado-vivo'), 'SIN DATOS');
    await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'SIN DATOS', null, { timeout: ESPERA_MS });
    c.proxy.dejarPasar();
    assert.deepEqual(c.errores, []);
  });
});

/** Foto con la misma forma que la ficticia pero de otro esquema: la página no debe aceptarla. */
const fotoOtroEsquema = () => JSON.stringify({ ...JSON.parse(FOTO), esquema: 'cerebro-99', cabecera: { ...JSON.parse(FOTO).cabecera, estado_general: 'FALLA' } });
const INVALIDAS = Object.freeze([
  ['JSON roto', 'event: foto\nid: 5\ndata: {"esquema":"cerebro-2","generada":\n\n'],
  ['esquema ajeno', `event: foto\nid: 5\ndata: ${fotoOtroEsquema()}\n\n`],
]);

for (const [nombre, flujo] of INVALIDAS) {
  test(`(iv) foto inválida por el canal (${nombre}): no se pinta, queda la última válida, la barra RECONECTANDO y la página sigue entera`, async () => {
    await conEntorno({}, async (c) => {
      await hastaEnVivo(c);
      const filasAntes = await filas(c.page);
      c.proxy.cortar();
      await esperarTexto(c.page, '#barra-estado', RECONECTANDO);
      c.proxy.inyectar([flujo]);
      await c.page.clock.runFor(Math.ceil(ESPERA_INICIAL_MS * 1.2) + 1);
      await hasta(() => c.proxy.inyectadosCerrados() >= 1, 'el cliente cierra el flujo con la foto inválida');
      assert.equal(await textoDe(c.page, '#barra-estado'), RECONECTANDO);
      assert.equal(await textoDe(c.page, '#cab-estado-texto'), 'NOMINAL', 'la foto inválida no se pintó');
      assert.equal(await filas(c.page), filasAntes);
      assert.deepEqual(await c.page.evaluate(() => [...document.body.classList]), ['estado-viva']);
      assert.equal(await c.page.isVisible('#aviso-error'), false, 'por este camino no hay aviso: se cierra y reconecta (D1)');
      assert.deepEqual(c.errores, []);
    });
  });
}

/** Mide con una foto con mensaje nuevo y estado cambiado: cuántas animaciones CSS y cuántos puntos de recorrido quedan. @param {any} c */
async function aplicarCambioYMedir(c) {
  await hastaEnVivo(c);
  const antes = await filas(c.page);
  assert.equal((await c.entregarFoto(fotoNueva({ marca: 'Mensaje inventado e2e movimiento', mensaje: true, atencion: true }))).ok, true);
  await hasta(() => c.proxy.eventos('delta') === 1, 'el delta en el canal');
  await c.page.waitForFunction((n) => document.querySelectorAll('.fila-consola').length === n, antes + 1, { timeout: ESPERA_MS });
  return c.page.evaluate(() => ({ animaciones: document.getAnimations().length, puntos: document.querySelectorAll('.punto-msg').length }));
}

test('(v) con movimiento reducido, un delta con evento nuevo no deja animaciones; sin la preferencia sí (control)', async () => {
  await conEntorno({ reducido: true }, async (c) => {
    assert.deepEqual(await aplicarCambioYMedir(c), { animaciones: 0, puntos: 0 });
    assert.equal(await c.page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  });
  await conEntorno({ reducido: false }, async (c) => {
    const r = await aplicarCambioYMedir(c);
    assert.ok(r.animaciones > 0, `control: sin la preferencia hay animación CSS (${JSON.stringify(r)})`);
    assert.ok(r.puntos > 0, `control: sin la preferencia hay punto de recorrido (${JSON.stringify(r)})`);
  });
});

test('(vi) los `ping` no cambian el DOM de la barra: ninguna mutación en #estado-vivo ni en #barra-estado mientras llegan', async () => {
  await conEntorno({}, async (c) => {
    await hastaEnVivo(c);
    await c.page.evaluate(() => {
      const w = /** @type {any} */ (window);
      w.__mutaciones = 0;
      const obs = new MutationObserver((lista) => { w.__mutaciones += lista.length; });
      for (const id of ['estado-vivo', 'barra-estado']) obs.observe(/** @type {Node} */ (document.getElementById(id)), { subtree: true, childList: true, characterData: true, attributes: true });
    });
    await c.page.clock.resume();
    const desde = c.proxy.eventos('ping');
    await hasta(() => c.proxy.eventos('ping') >= desde + 20, '20 pings reales');
    await c.page.evaluate(() => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(() => ok(undefined))); }));
    assert.equal(await c.page.evaluate(() => /** @type {any} */ (window).__mutaciones), 0, 'los pings no tocan el DOM de la barra');
    assert.equal(await textoDe(c.page, '#barra-estado'), EN_VIVO);
    await c.page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('estado-vivo')).textContent = 'control'; });
    assert.ok(await c.page.evaluate(() => /** @type {any} */ (window).__mutaciones) >= 1, 'control: el observador sí ve un cambio real');
  });
});

test('(vii) con login: la cookie de prueba abre el canal (EN VIVO); sin cookie /eventos da 401 y la página va a /login', async () => {
  await conEntorno({ abierto: false, conCookie: true }, async (c) => {
    await hastaEnVivo(c);
    assert.equal(await c.page.evaluate(() => fetch('/eventos').then((r) => { r.body?.cancel(); return r.status; })), 200);
    assert.deepEqual(c.errores, []);
  });
  await conEntorno({ abierto: false }, async (c) => {
    await c.ir(CONSOLA);
    await c.page.waitForURL(/\/login$/, { timeout: ESPERA_MS });
    const sinCookie = await fetch(`${c.proxy.url}/eventos`);
    await sinCookie.body?.cancel();
    assert.equal(sinCookie.status, 401);
  });
});
