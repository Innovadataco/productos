// @ts-check
/**
 * e2e del orden del recorrido del Mapa vivo (orden 30-12-C, punto 5; Chromium real contra el servidor de prueba, solo 127.0.0.1, datos inventados):
 *  - Con seis proyectos como los de hoy (008, 009 y 010 en curso con fase y etapa; 002, 006 y 007 en pausa) la lista sale 008, 009, 010, 002, 006, 007 y, en 1024×768
 *    (el recorrido se desplaza por dentro), las tres filas EN CURSO se ven COMPLETAS, con su linea «Fase», sin desplazar la lista; tambien con los textos mas largos.
 *  - Si un proyecto cambia de estado con la pagina abierta, SU fila se mueve (el mismo nodo, sin duplicarse) y la pagina conserva el foco, el filtro y el panel abierto.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test --test-concurrency=1 pruebas/sitio/e2e/monitor6-orden.e2e.mjs`.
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
const TOLERANCIA_PX = 1;
const ESPERA_LECTURA_MS = 20;
const INTENTOS_LECTURA = 50;
const PAUSA_REPINTADO_MS = 100;
const HOY = Object.freeze(['008', '009', '010', '002', '006', '007']);
const ESTADOS_HOY = Object.freeze({ '002': 'EN_PAUSA', '006': 'EN_PAUSA', '007': 'EN_PAUSA', '008': 'EN_CURSO', '009': 'EN_CURSO', '010': 'EN_CURSO' });
const PRIMER_EXTRA = 11;
const FILAS_EXTRA = 12;
const FASE_LARGA = 'Arranque · fase F en construcción';
const ETAPA_LARGA = Object.freeze({ valor: 'DESPLIEGUE', origen: 'inferido', hace_min: 987_654 });

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/**
 * Los seis proyectos de hoy (se agrega [010] a los del fixture). `largo`: fase, siguiente, dueño y etapa de los tres en curso con los textos mas largos.
 * `extras`: filas de recorrido inventadas de mas, en pausa, para que la lista se desplace por dentro.
 * @param {{estados?: Record<string, string>, largo?: boolean, extras?: number}} [o] @returns {string}
 */
function monitorHoy({ estados = {}, largo = false, extras = 0 } = {}) {
  const o = JSON.parse(FIXTURE);
  const base = o.proyectos.find((/** @type {any} */ x) => x.id === '009');
  o.proyectos.push({ ...base, id: '010', codigo: '[010]', titulo: 'Vigía inventado', dueno: 'Fábrica Vigía', fase: 'Arranque · fase A en construcción', siguiente: 'PR 1 de la fase A', etapa: { valor: 'INTEGRA', origen: 'dato', hace_min: 443 } });
  for (let i = 0; i < extras; i += 1) o.proyectos.push({ ...base, id: `x${i}`, codigo: `[${String(PRIMER_EXTRA + i).padStart(3, '0')}]`, titulo: `Relleno ${i}`, estado: 'EN_PAUSA' });
  const porEstado = { ...ESTADOS_HOY, ...estados };
  for (const p of o.proyectos) {
    if (porEstado[p.id] !== undefined) p.estado = porEstado[p.id];
    if (largo && /^\d{3}$/.test(p.id)) Object.assign(p, { dueno: 'Fábrica Cerebro', fase: FASE_LARGA, siguiente: 'PR 9999 de la fase F', ...(ESTADOS_HOY[p.id] === 'EN_CURSO' ? { etapa: { ...ETAPA_LARGA } } : {}) });
  }
  return JSON.stringify(o);
}

