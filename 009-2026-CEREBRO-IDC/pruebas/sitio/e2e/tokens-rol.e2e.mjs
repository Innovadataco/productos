// @ts-check
/**
 * e2e del panel «Por rol» de Control de operación (monitor-4) en Chromium real, a 375 × 812 y a 1024 × 768, con el monitor inventado.
 * Cubre: el panel al centro (o debajo del mapa en una columna), el selector de rangos, el interruptor «Sin lectura de caché», el desglose
 * (ratón y teclado), «Ahora» por rol con su pulso, los días sin datos completos (rayados y con su aviso), las alertas, «sin dato» y que
 * la página no se desborda. Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/tokens-rol.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirNavegador } from './navegador.mjs';
import { conTableros, jsonCon, asentar, medirPagina, ESPERA_MS } from './tableros-apoyo.mjs';

const TAMANOS = Object.freeze([[375, 812], [1024, 768]]);
const PASO_RELOJ_MS = 1500;
const COLUMNAS = Object.freeze({ hoy: 24, d7: 7, mes: 17, m1: 30, m2: 60 });
const ANCHO_HORIZONTAL = 1024;

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/**
 * @param {{ancho: number, alto: number, reducido?: boolean, monitor?: string}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conPanel({ ancho, alto, reducido = false, monitor }, fn) {
  await conTableros(navegador, { ancho, alto, reducido, ...(monitor === undefined ? {} : { monitor }) }, async (c) => {
    await c.ir('/index.html');
    await c.page.waitForFunction(() => document.querySelectorAll('#rr-grafica > *').length > 0 || !['', 'Por rol: cargando'].includes(document.querySelector('#rr-sindato')?.textContent ?? ''), null, { timeout: ESPERA_MS });
    if (!reducido) await c.page.clock.runFor(PASO_RELOJ_MS);
    await asentar();
    await fn(c);
  });
}

/** @param {any} page @param {string} id @returns {Promise<string>} */
const textoDe = (page, id) => page.evaluate((/** @type {string} */ i) => document.getElementById(i)?.textContent ?? '', id);
/** @param {any} page @param {string} sel @returns {Promise<{x: number, y: number, w: number, h: number}>} */
const caja = (page, sel) => page.evaluate((/** @type {string} */ s) => { const r = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);

for (const [ancho, alto] of TAMANOS) {
  const vista = `${ancho}×${alto}`;

  test(`${vista} · el panel está en el centro (o bajo el mapa), el mapa y la columna lateral quedan a su lado, y no hay desborde`, async () => {
    await conPanel({ ancho, alto }, async ({ page, errores }) => {
      const [mapa, panel, lateral] = await Promise.all([caja(page, '#mapa'), caja(page, '#tokens'), caja(page, '#lateral')]);
      if (ancho >= ANCHO_HORIZONTAL) {
        assert.ok(mapa.x + mapa.w <= panel.x + 0.5 && panel.x + panel.w <= lateral.x + 0.5, `${vista}: mapa, panel y lateral van de izquierda a derecha`);
      } else {
        assert.ok(mapa.y + mapa.h <= panel.y + 0.5 && panel.y + panel.h <= lateral.y + 0.5, `${vista}: mapa, panel y lateral van de arriba abajo`);
      }
      const m = await medirPagina(page);
      assert.ok(m.desbordeX <= 0, `${vista}: desborde horizontal de ${m.desbordeX} px`);
      assert.deepEqual(errores, []);
    });
  });

  test(`${vista} · «Flujo · mensajes» abre plegado, con su conteo visible, y abre y cierra con clic y con teclado`, async () => {
    await conPanel({ ancho, alto }, async ({ page }) => {
      assert.equal(await page.getAttribute('#flujo-boton', 'aria-expanded'), 'false');
      assert.equal(await page.isVisible('#flujo-conteo'), true);
      assert.ok(Number(await textoDe(page, 'flujo-conteo')) > 0, 'el conteo es el de los mensajes');
      assert.equal(await page.isVisible('#filas > li >> nth=0'), false, 'plegado: las filas no se ven');
      await page.click('#flujo-boton');
      assert.equal(await page.getAttribute('#flujo-boton', 'aria-expanded'), 'true');
      await page.locator('#filas > li >> nth=0').waitFor({ state: 'visible', timeout: ESPERA_MS });
      await page.focus('#flujo-boton');
      await page.keyboard.press('Enter');
      assert.equal(await page.getAttribute('#flujo-boton', 'aria-expanded'), 'false', 'cierra con Enter');
      const m = await medirPagina(page);
      assert.ok(m.desbordeX <= 0);
    });
  });

  test(`${vista} · selector de rangos: cada rango da sus columnas, el elegido queda marcado y las flechas lo recorren`, async () => {
    await conPanel({ ancho, alto }, async ({ page }) => {
      for (const [id, n] of Object.entries(COLUMNAS)) {
        await page.click(`#rr-r-${id}`);
        assert.equal(await page.locator('#rr-grafica > *').count(), n, id);
        assert.equal(await page.getAttribute(`#rr-r-${id}`, 'aria-checked'), 'true', id);
        assert.equal(await page.locator('#rr-rango [aria-checked="true"]').count(), 1);
      }
      await page.click('#rr-r-hoy');
      await page.focus('#rr-r-hoy');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.getAttribute('#rr-r-d7', 'aria-checked'), 'true');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'rr-r-d7');
      assert.equal(await textoDe(page, 'rr-rng-rot'), '7 días');
      const m = await medirPagina(page);
      assert.ok(m.desbordeX <= 0, `${vista}: sin desborde con 60 columnas`);
    });
  });

  test(`${vista} · interruptor «Sin lectura de caché»: baja las cifras, tacha la caché leída y vuelve con «Todo»`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      const todo = await textoDe(page, 'rr-hoy');
      await page.click('#rr-m-sin');
      assert.equal(await page.getAttribute('#rr-m-sin', 'aria-checked'), 'true');
      assert.notEqual(await textoDe(page, 'rr-hoy'), todo);
      assert.equal(await page.locator('#rr-tipos-ley > li.rr-fuera').count(), 1);
      assert.equal(await textoDe(page, 'rr-hoy-u'), 'sin lectura de caché');
      await page.click('#rr-m-todo');
      assert.equal(await textoDe(page, 'rr-hoy'), todo);
      assert.equal(await page.locator('#rr-tipos-ley > li.rr-fuera').count(), 0);
      const pct = await page.evaluate(() => [...document.querySelectorAll('#rr-tipos-ley > li > span:last-child')].map((e) => e.textContent));
      assert.equal(pct.length, 4);
    });
  });

  test(`${vista} · desglose: el cursor sobre una columna da total, roles, tipos con % y la alerta; el teclado recorre las columnas`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      await page.hover('#rr-grafica > :nth-child(7)');
      const t = await textoDe(page, 'rr-desglose');
      assert.match(t, /17-12 · /);
      assert.match(t, /Líder de Fábrica: /);
      assert.match(t, /Lectura de caché: .* · .* %/);
      assert.match(t, /Consumo anormal · Líder de Fábrica/);
      await page.mouse.move(0, 0);
      assert.match(await textoDe(page, 'rr-desglose'), /Pase el cursor/);
      await page.focus('#rr-grafica');
      await page.keyboard.press('Home');
      assert.match(await textoDe(page, 'rr-desglose'), /11-12 · sin datos completos/);
      await page.keyboard.press('ArrowRight');
      assert.match(await textoDe(page, 'rr-desglose'), /12-12 · /);
      assert.equal(await page.locator('#rr-grafica > .rr-activa').count(), 1);
      await page.click('#rr-grafica > :nth-child(6)');
      assert.match(await textoDe(page, 'rr-desglose'), /16-12 · /, 'el toque también señala una columna');
    });
  });

  test(`${vista} · «Ahora» por rol: la cifra, los roles que consumen y su pulso animado (con su % de ancho útil)`, async () => {
    await conPanel({ ancho, alto }, async ({ page }) => {
      assert.equal(await textoDe(page, 'tk-ahora'), '284.000');
      const filas = await page.evaluate(() => [...document.querySelectorAll('#rr-ahora > li')].map((li) => li.textContent));
      assert.equal(filas.length, 2);
      assert.match(filas[0] ?? '', /Líder de Fábrica.*171\.301/);
      const animacion = await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('#rr-ahora .rr-pulso')), '::after').animationName);
      assert.equal(animacion, 'rr-pulso');
    });
  });

  test(`${vista} · días sin datos completos: columna rayada (nunca 0), aviso con la fecha y la cifra cuenta desde ese día`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      assert.equal(await textoDe(page, 'rr-aviso'), 'Sin datos completos antes del 12-12: la cifra cuenta desde ese día.');
      assert.equal(await page.isVisible('#rr-aviso'), true);
      assert.equal(await page.locator('#rr-grafica > .rr-sin').count(), 1);
      const rayado = await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('#rr-grafica > .rr-sin')), '::before').backgroundImage);
      assert.match(rayado, /repeating-linear-gradient/);
      assert.equal(await textoDe(page, 'rr-rng-u'), 'del 12-12 al 17-12');
      await page.click('#rr-r-hoy');
      assert.equal(await page.isVisible('#rr-aviso'), false, 'en «Hoy» no hay aviso');
      assert.equal(await page.locator('#rr-grafica > .rr-sin').count(), 0);
    });
  });

  test(`${vista} · un día cerrado con roles vacíos (hueco de la historia) sale rayado «sin datos completos», nunca 0; hoy vacío no se raya`, async () => {
    const huecos = jsonCon((o) => {
      const dias = o.tokens.por_rol.dias;
      dias.find((/** @type {any} */ d) => d.fecha === '2026-12-15').roles = {};
      dias.find((/** @type {any} */ d) => d.fecha === '2026-12-17').roles = {};
    });
    await conPanel({ ancho, alto, reducido: true, monitor: huecos }, async ({ page }) => {
      assert.equal(await page.locator('#rr-grafica > .rr-sin').count(), 2, '11-12 (antes de completo_desde) y 15-12 (hueco)');
      const rayada = await page.locator('#rr-grafica > :nth-child(5)').getAttribute('class');
      assert.match(rayada ?? '', /rr-sin/);
      await page.hover('#rr-grafica > :nth-child(5)');
      assert.match(await textoDe(page, 'rr-desglose'), /15-12 · sin datos completos/);
      assert.equal(await page.locator('#rr-grafica > :nth-child(7)').getAttribute('class').then((c) => /rr-sin/.test(c ?? '')), false, 'hoy sin consumo todavía no se raya');
    });
  });

  test(`${vista} · alertas: franja roja, punto sobre el día, fila del rol en rojo y la leyenda; sin alertas la leyenda lo dice igual`, async () => {
    await conPanel({ ancho, alto }, async ({ page }) => {
      assert.equal(await page.isVisible('#rr-alerta'), true);
      assert.match(await textoDe(page, 'rr-alerta'), /Consumo anormal: Líder de Fábrica/);
      assert.equal(await page.locator('#rr-grafica > .rr-alarma').count(), 1);
      const punto = await page.evaluate(() => { const c = getComputedStyle(/** @type {Element} */ (document.querySelector('#rr-grafica > .rr-alarma')), '::after'); return [c.backgroundColor, c.animationName]; });
      assert.deepEqual(punto, ['rgb(255, 107, 107)', 'rr-parpadeo']);
      assert.equal(await page.locator('#rr-roles > li.rr-alarma').count(), 1);
      assert.match(await textoDe(page, 'rr-ley-alerta'), /Fábrica Cerebro: sin base suficiente para alertar/);
      assert.match(await page.evaluate(() => document.getElementById('rr-roles')?.textContent ?? ''), /sin base suficiente para alertar/);
    });
    const sin = jsonCon((o) => { o.tokens.por_rol.alertas = []; });
    await conPanel({ ancho, alto, reducido: true, monitor: sin }, async ({ page }) => {
      assert.equal(await page.isVisible('#rr-alerta'), false);
      assert.match(await textoDe(page, 'rr-ley-alerta'), /Sin alertas de consumo anormal/);
      assert.equal(await page.locator('#rr-grafica > .rr-alarma').count(), 0);
    });
  });

  test(`${vista} · alerta nueva: la cabecera de «Flujo · mensajes» la marca con el flujo plegado y la marca se apaga al abrirlo`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      assert.equal(await page.isVisible('#flujo-alerta'), true);
      assert.match(await textoDe(page, 'flujo-alerta'), /alerta/);
      assert.equal(await page.getAttribute('#flujo-boton', 'aria-expanded'), 'false', 'el flujo sigue plegado');
      await page.click('#flujo-boton');
      assert.equal(await page.isVisible('#flujo-alerta'), false);
    });
    const sin = jsonCon((o) => { o.eventos = o.eventos.filter((/** @type {any} */ e) => e.tipo !== 'CONSUMO_ANORMAL'); });
    await conPanel({ ancho, alto, reducido: true, monitor: sin }, async ({ page }) => {
      assert.equal(await page.isVisible('#flujo-alerta'), false, 'sin evento no hay marca');
    });
  });

  test(`${vista} · Flujo abierto: la alerta sale como fila roja encima de la lista de la foto; sin alerta no hay fila`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      assert.equal(await page.isVisible('#flujo-alertas'), false, 'plegado no se ve');
      await page.click('#flujo-boton');
      await page.waitForFunction(() => document.querySelectorAll('#filas > li').length > 0);
      assert.equal(await page.locator('#flujo-alertas > li').count(), 1);
      assert.match(await textoDe(page, 'flujo-alertas'), /⚠ Consumo anormal · Líder de Fábrica · 23:00 · 5,2× su promedio/);
      const m = await page.evaluate(() => {
        const fila = /** @type {Element} */ (document.querySelector('#flujo-alertas > li'));
        const r = fila.getBoundingClientRect();
        const primera = /** @type {Element} */ (document.querySelector('#filas > li')).getBoundingClientRect();
        const lista = /** @type {Element} */ (document.getElementById('flujo-alertas')).getBoundingClientRect();
        const c = getComputedStyle(fila);
        return { arriba: r.bottom <= primera.top + 1, dentro: lista.right <= document.documentElement.clientWidth + 1, borde: c.borderLeftColor, ancho: c.borderLeftWidth, estilo: fila.getAttribute('style') };
      });
      assert.equal(m.arriba, true, 'la fila roja va encima de la primera fila de la foto');
      assert.equal(m.dentro, true);
      assert.equal(m.borde, 'rgb(255, 107, 107)');
      assert.equal(m.ancho, '3px');
      assert.equal(m.estilo, null, 'sin estilos en línea');
    });
    const sin = jsonCon((o) => { o.tokens.por_rol.alertas = []; });
    await conPanel({ ancho, alto, reducido: true, monitor: sin }, async ({ page }) => {
      await page.click('#flujo-boton');
      await page.waitForFunction(() => document.querySelectorAll('#filas > li').length > 0);
      assert.equal(await page.locator('#flujo-alertas > li').count(), 0);
      assert.equal(await page.isVisible('#flujo-alertas'), false);
    });
  });

  test(`${vista} · sin por_rol el panel por rol dice «sin dato», «Ahora» sigue y la página no se rompe`, async () => {
    const sin = jsonCon((o) => { delete o.tokens.por_rol; });
    await conPanel({ ancho, alto, reducido: true, monitor: sin }, async ({ page, errores }) => {
      assert.equal(await textoDe(page, 'rr-sindato'), 'Por rol: sin dato');
      assert.equal(await page.isVisible('#rr-grafica'), false);
      assert.equal(await textoDe(page, 'tk-ahora'), '284.000');
      assert.deepEqual(errores, []);
    });
  });

  test(`${vista} · un monitor donde «Ahora» por rol no cuadra con el global: la lista por rol dice «sin dato», «Ahora» global sigue y no hay excepción`, async () => {
    const descuadrado = jsonCon((o) => { o.tokens.ahora_por_minuto = 612345; });
    await conPanel({ ancho, alto, reducido: true, monitor: descuadrado }, async ({ page, errores }) => {
      assert.equal(await textoDe(page, 'rr-sindato'), 'Por rol: sin dato');
      assert.equal(await page.isVisible('#rr-grafica'), false);
      assert.equal(await page.locator('#rr-ahora > li').count(), 0);
      assert.equal(await textoDe(page, 'tk-ahora'), '612.345');
      assert.deepEqual(errores, []);
    });
  });

  test(`${vista} · con movimiento reducido el panel no tiene ninguna animación ni transición activa`, async () => {
    await conPanel({ ancho, alto, reducido: true }, async ({ page }) => {
      await page.click('#flujo-boton');
      await page.click('#rr-r-m2');
      await asentar();
      const activas = await page.evaluate(() => document.getAnimations().map((a) => /** @type {any} */ (a).animationName ?? /** @type {any} */ (a).transitionProperty));
      assert.deepEqual(activas, []);
      const estilo = await page.evaluate(() => { const e = /** @type {Element} */ (document.querySelector('#rr-grafica .rr-seg')); const c = getComputedStyle(e); return [c.animationName, c.transitionDuration]; });
      assert.deepEqual(estilo, ['none', '0s']);
    });
  });
}
