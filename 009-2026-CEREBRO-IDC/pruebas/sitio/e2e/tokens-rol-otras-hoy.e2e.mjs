// @ts-check
/**
 * e2e de la línea «Otras hoy» del panel «Por rol» de Control de operación (monitor-4, contrato v0.7, `tokens.por_rol.otras_hoy`) en Chromium
 * real, a 375 × 812 y a 1280 × 800, con el monitor inventado. Cubre: (a) con datos coherentes la línea sale con su texto exacto y cifras con punto
 * de miles, dentro de la pantalla y sin cortarse; (b) con `por_rol` en «sin dato» (un `otras_hoy` que no cuadra con «otras» de hoy) la línea no
 * sale y el panel dice «Por rol: sin dato»; (c) con las cuatro cifras en 0 la línea no sale y el panel por rol sigue.
 * Los datos coherentes pasan por la compuerta `validarMonitor` antes de servirse: la prueba no inventa un monitor que el recolector no podría entregar.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/tokens-rol-otras-hoy.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirNavegador } from './navegador.mjs';
import { conTableros, jsonCon, asentar, medirPagina, ESPERA_MS } from './tableros-apoyo.mjs';
import { validarMonitor } from '../../../sitio/esquema/validar-monitor.mjs';

const TAMANOS = Object.freeze([[375, 812], [1280, 800]]);
const HORA_DE_OTRAS = 7;
const DIA_DE_HOY_EN_EL_MES = 16;
/** Los 4 tipos de «otras» de hoy, en el orden del contrato: salida, entrada, caché escrita, caché leída (suman 11.842). */
const TIPOS_OTRAS = Object.freeze([1111, 4223, 2307, 4201]);
const TOKENS_TAREAS = 7319;
const TOKENS_SIN_ROL = 4523;
const LINEA = 'Otras hoy: 2 tareas programadas (7.319 tokens) · 3 conversaciones sin rol reconocible (4.523 tokens)';
const PX_TOLERANCIA = 0.5;

const suma = (/** @type {number[]} */ l) => l.reduce((a, b) => a + b, 0);

/**
 * El monitor de ejemplo con «otras» de hoy coherente en TODAS las secciones: el rol `otras` en la hora, en el día de hoy y en el total de hoy
 * (por hora y por clase), en el día y el total del mes, más `otras_hoy` partido en tareas programadas y sin rol.
 * @param {any} o
 * @param {{tareas?: {conversaciones: number, tokens: number}, sinRol?: {conversaciones: number, tokens: number}}} [d]
 */
function conOtrasCoherente(o, { tareas = { conversaciones: 2, tokens: TOKENS_TAREAS }, sinRol = { conversaciones: 3, tokens: TOKENS_SIN_ROL } } = {}) {
  const extra = suma([...TIPOS_OTRAS]);
  const t = o.tokens;
  t.hoy.total += extra;
  t.hoy.por_hora[HORA_DE_OTRAS] += extra;
  ['salida', 'entrada', 'cache_escrita', 'cache_leida'].forEach((clase, i) => { t.hoy.clases[clase] += TIPOS_OTRAS[i]; });
  t.mes.por_dia[DIA_DE_HOY_EN_EL_MES] += extra;
  t.mes.total += extra;
  t.por_rol.hoy_por_hora[HORA_DE_OTRAS].otras = [...TIPOS_OTRAS];
  t.por_rol.dias[t.por_rol.dias.length - 1].roles.otras = [...TIPOS_OTRAS];
  t.por_rol.otras_hoy = { tareas_programadas: tareas, sin_rol: sinRol };
}

/** @param {(o: any) => void} [mutar] @returns {string} el monitor coherente (con un cambio más, si se pide), ya pasado por la compuerta */
function monitorCoherente(mutar) {
  const json = jsonCon((o) => { conOtrasCoherente(o); mutar?.(o); });
  return json;
}

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {{ancho: number, alto: number, monitor?: string}} o @param {(c: any) => Promise<void>} fn */
async function conPanel({ ancho, alto, monitor }, fn) {
  await conTableros(navegador, { ancho, alto, reducido: true, ...(monitor === undefined ? {} : { monitor }) }, async (c) => {
    await c.ir('/index.html');
    await c.page.waitForFunction(() => document.querySelectorAll('#rr-grafica > *').length > 0 || !['', 'Por rol: cargando'].includes(document.querySelector('#rr-sindato')?.textContent ?? ''), null, { timeout: ESPERA_MS });
    await asentar();
    await fn(c);
  });
}

/** @param {any} page @param {string} id @returns {Promise<string>} */
const textoDe = (page, id) => page.evaluate((/** @type {string} */ i) => document.getElementById(i)?.textContent ?? '', id);