/** @param {{cuerpo: string, ancho?: number, alto?: number}} o @param {(c: any) => Promise<void>} fn */
async function conPagina({ cuerpo, ...vista }, fn) {
  const ctl = crearProveedor(cuerpo);
  const servidor = await iniciarServidor({ monitor: ctl.proveedor, foto: crearProveedor(FOTO).proveedor });
  const p = await abrirPagina(navegador, servidor, vista);
  try {
    await p.page.goto(`${servidor.url}/monitor.html`, { waitUntil: 'load' });
    await hastaDom(p.page, () => !document.body.classList.contains('mv-cargando'));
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

/** @param {any} page @returns {Promise<string[]>} los ids de las filas del recorrido, de arriba abajo */
const orden = (page) => page.evaluate(() => [...document.querySelectorAll('#mv-filas > li')].map((li) => li.querySelector('button')?.getAttribute('data-id') ?? ''));

for (const largo of [false, true]) {
  test(`1024×768 con los seis proyectos de hoy${largo ? ' y los textos mas largos' : ''}: la lista sale 008, 009, 010, 002, 006, 007 y las tres filas EN CURSO se ven completas, con su linea «Fase», sin desplazar la lista`, async () => {
    await conPagina({ cuerpo: monitorHoy({ largo }), ancho: 1024, alto: 768 }, async ({ page }) => {
      assert.deepEqual(await orden(page), HOY);
      const m = await page.evaluate(() => {
        const rec = /** @type {HTMLElement} */ (document.querySelector('.mv-recorrido'));
        const rr = rec.getBoundingClientRect();
        const filas = [...document.querySelectorAll('#mv-filas > li')].map((li) => {
          const r = li.getBoundingClientRect();
          const lineas = [...li.querySelectorAll('.mv-ahora > div')].map((par) => par.querySelector('dt')?.textContent ?? '');
          return { id: li.querySelector('button')?.getAttribute('data-id') ?? '', top: r.top, bottom: r.bottom, alto: r.height, lineas };
        });
        return {
          recorrido: { top: rr.top, bottom: rr.bottom, scrollTop: rec.scrollTop, scrollable: getComputedStyle(rec).overflowY === 'auto' && rec.scrollHeight > rec.clientHeight },
          documento: document.documentElement.scrollWidth - document.documentElement.clientWidth, filas,
        };
      });
      assert.equal(m.recorrido.scrollTop, 0, 'la lista no se desplazo');
      assert.ok(m.documento <= 0, 'sin scroll horizontal');
      for (const id of ['008', '009', '010']) {
        const f = /** @type {any} */ (m.filas.find((x) => x.id === id));
        assert.deepEqual(f.lineas, ['Etapa', 'Ahora', 'Fase', 'Dueño', 'Siguiente'], `${id}: con su linea Fase`);
        assert.ok(f.top >= m.recorrido.top - TOLERANCIA_PX && f.bottom <= m.recorrido.bottom + TOLERANCIA_PX,
          `${id} se ve COMPLETA sin desplazar: fila ${Math.round(f.top)}–${Math.round(f.bottom)} (alto ${Math.round(f.alto)}) dentro de la lista ${Math.round(m.recorrido.top)}–${Math.round(m.recorrido.bottom)}; faltan ${Math.round(f.bottom - m.recorrido.bottom)} px`);
      }
      assert.equal(m.recorrido.scrollable, true, 'el recorrido sigue desplazandose por dentro: las filas en pausa quedan debajo');
    });
  });
}

test('375×812: la lista sale en el mismo orden, sin scroll horizontal', async () => {
  await conPagina({ cuerpo: monitorHoy({ largo: true }), ancho: 375, alto: 812 }, async ({ page }) => {
    assert.deepEqual(await orden(page), HOY);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0);
  });
});

test('un proyecto que cambia de estado con la pagina abierta MUEVE su fila (el mismo nodo, sin duplicar) y el foco sigue en su ficha', async () => {
  await conPagina({ cuerpo: monitorHoy(), ancho: 1024, alto: 768 }, async (c) => {
    const { page, ctl } = c;
    await page.evaluate(() => { for (const li of document.querySelectorAll('#mv-filas > li')) /** @type {any} */ (li).__nodoOriginal = li.querySelector('button')?.getAttribute('data-id'); });
    const nodosPorOrden = () => page.evaluate(() => [...document.querySelectorAll('#mv-filas > li')].map((li) => /** @type {any} */ (li).__nodoOriginal));
    const enfocada = () => page.evaluate(() => document.activeElement?.getAttribute('data-id'));
    await page.locator('#mv-filas button[data-id="006"]').focus();
    assert.equal(await enfocada(), '006');
    ctl.cuerpo = monitorHoy({ estados: { '006': 'EN_CURSO' } });
    await sondear(c);
    assert.deepEqual(await orden(page), ['006', '008', '009', '010', '002', '007'], '006 sube a las filas en curso (por codigo: primero)');
    assert.deepEqual(await nodosPorOrden(), ['006', '008', '009', '010', '002', '007'], 'son los mismos nodos de antes: ninguno recreado ni duplicado');
    assert.equal(await enfocada(), '006', 'el foco no se perdio al mover la fila');
    ctl.cuerpo = monitorHoy({ estados: { '006': 'CERRADO', '008': 'ESPERA' } });
    await sondear(c);
    assert.deepEqual(await orden(page), ['009', '010', '008', '002', '007', '006']);
    assert.deepEqual(await nodosPorOrden(), ['009', '010', '008', '002', '007', '006']);
    assert.equal(await enfocada(), '006', 'el foco sigue en la ficha movida (ahora la ultima)');
    assert.equal(await page.locator('#mv-filas > li').count(), 6, 'sin duplicados');
  });
});

test('con el panel abierto y el filtro puesto, un cambio de estado del proyecto no cierra el panel ni quita el filtro; al cerrar, la lista sale en su orden nuevo', async () => {
  await conPagina({ cuerpo: monitorHoy(), ancho: 1024, alto: 768 }, async (c) => {
    const { page, ctl } = c;
    await page.locator('#mv-filas button[data-id="006"]').click();
    await hastaDom(page, () => document.querySelector('#mv-lateral')?.classList.contains('mv-abierto') === true);
    assert.deepEqual(await orden(page), ['006'], 'el filtro deja solo 006');
    ctl.cuerpo = monitorHoy({ estados: { '006': 'EN_CURSO' } });
    await sondear(c);
    assert.equal(await page.evaluate(() => document.querySelector('#mv-lateral')?.classList.contains('mv-abierto')), true, 'el panel sigue abierto');
    assert.deepEqual(await orden(page), ['006'], 'el filtro sigue: una sola fila');
    assert.equal(await page.locator('#mv-filtro').inputValue(), '006');
    assert.match(await page.locator('#mv-detalle').textContent() ?? '', /EN CURSO/, 'el panel muestra el estado nuevo');
    assert.match(await page.locator('#mv-rec-t').textContent() ?? '', /FILTRO 006/);
    await page.locator('#mv-lateral button', { hasText: 'Cerrar' }).click();
    await hastaDom(page, () => document.querySelector('#mv-lateral')?.classList.contains('mv-abierto') === false);
    assert.deepEqual(await orden(page), ['006', '008', '009', '010', '002', '007']);
    assert.equal(await page.locator('#mv-filas > li').count(), 6);
  });
});

test('mover la fila con foco a un lugar fuera de vista NO hace saltar el scroll de la lista (el foco vuelve sin desplazar)', async () => {
  await conPagina({ cuerpo: monitorHoy({ extras: FILAS_EXTRA }), ancho: 1024, alto: 768 }, async (c) => {
    const { page, ctl } = c;
    const lista = () => page.evaluate(() => {
      const rec = /** @type {HTMLElement} */ (document.querySelector('.mv-recorrido'));
      const fila = /** @type {HTMLElement} */ (document.querySelector('#mv-filas button[data-id="008"]')?.closest('li'));
      return { scrollTop: rec.scrollTop, scrollable: rec.scrollHeight > rec.clientHeight, recBottom: rec.getBoundingClientRect().bottom, filaTop: fila.getBoundingClientRect().top, activo: document.activeElement?.getAttribute('data-id') ?? null };
    });
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#mv-filas button[data-id="008"]')).focus({ preventScroll: true }));
    const antes = await lista();
    assert.equal(antes.scrollable, true, 'la lista se desplaza por dentro');
    assert.equal(antes.scrollTop, 0);
    assert.equal(antes.activo, '008');
    ctl.cuerpo = monitorHoy({ extras: FILAS_EXTRA, estados: { '008': 'CERRADO' } }); // 008 baja al final de la lista, fuera de vista
    await sondear(c);
    const despues = await lista();
    assert.equal((await orden(page)).at(-1), '008', '008 quedo al final');
    assert.ok(despues.filaTop >= despues.recBottom, `la fila quedo fuera de vista (arriba de la fila ${Math.round(despues.filaTop)}, borde de la lista ${Math.round(despues.recBottom)})`);
    assert.equal(despues.activo, '008', 'el foco sigue en la ficha');
    assert.equal(despues.scrollTop, antes.scrollTop, 'la lista no salto de scroll');
  });
});
