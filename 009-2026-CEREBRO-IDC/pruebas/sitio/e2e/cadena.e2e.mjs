// @ts-check
/**
 * e2e de la CADENA COMPLETA (ETAPA 2, PR2): residente real (proceso hijo, fuentes inventadas en un temporal) →
 * `foto.json` en la carpeta pública temporal → servidor real (CLI, `--login no`) → proxy de corte → Chromium con la página.
 * Reloj de la página: real (se instala el reloj de Playwright, pero corre sin pausa; solo el caso 4 lo adelanta).
 *   1. la página queda EN VIVO;
 *   2. un mensaje nuevo en una transcripción ficticia llega al DOM como una fila nueva (hora, tipo, de → para); se mide
 *      cada latencia (N repeticiones, mediana y máximo; el máximo debe ser menor que 5 s). El texto escrito por la sesión
 *      (la marca) NO llega ni a foto.json ni al DOM (privacidad);
 *   3. se mata el servidor por su PID: RECONECTANDO con la última foto visible; al reiniciarlo, vuelve a EN VIVO;
 *   4. con el canal caído (el proxy corta /eventos) y el residente vivo, `foto.json` se sigue actualizando y la página
 *      lo relee al pasar su intervalo de lectura (se adelanta el reloj de la página, no se espera el minuto).
 * Ya cubierto por `tiempo-real.e2e.mjs` y NO repetido aquí: +1 lectura por minuto con el canal cortado, el paso a
 * SIN DATOS, fotos inválidas por el canal, movimiento reducido, pings sin tocar el DOM y el acceso con login.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/cadena.e2e.mjs`.
 * Sin skip: si falta la herramienta, falla. Todo se apaga por manejador propio, también si falla.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { INTERVALO_MINIMO_MS, SEGUNDO_MS } from '../../../recolector/constantes.mjs';
import { ESPERA_INICIAL_MS } from '../../../sitio/app/sse.mjs';
import { INTERVALO_LECTURA_MS } from '../../../sitio/app/ciclo.mjs';
import { abrirNavegador } from './navegador.mjs';
import { crearProxy } from './proxy-corte.mjs';
import { conCadena, hasta, dormir } from './cadena-apoyo.mjs';

const REPETICIONES = 5;
const ANCHO_PX = 5 * 256;
const ALTO_PX = 800;
const TOPE_PUNTA_A_PUNTA_MS = 5 * SEGUNDO_MS;
const ESPERA_MS = 10 * SEGUNDO_MS;
/** Reconectar tarda una espera (5 s ±20 %) por intento: caben dos intentos y holgura. */
const ESPERA_RECONEXION_MS = 2 * Math.ceil(ESPERA_INICIAL_MS * 1.2) + 5 * SEGUNDO_MS;
/** Para medir el caso típico y no el de un cambio pegado a la corrida anterior, se deja pasar el mínimo entre corridas. */
const REPOSO_ENTRE_CAMBIOS_MS = INTERVALO_MINIMO_MS + SEGUNDO_MS / 2;
const PREFIJO_MARCA = 'Marca-e2e-cadena';
const EN_VIVO = 'EN VIVO';
const RECONECTANDO = 'RECONECTANDO';
const AUTORUN = Date.now().toString(36);

/** @param {number[]} xs @returns {number} */
const mediana = (xs) => { const o = [...xs].sort((a, b) => a - b); const m = o.length >> 1; return o.length % 2 === 1 ? o[m] : (o[m - 1] + o[m]) / 2; };
const PREFIJO_FILAS = 'filas-';
const marcaNueva = (/** @type {string} */ caso) => `${PREFIJO_MARCA}-${AUTORUN}-${caso}`;

/** Espera a que el texto de la barra empiece por `prefijo`. @param {any} page @param {string} prefijo */
const esperarBarra = (page, prefijo, topeMs = ESPERA_MS) => page.waitForFunction(
  (/** @type {string} */ p) => (document.querySelector('#barra-estado')?.textContent ?? '').startsWith(p), prefijo, { timeout: topeMs },
);
/** @param {any} page @returns {Promise<string>} */
const textoDe = (page, /** @type {string} */ selector) => page.evaluate((/** @type {string} */ s) => document.querySelector(s)?.textContent ?? '', selector);
/** @param {any} page */
const filas = (page) => page.evaluate(() => document.querySelectorAll('.fila-consola').length);

