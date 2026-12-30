// @ts-check
/**
 * e2e de monitor-6 en el Mapa vivo (Chromium real contra el servidor de prueba, solo 127.0.0.1, datos inventados):
 *  - aviso «esquema distinto» y recuperacion sola (monitor-6 valido -> monitor-5 -> monitor-6) y apertura con un monitor-5 en disco;
 *  - «Dueño», «Siguiente» y la fase en lugar de «SIN DATO» caben en 375 y en 1024 de ancho, con los textos mas largos de las formas admitidas:
 *    sin scroll horizontal, lineas visibles y dentro de su contenedor, en la fila del recorrido y en el panel lateral; la pastilla del tablero no cambia.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test --test-concurrency=1 pruebas/sitio/e2e/monitor6.e2e.mjs`.
 * El reloj de la pagina esta congelado: el sondeo de 5 s se dispara a mano con `page.clock.runFor`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarServidor } from '../servidor.mjs';
import { INTERVALO_MS } from '../../../sitio/app/monitor-ciclo.mjs';
import { abrirNavegador, abrirPagina, crearProveedor, hastaDom } from './navegador.mjs';

const FIXTURE = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const TAMANOS = Object.freeze([[375, 812], [1024, 768]]);
const TOLERANCIA_PX = 1;
const PISO_LETRA_PX = 8.5;
const ESPERA_LECTURA_MS = 20;
const INTENTOS_LECTURA = 50;
const PAUSA_REPINTADO_MS = 100;
const MARCA_VIEJA = 'Marca del esquema viejo';
const MARCA_NUEVA = 'Marca del monitor nuevo';
const FASE_LARGA = 'Arranque · fase F en construcción';
const SIGUIENTE_LARGO = 'PR 9999 de la fase F';
const DUENO_LARGO = 'Fábrica Cerebro';
const SIN_ETAPA = Object.freeze({ valor: null, origen: 'sin_dato', hace_min: null });

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {(o: any) => void} [mutar] @returns {string} */
function monitorCon(mutar) { const o = JSON.parse(FIXTURE); mutar?.(o); return JSON.stringify(o); }

/**
 * Abre servidor y pagina, corre la prueba y cierra todo. No espera a que la pagina salga de «cargando» (con un monitor-5 nunca sale).
 * @param {{cuerpo: string, ancho?: number, alto?: number}} o @param {(c: any) => Promise<void>} fn
 */
