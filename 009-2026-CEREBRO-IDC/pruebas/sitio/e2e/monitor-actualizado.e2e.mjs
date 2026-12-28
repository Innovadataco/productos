// @ts-check
/**
 * e2e del tablero por área del Mapa vivo: la píldora «actualizado dd-mm» no se parte ni tapa el título de su tarjeta.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/monitor-actualizado.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarServidor } from '../servidor.mjs';
import { abrirNavegador, abrirPagina, crearProveedor, hastaDom } from './navegador.mjs';

const FIXTURE = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const TAMANOS = Object.freeze([[1024, 768], [375, 812]]);
/** Fecha de dígitos anchos, la del defecto visto por la Fábrica. */
const FECHA_ANCHA = '2026-12-28';
const TITULOS = Object.freeze({ '009': 'Cerebro IDC', c1: 'CGR · 1', c5: 'CGR · 9' });
const TOLERANCIA_PX = 0.5;
const FACTOR_LINEA = 1.6;
/** «actualizado» puede pasar a otra línea en una tarjeta estrecha; la fecha, nunca partida. */
const LINEAS_PILDORA = 2;

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @returns {string} proyectos con títulos de la lista real y fecha ancha */
function monitorAncho() {
  const o = JSON.parse(FIXTURE);
  for (const p of o.proyectos) {
    if (p.id in TITULOS) p.titulo = /** @type {Record<string, string>} */ (TITULOS)[p.id];
    p.fecha = FECHA_ANCHA;
  }
  return JSON.stringify(o);
}

for (const [ancho, alto] of TAMANOS) {
  test(`monitor-5: «actualizado dd-mm» no se parte ni tapa el título de su tarjeta (${ancho}×${alto})`, async () => {
    const ctl = crearProveedor(monitorAncho());
    const servidor = await iniciarServidor({ monitor: ctl.proveedor, foto: crearProveedor(FOTO).proveedor });
    const p = await abrirPagina(navegador, servidor, { ancho, alto });
    try {
      await p.page.goto(`${servidor.url}/monitor.html`, { waitUntil: 'load' });
      await hastaDom(p.page, () => !document.body.classList.contains('mv-cargando'));
      const medidas = await p.page.evaluate(() => [...document.querySelectorAll('#mv-bandas .mv-pastilla')].map((b) => {
        const pf = /** @type {HTMLElement} */ (b.querySelector('.mv-pf'));
        const fecha = /** @type {HTMLElement} */ (b.querySelector('.mv-pfd') ?? pf);
        const pt = /** @type {HTMLElement} */ (b.querySelector('.mv-pt'));
        const caja = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, d: r.right, b: r.bottom, h: r.height }; };
        const li = /** @type {Element} */ (b.closest('li'));
        return {
          id: b.getAttribute('data-id'), texto: pf.textContent ?? '',
          tarjeta: caja(li), boton: caja(b), titulo: caja(pt), pildora: caja(pf), fecha: caja(fecha),
          lineaPx: parseFloat(getComputedStyle(pf).lineHeight) || parseFloat(getComputedStyle(pf).fontSize) * 1.2,
          desborda: pf.scrollWidth > pf.clientWidth + 1,
        };
      }));
      const fechadas = medidas.filter((m) => /^actualizado \d\d-\d\d$/.test(m.texto));
      assert.ok(fechadas.length >= Object.keys(TITULOS).length, `tarjetas con fecha: ${fechadas.length}`);
      for (const m of fechadas) {
        const { titulo: t, pildora: f, boton: c } = m;
        const cruzan = t.x < f.d && f.x < t.d && t.y < f.b - TOLERANCIA_PX && f.y < t.b - TOLERANCIA_PX;
        assert.equal(cruzan, false, `${m.id}: título y píldora se montan`);
        assert.ok(m.fecha.h <= m.lineaPx * FACTOR_LINEA, `${m.id}: la fecha ocupa ${m.fecha.h}px, más de una línea (${m.lineaPx}px)`);
        assert.ok(f.h <= m.lineaPx * FACTOR_LINEA * LINEAS_PILDORA, `${m.id}: la píldora ocupa ${f.h}px (${m.lineaPx}px por línea)`);
        assert.equal(m.desborda, false, `${m.id}: la píldora desborda su caja`);
        for (const [nombre, k] of [['título', t], ['píldora', f]]) {
          const dentro = k.x >= c.x - TOLERANCIA_PX && k.d <= c.d + TOLERANCIA_PX && k.y >= c.y - TOLERANCIA_PX && k.b <= c.b + TOLERANCIA_PX;
          assert.ok(dentro, `${m.id}: la tarjeta no contiene el ${nombre}`);
        }
      }
    } finally {
      await p.contexto.close();
      await servidor.cerrar();
    }
  });
}