/** Privacidad: ninguna marca de texto de la fuente está en el DOM. @param {any} page */
const marcaEnDom = (page) => page.evaluate((/** @type {string} */ m) => document.documentElement.textContent?.includes(m) === true, PREFIJO_MARCA);
/** Cuántos eventos SESION_MSG trae foto.json (dato cerrado). @param {string} texto */
const mensajesEnFoto = (texto) => (texto === '' ? 0 : JSON.parse(texto).eventos.filter((/** @type {any} */ e) => e.tipo === 'SESION_MSG').length);
/** La primera fila de la consola, tal como se ve (hora, tipo y frase). @param {any} page */
const primeraFila = (page) => textoDe(page, '#filas > li:first-child');

/** Abre una página con reloj de Playwright que corre en tiempo real y un observador que avisa cuándo la consola alcanza cada cantidad de filas. */
async function abrirPaginaReal(/** @type {any} */ navegador, /** @type {string} */ url) {
  const contexto = await navegador.newContext({ viewport: { width: ANCHO_PX, height: ALTO_PX } });
  const page = await contexto.newPage();
  /** @type {string[]} */ const errores = [];
  /** @type {Map<string, number>} */ const vistas = new Map();
  page.on('pageerror', (/** @type {Error} */ e) => errores.push(e.message));
  await page.exposeFunction('__visto', (/** @type {string} */ m) => { if (!vistas.has(m)) vistas.set(m, performance.now()); });
  // El observador anota cuándo la consola llega a cada cantidad de filas: el texto de sesión ya no viaja, se mide con lo cerrado.
  await page.addInitScript((/** @type {string} */ prefijo) => {
    document.addEventListener('DOMContentLoaded', () => {
      const mirar = () => /** @type {any} */ (window).__visto(`${prefijo}${document.querySelectorAll('.fila-consola').length}`);
      new MutationObserver(mirar).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
  }, PREFIJO_FILAS);
  await page.clock.install({ time: Date.now() });
  await page.goto(`${url}/index.html`, { waitUntil: 'load' });
  return { page, contexto, errores, vistas };
}

test('cadena completa: residente real → foto.json → servidor real → Chromium (EN VIVO, latencia, caída y regreso, lectura con el canal caído)', async (t) => {
  const navegador = await abrirNavegador();
  try {
    await conCadena(async (c) => {
    const proxy = await crearProxy({ puertoDestino: c.puerto });
    const p = await abrirPaginaReal(navegador, proxy.url);
    try {
      await t.test('(1) la página queda EN VIVO, no RECONECTANDO, y el pie dice «en tiempo real»', async () => {
        await esperarBarra(p.page, EN_VIVO);
        await p.page.waitForFunction(() => document.querySelector('#pie-1')?.textContent?.includes('en tiempo real') === true, null, { timeout: ESPERA_MS });
        assert.equal((await textoDe(p.page, '#barra-estado')).startsWith(RECONECTANDO), false);
        assert.ok(proxy.eventos('foto') >= 1, 'el servidor real mandó la foto por el canal');
      });

      await t.test(`(2) un cambio en la fuente ficticia llega al DOM: ${REPETICIONES} repeticiones, máximo < ${TOPE_PUNTA_A_PUNTA_MS} ms`, async () => {
        /** @type {number[]} */ const latencias = [];
        for (let i = 0; i < REPETICIONES; i += 1) {
          await dormir(REPOSO_ENTRE_CAMBIOS_MS);
          const marca = marcaNueva(`lat${i}`);
          const antes = await filas(p.page);
          const buscada = `${PREFIJO_FILAS}${antes + 1}`;
          const inicio = performance.now();
          c.anadirMensaje(marca);
          await hasta(() => p.vistas.has(buscada), `la fila nueva (${antes + 1} filas) en el DOM`, ESPERA_MS);
          latencias.push(Math.round(/** @type {number} */ (p.vistas.get(buscada)) - inicio));
          assert.equal(await filas(p.page), antes + 1, 'una fila nueva');
          assert.match(await primeraFila(p.page), /→/, 'la fila nueva dice de → para');
          assert.equal(c.leerFoto().includes(marca), false, 'el texto de la sesión no llegó a foto.json');
          assert.equal(await marcaEnDom(p.page), false, 'ni al DOM');
        }
        const max = Math.max(...latencias);
        process.stdout.write(`# e2e cadena: latencia cambio en la fuente -> fila en el DOM (ms): ${JSON.stringify(latencias)} · mediana ${mediana(latencias)} · máximo ${max}\n`);
        assert.ok(max < TOPE_PUNTA_A_PUNTA_MS, `máximo ${max} ms, no baja de ${TOPE_PUNTA_A_PUNTA_MS} ms`);
        assert.ok(proxy.eventos('delta') >= REPETICIONES, 'cada cambio viajó como delta');
        assert.equal((await textoDe(p.page, '#barra-estado')).startsWith(EN_VIVO), true);
      });

      await t.test('(3) servidor muerto por su PID: RECONECTANDO con la última foto visible; reiniciado, vuelve a EN VIVO', async () => {
        const ultima = await primeraFila(p.page);
        const antes = await filas(p.page);
        const pid = c.servidor.pid;
        await c.matarServidor();
        assert.equal(c.servidor.exitCode === 0 || c.servidor.signalCode !== null, true, `el servidor ${pid} salió`);
        // El proxy de pruebas no cierra el flujo del navegador cuando muere el servidor (lo que sí hace el túnel real): se lo cierra.
        proxy.cortar();
        proxy.dejarPasar();
        await esperarBarra(p.page, RECONECTANDO);
        assert.equal(await filas(p.page), antes, 'la última foto sigue visible');
        assert.equal(await primeraFila(p.page), ultima, 'y es la última (la de la repetición final: misma hora, tipo y flecha)');
        assert.equal(await marcaEnDom(p.page), false, 'sin texto de sesión en el DOM');
        await c.arrancarServidor();
        await esperarBarra(p.page, EN_VIVO, ESPERA_RECONEXION_MS);
        assert.equal(await filas(p.page), antes, 'misma foto tras volver');
        assert.equal(await marcaEnDom(p.page), false, 'tampoco tras volver');
      });

      await t.test('(4) con el canal caído y el residente vivo, foto.json se actualiza y la página lo relee al pasar su intervalo', async () => {
        proxy.cortar();
        await esperarBarra(p.page, RECONECTANDO);
        await dormir(REPOSO_ENTRE_CAMBIOS_MS);
        const marca = marcaNueva('caido');
        const lecturas = proxy.cuenta('/foto.json');
        const filasAntes = await filas(p.page);
        const mensajesAntes = mensajesEnFoto(c.leerFoto());
        c.anadirMensaje(marca);
        await hasta(() => mensajesEnFoto(c.leerFoto()) > mensajesAntes, 'foto.json con el mensaje nuevo (el residente sigue vivo)', ESPERA_MS);
        assert.equal(c.leerFoto().includes(marca), false, 'el texto de la sesión no llegó a foto.json');
        assert.equal(c.residente.exitCode, null, 'el residente sigue vivo');
        assert.equal(await filas(p.page), filasAntes, 'con el canal caído la página aún no lo muestra');
        await p.page.clock.fastForward(INTERVALO_LECTURA_MS);
        await hasta(() => p.vistas.has(`${PREFIJO_FILAS}${filasAntes + 1}`), 'la lectura de /foto.json pinta la fila nueva', ESPERA_MS);
        assert.equal(await marcaEnDom(p.page), false, 'sin texto de sesión en el DOM');
        assert.ok(proxy.cuenta('/foto.json') > lecturas, 'la página leyó /foto.json');
        assert.equal((await textoDe(p.page, '#barra-estado')).startsWith(RECONECTANDO), true, 'sigue sin canal');
      });
      assert.deepEqual(p.errores, [], 'la página no lanzó errores');
    } finally {
      await p.contexto.close();
      await proxy.cerrar();
    }
    });
  } finally {
    await navegador.close();
  }
});