async function conPagina({ cuerpo, ...vista }, fn) {
  const ctl = crearProveedor(cuerpo);
  const servidor = await iniciarServidor({ monitor: ctl.proveedor, foto: crearProveedor(FOTO).proveedor });
  const p = await abrirPagina(navegador, servidor, vista);
  try {
    await p.page.goto(`${servidor.url}/monitor.html`, { waitUntil: 'load' });
    await fn({ ...p, ctl });
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/** Dispara el sondeo (5 s) y espera a que llegue otra lectura. @param {any} c */
async function sondear({ page, ctl }) {
  const antes = ctl.lecturas;
  await page.clock.runFor(INTERVALO_MS);
  await hastaDom(page, () => true);
  for (let i = 0; i < INTENTOS_LECTURA && ctl.lecturas === antes; i += 1) await new Promise((r) => setTimeout(r, ESPERA_LECTURA_MS));
  await new Promise((r) => setTimeout(r, PAUSA_REPINTADO_MS));
}

/** @param {any} page @returns {Promise<{visible: boolean, texto: string, clases: string[]}>} el aviso, como lo ve quien mira */
const estadoDelAviso = (page) => page.evaluate(() => {
  const e = /** @type {HTMLElement} */ (document.querySelector('#mv-aviso'));
  const r = e.getBoundingClientRect();
  return { visible: getComputedStyle(e).display !== 'none' && r.width > 0 && r.height > 0, texto: e.textContent ?? '', clases: [...e.classList] };
});
/** @param {any} page @returns {Promise<boolean>} «Cargando el monitor…» se ve */
const cargandoSeVe = (page) => page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-cargando'))).display !== 'none');
/** @param {any} page @returns {Promise<string>} lo que se ve de los datos (recorrido, tablero y selector) */
const datos = (page) => page.evaluate(() => ['#mv-filas', '#mv-bandas', '#mv-filtro'].map((s) => document.querySelector(s)?.textContent ?? '').join('\n'));

test('valido -> monitor-5 -> valido: el aviso «esquema distinto» se ve, no se pinta nada del monitor-5 y la pagina se recupera sola, sin recargar', async () => {
  await conPagina({ cuerpo: monitorCon((o) => { o.proyectos[4].titulo = 'Primer titulo valido'; }) }, async (c) => {
    const { page, ctl } = c;
    await hastaDom(page, () => !document.body.classList.contains('mv-cargando'));
    assert.equal((await estadoDelAviso(page)).visible, false);
    const cargas = await page.evaluate(() => performance.getEntriesByType('navigation').length);
    ctl.cuerpo = monitorCon((o) => { o.esquema = 'monitor-5'; o.proyectos[4].titulo = MARCA_VIEJA; });
    await sondear(c);
    const a = await estadoDelAviso(page);
    assert.equal(a.visible, true, 'el aviso se ve');
    assert.match(a.texto, /esquema distinto/i);
    assert.ok(a.clases.includes('mv-error'));
    assert.equal((await datos(page)).includes(MARCA_VIEJA), false, 'nada del monitor-5');
    ctl.cuerpo = monitorCon((o) => { o.proyectos[4].titulo = MARCA_NUEVA; });
    await sondear(c);
    assert.equal((await estadoDelAviso(page)).visible, false, 'el aviso desaparece');
    assert.equal((await datos(page)).includes(MARCA_NUEVA), true, 'se pintan los datos nuevos');
    assert.equal((await datos(page)).includes(MARCA_VIEJA), false);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('navigation').length), cargas, 'sin recargar');
    assert.deepEqual(await page.evaluate(() => (/** @type {any} */ (window).__violaciones)), [], 'sin violaciones de la CSP');
  });
});

