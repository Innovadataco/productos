// @ts-check
/**
 * e2e: el mapa del flujo de Control de operación NO cambió con el panel por rol. Sigue pintando sus 19 cajas, sus cajas activas laten
 * (animación `pulso` del CSS de producción), sus rutas se dibujan, y con movimiento reducido todo queda quieto. A 375 × 812 y 1024 × 768.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/tokens-rol-mapa.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirNavegador } from './navegador.mjs';
import { conTableros, asentar, ESPERA_MS } from './tableros-apoyo.mjs';

const TAMANOS = Object.freeze([[375, 812], [1024, 768]]);
const PASO_RELOJ_MS = 1500;
const CAJAS_DEL_MAPA = 19;
/** El ancho del mapa: lo fija `.mapa` (columna de 520 px menos 24 de márgenes en vertical; 360 en horizontal), no el panel de tokens. */
const ANCHO_MAPA_HORIZONTAL = 360;

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

for (const [ancho, alto] of TAMANOS) {
  const vista = `${ancho}×${alto}`;

  test(`${vista} · el mapa sigue animándose: cajas activas con su latido (pulso), rutas dibujadas y el estado «En vivo»`, async () => {
    await conTableros(navegador, { ancho, alto, reducido: false }, async ({ page, ir }) => {
      await ir('/index.html');
      await page.waitForFunction(() => document.querySelectorAll('#grafo .caja').length > 0, null, { timeout: ESPERA_MS });
      await page.clock.runFor(PASO_RELOJ_MS);
      await asentar();
      const m = await page.evaluate(() => ({
        cajas: document.querySelectorAll('#grafo .caja').length,
        activas: document.querySelectorAll('#grafo .caja.activa').length,
        rutas: document.querySelectorAll('#grafo .linea').length,
        latidos: document.getAnimations().filter((a) => /** @type {any} */ (a).animationName === 'pulso' && /** @type {any} */ (a.effect)?.target?.closest('#grafo')).length,
        brillo: [...document.querySelectorAll('#grafo .caja.activa .brillo')].map((e) => getComputedStyle(e).animationName),
        barra: document.getElementById('barra-estado')?.textContent ?? '',
        estado: document.body.className,
      }));
      assert.equal(m.cajas, CAJAS_DEL_MAPA);
      assert.ok(m.activas > 0, 'hay cajas activas');
      assert.ok(m.rutas > 0, 'hay rutas dibujadas');
      assert.ok(m.latidos >= m.activas, `cada caja activa late (animaciones «pulso»: ${m.latidos})`);
      assert.deepEqual([...new Set(m.brillo)], ['pulso']);
      assert.match(m.barra, /^EN VIVO/);
      assert.match(m.estado, /estado-viva/);
    });
  });

  test(`${vista} · el mapa mantiene su medida de producción y no queda debajo ni dentro del panel de tokens`, async () => {
    await conTableros(navegador, { ancho, alto, reducido: true }, async ({ page, ir }) => {
      await ir('/index.html');
      await page.waitForFunction(() => document.querySelectorAll('#grafo .caja').length > 0, null, { timeout: ESPERA_MS });
      await asentar();
      const m = await page.evaluate(() => {
        const mapa = /** @type {Element} */ (document.getElementById('mapa')).getBoundingClientRect();
        const panel = /** @type {Element} */ (document.getElementById('tokens')).getBoundingClientRect();
        const svg = /** @type {Element} */ (document.getElementById('grafo')).getBoundingClientRect();
        return { mapa: [mapa.left, mapa.top, mapa.width], panel: [panel.left, panel.top], svg: [svg.width, svg.height], viewBox: document.getElementById('grafo')?.getAttribute('viewBox') };
      });
      assert.equal(m.viewBox, '0 0 360 682', 'el lienzo del mapa no cambió');
      const proporcion = m.svg[1] / m.svg[0];
      assert.ok(Math.abs(proporcion - 682 / 360) < 0.01, `el mapa conserva su proporción (${proporcion.toFixed(3)})`);
      if (ancho >= 1024) {
        assert.ok(Math.abs(m.mapa[2] - ANCHO_MAPA_HORIZONTAL) <= 1, `el mapa mide ${m.mapa[2]} px de ancho en horizontal`);
        assert.ok(m.panel[0] >= m.mapa[0] + m.mapa[2], 'el panel va a la derecha del mapa');
      } else {
        assert.ok(m.panel[1] >= m.mapa[1] + m.svg[1] - 1, 'el panel va debajo del mapa');
      }
    });
  });

  test(`${vista} · con movimiento reducido el mapa no late ni anima`, async () => {
    await conTableros(navegador, { ancho, alto, reducido: true }, async ({ page, ir }) => {
      await ir('/index.html');
      await page.waitForFunction(() => document.querySelectorAll('#grafo .caja').length > 0, null, { timeout: ESPERA_MS });
      await asentar();
      const dentro = await page.evaluate(() => document.getAnimations().filter((a) => /** @type {any} */ (a.effect)?.target?.closest?.('#grafo')).length);
      assert.equal(dentro, 0);
    });
  });
}