test('los datos coherentes pasan la compuerta del monitor y cuadran: otras de hoy = tareas + sin rol; el caso incoherente no pasa', () => {
  const bueno = monitorCoherente();
  const r = validarMonitor(bueno);
  assert.deepEqual({ ok: r.ok, codigo: /** @type {any} */ (r).codigo }, { ok: true, codigo: undefined });
  const o = JSON.parse(bueno);
  const hoy = o.tokens.por_rol.dias[59].roles.otras;
  assert.equal(suma(hoy), TOKENS_TAREAS + TOKENS_SIN_ROL);
  assert.equal(o.tokens.por_rol.otras_hoy.tareas_programadas.tokens + o.tokens.por_rol.otras_hoy.sin_rol.tokens, suma(hoy));
  const malo = validarMonitor(descuadrado());
  assert.equal(malo.ok, false, 'un otras_hoy que no cuadra con «otras» del día no pasa la compuerta');
  assert.equal(validarMonitor(jsonCon((x) => { x.tokens.por_rol.otras_hoy = { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } }; })).ok, true, 'las cuatro cifras en 0 también pasan');
});

/** @returns {string} coherente en todo salvo `otras_hoy`: las tareas dicen 1 token de más */
function descuadrado() {
  return monitorCoherente((o) => { o.tokens.por_rol.otras_hoy.tareas_programadas.tokens += 1; });
}

for (const [ancho, alto] of TAMANOS) {
  const vista = `${ancho}×${alto}`;

  test(`${vista} · (a) con datos coherentes sale «Otras hoy» con su texto exacto, cifras con punto de miles, dentro de la pantalla y sin cortarse`, async () => {
    await conPanel({ ancho, alto, monitor: monitorCoherente() }, async ({ page, errores }) => {
      assert.equal(await page.isVisible('#rr-otras'), true);
      assert.equal(await textoDe(page, 'rr-otras'), LINEA);
      assert.equal(await page.isVisible('#rr-sindato'), false, 'el panel por rol sigue pintado');
      const m = await page.evaluate(() => {
        const e = /** @type {HTMLElement} */ (document.getElementById('rr-otras'));
        const r = e.getBoundingClientRect();
        const fuente = /** @type {HTMLElement} */ (document.getElementById('tk-fuente')).getBoundingClientRect();
        const ley = /** @type {HTMLElement} */ (document.getElementById('rr-ley-alerta')).getBoundingClientRect();
        const lineas = Math.round(r.height / parseFloat(getComputedStyle(e).lineHeight || '0')) || 0;
        return { izq: r.left, der: r.right, ancho: document.documentElement.clientWidth, sobra: e.scrollWidth - e.clientWidth, alto: r.height, lineas, bajoLey: r.top >= ley.bottom - 0.5, sobreFuente: r.bottom <= fuente.top + 0.5 };
      });
      assert.ok(m.izq >= 0 && m.der <= m.ancho + PX_TOLERANCIA, `${vista}: la línea queda dentro de la pantalla (${m.izq}–${m.der} de ${m.ancho})`);
      assert.ok(m.sobra <= 0, `${vista}: el texto no se corta (sobra ${m.sobra} px)`);
      assert.ok(m.alto > 0 && m.bajoLey && m.sobreFuente, `${vista}: va bajo la leyenda de alertas y antes de la fuente`);
      const pagina = await medirPagina(page);
      assert.ok(pagina.desbordeX <= 0, `${vista}: desborde horizontal de ${pagina.desbordeX} px`);
      assert.deepEqual(errores, []);
    });
  });

  test(`${vista} · (b) con por_rol en «sin dato» (otras_hoy que no cuadra con «otras» de hoy) la línea no sale y el panel dice «Por rol: sin dato»`, async () => {
    await conPanel({ ancho, alto, monitor: descuadrado() }, async ({ page, errores }) => {
      assert.equal(await textoDe(page, 'rr-sindato'), 'Por rol: sin dato');
      assert.equal(await page.isVisible('#rr-sindato'), true);
      assert.equal(await page.isVisible('#rr-otras'), false);
      assert.equal(await textoDe(page, 'rr-otras'), '');
      assert.equal(await page.isVisible('#rr-grafica'), false);
      assert.equal(await textoDe(page, 'tk-ahora'), '284.000', '«Ahora» global sigue');
      assert.deepEqual(errores, []);
    });
  });

  test(`${vista} · (c) con las cuatro cifras en 0 la línea no sale y el panel por rol sigue pintado`, async () => {
    await conPanel({ ancho, alto }, async ({ page, errores }) => {
      const o = JSON.parse(jsonCon(() => {}));
      assert.deepEqual(o.tokens.por_rol.otras_hoy, { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } });
      assert.equal(await page.isVisible('#rr-otras'), false);
      assert.equal(await textoDe(page, 'rr-otras'), '');
      assert.equal(await page.isVisible('#rr-sindato'), false);
      assert.ok(await page.locator('#rr-grafica > *').count() > 0, 'el panel por rol sigue pintado');
      assert.deepEqual(errores, []);
    });
  });
}