test('la pagina abre con un monitor-5 en disco: aviso visible, sin «Cargando» ni datos, y se recupera sola cuando llega el monitor-6', async () => {
  await conPagina({ cuerpo: monitorCon((o) => { o.esquema = 'monitor-5'; o.proyectos[4].titulo = MARCA_VIEJA; }) }, async (c) => {
    const { page, ctl } = c;
    await hastaDom(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-aviso'))).display !== 'none');
    assert.match((await estadoDelAviso(page)).texto, /esquema distinto/i);
    assert.equal(await cargandoSeVe(page), false);
    assert.equal(await page.locator('#mv-filas > li').count(), 0);
    assert.equal((await datos(page)).includes(MARCA_VIEJA), false);
    ctl.cuerpo = monitorCon((o) => { o.proyectos[4].titulo = MARCA_NUEVA; });
    await sondear(c);
    await hastaDom(page, () => !document.body.classList.contains('mv-cargando'));
    assert.equal((await estadoDelAviso(page)).visible, false);
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    assert.equal((await datos(page)).includes(MARCA_NUEVA), true);
  });
});

/** Monitor con los textos mas largos de las formas admitidas: fase y siguiente maximos en todas las filas de desarrollo, tres de ellas sin etapa. */
function monitorLargo() {
  return monitorCon((o) => {
    for (const p of o.proyectos.filter((/** @type {any} */ x) => /^\d{3}$/.test(x.id))) {
      Object.assign(p, { dueno: DUENO_LARGO, fase: FASE_LARGA, siguiente: SIGUIENTE_LARGO });
      if (['002', '006', '009'].includes(p.id)) p.etapa = { ...SIN_ETAPA };
    }
  });
}

/** Mide, en la pagina, las lineas nuevas de cada fila del recorrido. */
const medirFilas = (/** @type {any} */ page) => page.evaluate(() => {
  const caja = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, d: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const lista = /** @type {Element} */ (document.querySelector('#mv-filas'));
  return [...lista.children].map((li) => {
    const pares = [...li.querySelectorAll('.mv-ahora > div')].map((par) => {
      const dd = /** @type {HTMLElement} */ (par.querySelector('dd'));
      const dt = /** @type {HTMLElement} */ (par.querySelector('dt'));
      const e = getComputedStyle(dd);
      return {
        clave: dt.textContent ?? '', texto: dd.textContent ?? '', caja: caja(par), valor: caja(dd), letraPx: parseFloat(e.fontSize),
        visible: e.display !== 'none' && e.visibility !== 'hidden' && dd.getBoundingClientRect().width > 0, desborda: dd.scrollWidth > dd.clientWidth + 1,
      };
    });
    const sd = /** @type {HTMLElement} */ (li.querySelector('.mv-sd'));
    return { id: li.querySelector('button')?.getAttribute('data-id') ?? '', fila: caja(li), lista: caja(lista), pares, sdVisible: getComputedStyle(sd).display !== 'none', pil: li.querySelectorAll('.mv-pil').length };
  });
});

for (const [ancho, alto] of TAMANOS) {
  test(`monitor-6: Dueño, Siguiente y la fase caben en el recorrido (${ancho}×${alto}): sin scroll horizontal, visibles y dentro de la fila`, async () => {
    await conPagina({ cuerpo: monitorLargo(), ancho, alto }, async ({ page }) => {
      await hastaDom(page, () => !document.body.classList.contains('mv-cargando'));
      const desbordes = await page.evaluate(() => ({
        documento: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        cuerpo: document.body.scrollWidth - document.body.clientWidth,
        recorrido: (() => { const r = /** @type {HTMLElement} */ (document.querySelector('.mv-recorrido')); return r.scrollWidth - r.clientWidth; })(),
        tablero: (() => { const r = /** @type {HTMLElement} */ (document.querySelector('.mv-tablero')); return r.scrollWidth - r.clientWidth; })(),
      }));
      assert.deepEqual(Object.values(desbordes).map((n) => n <= 0), [true, true, true, true], `scroll horizontal: ${JSON.stringify(desbordes)}`);
      const filas = await medirFilas(page);
      assert.equal(filas.length, 5);
      const conLineas = filas.filter((f) => f.pares.some((p) => p.clave === 'Dueño'));
      assert.equal(conLineas.length, 5, 'las cinco filas de desarrollo traen dueño');
      for (const f of conLineas) {
        const claves = f.pares.map((p) => p.clave);
        assert.deepEqual(claves, ['Etapa', 'Ahora', 'Dueño', 'Siguiente'], f.id);
        for (const p of f.pares) {
          assert.equal(p.visible, true, `${f.id} ${p.clave} visible`);
          assert.equal(p.desborda, false, `${f.id} ${p.clave} desborda su caja`);
          assert.ok(p.letraPx >= PISO_LETRA_PX, `${f.id} ${p.clave}: letra de ${p.letraPx}px`);
          const dentro = p.caja.x >= f.fila.x - TOLERANCIA_PX && p.caja.d <= f.fila.d + TOLERANCIA_PX && p.caja.y >= f.fila.y - TOLERANCIA_PX && p.caja.b <= f.fila.b + TOLERANCIA_PX;
          assert.ok(dentro, `${f.id} ${p.clave}: la linea sale de su fila (${JSON.stringify(p.caja)} vs ${JSON.stringify(f.fila)})`);
        }
        assert.ok(f.fila.x >= f.lista.x - TOLERANCIA_PX && f.fila.d <= f.lista.d + TOLERANCIA_PX, `${f.id}: la fila sale de la lista`);
        const texto = Object.fromEntries(f.pares.map((p) => [p.clave, p.texto]));
        assert.equal(texto.Dueño, DUENO_LARGO);
        assert.equal(texto.Siguiente, SIGUIENTE_LARGO);
      }
      for (const id of ['002', '006', '009']) {
        const f = /** @type {any} */ (filas.find((x) => x.id === id));
        assert.equal(f.pares[0].texto, FASE_LARGA, `${id}: la fase en lugar de SIN DATO`);
        assert.equal(f.sdVisible, false, `${id}: sin la etiqueta SIN DATO`);
        assert.equal(f.pil, 0, `${id}: sin ficha en el riel`);
      }
      assert.equal(filas.find((x) => x.id === '008')?.pil, 1, 'con etapa con dato, ficha y etapa como siempre');
      assert.match(/** @type {any} */ (filas.find((x) => x.id === '008')).pares[0].texto, /^[A-ZÁÉÍÓÚ]+/);
      assert.equal(/** @type {any} */ (filas.find((x) => x.id === '008')).pares[0].texto.includes(FASE_LARGA), false);
    });
  });

  test(`monitor-6: el panel lateral con los textos largos cabe (${ancho}×${alto}): Dueño, Siguiente y la fase visibles y dentro del panel, y la pastilla del tablero no cambia`, async () => {
    await conPagina({ cuerpo: monitorLargo(), ancho, alto }, async ({ page }) => {
      await hastaDom(page, () => !document.body.classList.contains('mv-cargando'));
      const pastillas = await page.evaluate(() => [...document.querySelectorAll('#mv-bandas .mv-pastilla')].map((b) => {
        const caja = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return { x: r.left, d: r.right, y: r.top, b: r.bottom }; };
        const k = caja(b);
        return { texto: b.textContent ?? '', alto: k.b - k.y, hijos: [...b.children].every((h) => { const q = caja(h); return q.x >= k.x - 1 && q.d <= k.d + 1 && q.y >= k.y - 1 && q.b <= k.b + 1; }) };
      }));
      assert.equal(pastillas.length, 10);
      for (const p of pastillas) {
        assert.equal(p.hijos, true, 'la pastilla contiene sus lineas');
        assert.doesNotMatch(p.texto, /Dueño|Siguiente|Fábrica|PR 9999/);
      }
      assert.equal(new Set(pastillas.map((p) => Math.round(p.alto))).size, 1, 'todas las pastillas conservan su alto fijo');
      await page.locator('#mv-filas button[data-id="009"]').click();
      await hastaDom(page, () => document.querySelector('#mv-lateral')?.classList.contains('mv-abierto') === true);
      const medidas = await page.evaluate(() => {
        const panel = /** @type {HTMLElement} */ (document.querySelector('#mv-lateral'));
        const pr = panel.getBoundingClientRect();
        const filas = [...document.querySelectorAll('#mv-detalle > div')].map((f) => {
          const r = f.getBoundingClientRect();
          const dd = /** @type {HTMLElement} */ (f.querySelector('dd'));
          return { clave: f.querySelector('dt')?.textContent ?? '', texto: dd.textContent ?? '', x: r.left, d: r.right, w: r.width, h: r.height, desborda: dd.scrollWidth > dd.clientWidth + 1, letraPx: parseFloat(getComputedStyle(dd).fontSize) };
        });
        return { panel: { x: pr.left, d: pr.right }, desbordaPanel: panel.scrollWidth - panel.clientWidth, documento: document.documentElement.scrollWidth - document.documentElement.clientWidth, filas };
      });
      const porClave = Object.fromEntries(medidas.filas.map((f) => [f.clave, f]));
      assert.equal(porClave.Etapa.texto, FASE_LARGA);
      assert.equal(porClave.Dueño.texto, DUENO_LARGO);
      assert.equal(porClave.Siguiente.texto, SIGUIENTE_LARGO);
      for (const k of ['Etapa', 'Dueño', 'Siguiente']) {
        const f = porClave[k];
        assert.ok(f.w > 0 && f.h > 0, `${k} visible`);
        assert.equal(f.desborda, false, `${k} desborda`);
        assert.ok(f.letraPx >= PISO_LETRA_PX, `${k}: letra de ${f.letraPx}px`);
        assert.ok(f.x >= medidas.panel.x - TOLERANCIA_PX && f.d <= medidas.panel.d + TOLERANCIA_PX, `${k}: la linea sale del panel`);
      }
      assert.ok(medidas.desbordaPanel <= 0, 'el panel no se desplaza de lado');
      assert.ok(medidas.documento <= 0, 'la pagina no se desplaza de lado con el panel abierto');
    });
  });
}
