// @ts-check
/**
 * e2e del Mapa vivo: Chromium real contra el servidor de prueba, que sirve el fixture inventado en `/monitor.json`.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/monitor.e2e.mjs`.
 * El reloj de la página está congelado: el sondeo de 5 s se dispara a mano con `page.clock.runFor`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarServidor } from '../servidor.mjs';
import { INTERVALO_MS, PLAZO_LECTURA_MS } from '../../../sitio/app/monitor-ciclo.mjs';
import { abrirNavegador, abrirPagina, crearProveedor, hastaDom } from './navegador.mjs';
import { PETICIONES_DEL_MAPA } from './tableros-apoyo.mjs';

const FIXTURE = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const CAPTURAS = process.env.CAPTURAS_MAPA ?? '';
const PISO_LETRA_PX = 8.5;
const TAMANOS_HORIZONTALES = Object.freeze([[1366, 768], [1440, 900]]);
const TAMANOS_VERTICALES = Object.freeze([[390, 844], [768, 1024]]);
const GRIS = 'rgb(122, 136, 157)';

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {(o: any) => void} [mutar] @returns {string} */
function monitorCon(mutar) { const o = JSON.parse(FIXTURE); mutar?.(o); return JSON.stringify(o); }

/**
 * Abre servidor y página del Mapa vivo, corre la prueba y cierra todo.
 * @param {{cuerpo?: string, estado?: number, ancho?: number, alto?: number, reducido?: boolean}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conMapa({ cuerpo = monitorCon(), estado = 200, ...vista }, fn) {
  const ctl = crearProveedor(cuerpo);
  ctl.estado = estado;
  const servidor = await iniciarServidor({ monitor: ctl.proveedor, foto: crearProveedor(FOTO).proveedor });
  const p = await abrirPagina(navegador, servidor, vista);
  try {
    await p.page.addInitScript(() => {
      /** @type {any} */ (window).__transiciones = [];
      document.addEventListener('transitionrun', (e) => /** @type {any} */ (window).__transiciones.push(`${/** @type {any} */ (e.target).className}|${/** @type {any} */ (e).propertyName}`));
    });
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
  for (let i = 0; i < 50 && ctl.lecturas === antes; i += 1) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 100));
}

/** @param {any} page @param {string} id @returns {Promise<string[]>} */
const clasesDe = (page, id) => page.evaluate((/** @type {string} */ i) => [...(document.querySelector(`#mv-filas button[data-id="${i}"]`)?.closest('li')?.querySelector('.mv-pil')?.classList ?? [])], id);

test('carga el fixture: 5 filas de proyecto, 3 contadores con su texto, CEO IDC y 3 bandas con 10 pastillas', async () => {
  await conMapa({}, async ({ page }) => {
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    const contadores = await page.evaluate(() => [...document.querySelectorAll('.mv-contador')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('[id^="mv-c-"]')?.textContent}`));
    assert.deepEqual(contadores, ['TRABAJANDO=2', 'EN REVISIÓN=1', 'DECIDE DIRECCIÓN=1']);
    assert.equal(await page.textContent('#mv-c-trabajando-roles'), 'Líder de Fábrica · Desarrollo Cerebro', 'monitor-5: los nombres de los roles que trabajan');
    assert.equal(await page.locator('#mv-bandas section').count(), 3);
    assert.equal(await page.locator('#mv-bandas .mv-pastilla').count(), 10);
    assert.equal(await page.textContent('#mv-ceo-estado'), 'ESPERANDO');
    assert.equal(await page.textContent('#mv-ceo-hace'), 'hace 4 d');
    assert.equal(await page.locator('#mv-pulso .mv-barra').count(), 48);
    assert.deepEqual(await page.evaluate(() => (/** @type {any} */ (window).__violaciones)), [], 'sin violaciones de la CSP');
  });
});

test('solo pide lo suyo: el documento, sus hojas y módulos, monitor.json y la foto de la barra; nada ajeno', async () => {
  await conMapa({}, async ({ page, peticiones, servidor }) => {
    await page.waitForLoadState('load');
    const rutas = [...new Set(peticiones.map((/** @type {string} */ u) => u.replace(servidor.url, '')))].sort();
    assert.deepEqual(rutas, PETICIONES_DEL_MAPA);
    assert.equal(rutas.some((/** @type {string} */ r) => r.includes('eventos')), false, 'sin SSE');
    assert.equal(peticiones.filter((/** @type {string} */ u) => u.endsWith('/foto.json')).length, 1, 'la barra lee la foto una vez al cargar');
  });
});

test('inferido se dibuja punteado y con dato sólido; SIN DATO queda gris y sin píldora; lo en pausa va tenue y sin ficha', async () => {
  await conMapa({ cuerpo: monitorCon((o) => { o.proyectos[3].etapa.origen = 'dato'; o.proyectos[4].etapa.origen = 'sin_dato'; o.proyectos[4].fase = null; /* monitor-6: con fase se pinta la fase, ver monitor6.e2e.mjs */ }) }, async ({ page }) => {
    const borde = (/** @type {string} */ id) => page.evaluate((/** @type {string} */ i) => { const p = document.querySelector(`#mv-filas button[data-id="${i}"]`)?.closest('li')?.querySelector('.mv-pil'); return p ? getComputedStyle(p).borderTopStyle : null; }, id);
    assert.equal(await borde('008'), 'solid');
    assert.equal(await borde('009'), null, 'sin dato no se dibuja una píldora');
    const sd = await page.evaluate(() => { const e = document.querySelector('#mv-filas button[data-id="009"]')?.closest('li')?.querySelector('.mv-sd'); return e ? { texto: e.textContent, color: getComputedStyle(e).color, visible: getComputedStyle(e).display !== 'none' } : null; });
    assert.deepEqual(sd, { texto: 'SIN DATO', color: 'rgb(139, 153, 173)', visible: true });
    assert.equal(await page.locator('#mv-filas li.mv-tenue').count(), 3);
    assert.equal(await page.locator('#mv-filas li.mv-tenue .mv-pil').count(), 0);
  });
  await conMapa({}, async ({ page }) => {
    assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-filas .mv-pil'))).borderTopStyle), 'dashed');
  });
});

test('SIN DATO del CEO IDC va gris y no inventa cifras', async () => {
  await conMapa({ cuerpo: monitorCon((o) => { o.ceo_idc = { estado: 'SIN_DATO', origen: 'sin_dato', ultimo_item_bandeja_hace_min: null, abiertos: null }; }) }, async ({ page }) => {
    assert.equal(await page.textContent('#mv-ceo-estado'), 'SIN DATO');
    assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-ceo-estado'))).color), GRIS);
    assert.equal(await page.textContent('#mv-ceo-hace'), '—');
  });
});

test('un cambio de etapa entre dos versiones del fixture mueve la píldora, con transición de CSS', async () => {
  await conMapa({}, async (c) => {
    const { page, ctl } = c;
    const izquierda = () => page.evaluate(() => /** @type {Element} */ (document.querySelector('#mv-filas button[data-id="009"]')?.closest('li')?.querySelector('.mv-pil')).getBoundingClientRect().left);
    const antes = await izquierda();
    assert.ok((await clasesDe(page, '009')).includes('mv-col-2'));
    ctl.cuerpo = monitorCon((o) => { o.proyectos[4].etapa.valor = 'INTEGRA'; });
    await sondear(c);
    await hastaDom(page, () => document.querySelector('#mv-filas button[data-id="009"]')?.closest('li')?.querySelector('.mv-pil')?.classList.contains('mv-col-3') === true);
    assert.ok((await clasesDe(page, '009')).includes('mv-col-3'));
    const trans = await page.evaluate(() => (/** @type {any} */ (window).__transiciones));
    assert.ok(trans.some((/** @type {string} */ t) => t.includes('mv-pil') && t.endsWith('|left')), `sin transición de left: ${trans.join(',')}`);
    await hastaDom(page, () => document.getAnimations().filter((a) => /** @type {any} */ (a).transitionProperty === 'left').length === 0, 4000);
    assert.ok(await izquierda() > antes, 'la píldora quedó más a la derecha');
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    assert.match(await page.textContent('#mv-vivo') ?? '', /\[009\] Integra/);
  });
});

test('con prefers-reduced-motion: sin movimiento PERO los datos siguen; el cambio llega sin transición ni animación', async () => {
  await conMapa({ reducido: true }, async (c) => {
    const { page, ctl } = c;
    assert.equal(await page.textContent('#mv-pausa'), 'Pausar');
    assert.equal(await page.getAttribute('#mv-pausa', 'aria-pressed'), null);
    assert.equal(await page.evaluate(() => document.body.classList.contains('mv-pausada')), false);
    assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('.mv-pil'))).transitionDuration), '0s');
    ctl.cuerpo = monitorCon((o) => { o.proyectos[4].etapa.valor = 'INTEGRA'; });
    await sondear(c);
    await hastaDom(page, () => document.querySelector('#mv-filas button[data-id="009"]')?.closest('li')?.querySelector('.mv-pil')?.classList.contains('mv-col-3') === true);
    assert.deepEqual(await page.evaluate(() => (/** @type {any} */ (window).__transiciones)), [], 'sin ninguna transición');
    assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.querySelector('.mv-pil'))).animationName), 'none');
  });
});

test('pausar detiene el sondeo y reanudar lo retoma; es solo del navegador (no hay petición de pausa)', async () => {
  await conMapa({}, async (c) => {
    const { page, ctl, peticiones } = c;
    const antes = ctl.lecturas;
    assert.match(await page.textContent('#mv-pie') ?? '', /se actualiza cada 5 s/);
    await page.click('#mv-pausa');
    assert.equal(await page.textContent('#mv-pausa'), 'Reanudar');
    assert.match(await page.textContent('#mv-pie') ?? '', /en pausa · última lectura 23:59/);
    assert.doesNotMatch(await page.textContent('#mv-pie') ?? '', /cada 5 s/);
    await page.clock.runFor(INTERVALO_MS * 3);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(ctl.lecturas, antes, 'pausado: ninguna lectura nueva');
    await page.click('#mv-pausa');
    assert.equal(await page.textContent('#mv-pausa'), 'Pausar');
    assert.match(await page.textContent('#mv-pie') ?? '', /se actualiza cada 5 s/);
    for (let i = 0; i < 50 && ctl.lecturas === antes; i += 1) await new Promise((r) => setTimeout(r, 20));
    assert.ok(ctl.lecturas > antes, 'reanudado: lee al instante');
    const ajenas = peticiones.map((/** @type {string} */ u) => u.replace(c.servidor.url, '')).filter((/** @type {string} */ r) => !PETICIONES_DEL_MAPA.includes(r));
    assert.deepEqual(ajenas, [], 'ninguna petición fuera de las del Mapa (ni de pausa)');
  });
});

test('si la lectura falla: avisa, conserva lo último y no rompe; al volver, se quita el aviso', async () => {
  await conMapa({}, async (c) => {
    const { page, ctl } = c;
    ctl.estado = 500;
    await sondear(c);
    await hastaDom(page, () => !document.querySelector('#mv-aviso')?.classList.contains('oculto'));
    assert.match(await page.textContent('#mv-aviso') ?? '', /No se pudo leer el monitor/);
    assert.equal(await page.locator('#mv-filas > li').count(), 5, 'lo último se conserva');
    ctl.estado = 200;
    await sondear(c);
    await hastaDom(page, () => document.querySelector('#mv-aviso')?.classList.contains('oculto') === true);
  });
});

test('campos nulos: el [008] sin título ni objetivo, sin ceo_idc, sin pulso, sin eventos: la página sigue completa y sin errores', async () => {
  const cuerpo = monitorCon((o) => { delete o.proyectos[3].titulo; o.proyectos[4].ahora = null; delete o.ceo_idc; delete o.pulso; delete o.eventos; delete o.contadores; });
  await conMapa({ cuerpo }, async ({ page, consola }) => {
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    assert.equal(await page.textContent('#mv-c-trabajando'), '—');
    assert.equal(await page.textContent('#mv-ceo-estado'), 'SIN DATO');
    await page.click('#mv-menu');
    assert.equal(await page.locator('#mv-hist li.mv-vacio').count(), 1);
    assert.deepEqual(consola.filter((/** @type {string} */ l) => l.startsWith('error')), []);
  });
});

test('sin dato: decide_direccion null y programadas null: el contador dice SIN DATO, las programadas dicen «sin dato» y la página sigue completa y sin errores', async () => {
  const cuerpo = monitorCon((o) => { o.contadores.decide_direccion = null; o.programadas = null; });
  await conMapa({ cuerpo }, async ({ page, consola }) => {
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    const contadores = await page.evaluate(() => [...document.querySelectorAll('.mv-contador')].map((c) => `${c.querySelector('dt')?.textContent}=${c.querySelector('[id^="mv-c-"]')?.textContent}`));
    assert.deepEqual(contadores, ['TRABAJANDO=2', 'EN REVISIÓN=1', 'DECIDE DIRECCIÓN=SIN DATO']);
    await page.click('#mv-menu');
    assert.equal(await page.textContent('#mv-prog'), 'Tareas programadas: sin dato.');
    assert.equal(await page.locator('#mv-prog li.mv-vacio').count(), 1);
    assert.deepEqual(await page.evaluate(() => (/** @type {any} */ (window).__violaciones)), [], 'sin violaciones de la CSP');
    assert.deepEqual(consola.filter((/** @type {string} */ l) => l.startsWith('error')), []);
  });
});

test('sin dato: programadas [] dice «Sin tareas programadas.» y decide_direccion 0 dice 0; del sin dato al dato y de vuelta, en la misma página', async () => {
  await conMapa({ cuerpo: monitorCon((o) => { o.contadores.decide_direccion = null; o.programadas = null; }) }, async (c) => {
    const { page, ctl } = c;
    await page.click('#mv-menu');
    assert.equal(await page.textContent('#mv-prog'), 'Tareas programadas: sin dato.');
    ctl.cuerpo = monitorCon((o) => { o.contadores.decide_direccion = 0; o.programadas = []; });
    await sondear(c);
    await hastaDom(page, () => document.getElementById('mv-c-decide')?.textContent === '0');
    assert.equal(await page.textContent('#mv-prog'), 'Sin tareas programadas.');
    ctl.cuerpo = monitorCon((o) => { o.contadores.decide_direccion = null; o.programadas = null; });
    await sondear(c);
    await hastaDom(page, () => document.getElementById('mv-c-decide')?.textContent === 'SIN DATO');
    assert.equal(await page.textContent('#mv-prog'), 'Tareas programadas: sin dato.');
  });
});

test('sin dato: «SIN DATO» en el contador cabe sin desbordar ni recortarse en una pantalla ancha y en una angosta', async () => {
  const cuerpo = monitorCon((o) => { o.contadores.decide_direccion = null; });
  for (const [ancho, alto] of [TAMANOS_HORIZONTALES[0], TAMANOS_VERTICALES[0]]) {
    await conMapa({ cuerpo, ancho, alto }, async ({ page }) => {
      assert.equal(await page.textContent('#mv-c-decide'), 'SIN DATO');
      const m = await medir(page);
      assert.ok(m.ancho <= ancho, `ancho de página ${m.ancho} en ${ancho}`);
      assert.deepEqual(m.fuera, [], 'nada sale por la derecha de la ventana');
      const recortado = await page.evaluate(() => { const dd = /** @type {HTMLElement} */ (document.getElementById('mv-c-decide')); return dd.scrollWidth > dd.clientWidth + 1; });
      assert.equal(recortado, false, 'el texto del contador no se recorta');
    });
  }
});

test('un monitor.json de otro esquema (monitor-1) se trata como lectura fallida: avisa y conserva lo último, nunca pinta 0', async () => {
  await conMapa({}, async (c) => {
    const { page, ctl } = c;
    ctl.cuerpo = monitorCon((o) => { o.esquema = 'monitor-1'; o.contadores.decide_direccion = 0; });
    await sondear(c);
    await hastaDom(page, () => !document.querySelector('#mv-aviso')?.classList.contains('oculto'));
    assert.match(await page.textContent('#mv-aviso') ?? '', /Esquema distinto/); // monitor-6: aviso propio del esquema (antes el genérico «No se pudo leer el monitor»)
    assert.equal(await page.textContent('#mv-c-decide'), '1', 'lo último se conserva');
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
  });
});

test('panel lateral con teclado: Enter en ☰ abre, el foco va al título y el fondo queda inerte; Esc cierra y devuelve el foco a ☰', async () => {
  await conMapa({}, async ({ page }) => {
    await page.focus('#mv-menu');
    await page.keyboard.press('Enter');
    assert.equal(await page.getAttribute('#mv-menu', 'aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'mv-lateral-t');
    assert.equal(await page.evaluate(() => document.querySelector('#mv-fondo')?.hasAttribute('inert')), true);
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.closest('#mv-fondo') ?? null), null, 'el foco nunca cae en la página de atrás');
    }
    assert.ok(await page.locator('#mv-hist li').count() >= 8);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'mv-menu');
    assert.equal(await page.getAttribute('#mv-menu', 'aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.querySelector('#mv-fondo')?.hasAttribute('inert')), false);
    await hastaDom(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-lateral'))).visibility === 'hidden');
  });
});

test('tocar una fila abre el panel con su detalle y filtra; «Cerrar» devuelve el foco a la fila y quita el filtro', async () => {
  await conMapa({}, async ({ page }) => {
    await page.focus('#mv-filas button[data-id="009"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => (/** @type {HTMLSelectElement} */ (document.querySelector('#mv-filtro'))).value), '009');
    assert.match(await page.textContent('#mv-detalle') ?? '', /REVISIÓN · inferido/);
    assert.equal(await page.locator('#mv-hist li').count(), 3);
    assert.match(await page.textContent('#mv-rec-t') ?? '', /FILTRO 009/);
    await page.click('#mv-cerrar');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-id')), '009');
    assert.equal(await page.locator('#mv-filas > li').count(), 5, 'el filtro se quita al cerrar');
    await page.click('#mv-menu');
    await page.selectOption('#mv-filtro', '008');
    assert.equal(await page.locator('#mv-hist li').count(), 2);
  });
});

/** Medidas de la página: alto y ancho de página y piso de letra de todo texto visible. @param {any} page */
const medir = (page) => page.evaluate(() => {
  const de = document.documentElement;
  const visibles = [...document.querySelectorAll('body *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '') && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0);
  const letras = visibles.map((e) => parseFloat(getComputedStyle(e).fontSize));
  const fuera = [...document.querySelectorAll('.mv-fila, .mv-banda, .mv-cab, .mv-ceo-dl')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).map((e) => e.className);
  return { alto: de.scrollHeight, ancho: de.scrollWidth, ventana: [window.innerWidth, window.innerHeight], piso: Math.min(...letras), fuera };
});

test('horizontal 1366 × 768 y 1440 × 900: sin desplazamiento de página; la letra no baja de 8,5 px', async () => {
  for (const [ancho, alto] of TAMANOS_HORIZONTALES) {
    await conMapa({ ancho, alto }, async ({ page }) => {
      const m = await medir(page);
      assert.ok(m.alto <= alto, `${ancho}x${alto}: alto de página ${m.alto}`);
      assert.ok(m.ancho <= ancho, `${ancho}x${alto}: ancho de página ${m.ancho}`);
      assert.ok(m.piso >= PISO_LETRA_PX, `piso ${m.piso}`);
      assert.deepEqual(m.fuera, []);
      assert.equal(await page.locator('#mv-filas > li').count(), 5);
      if (ancho === 1366 && CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/mapa-1366x768.png` });
    });
  }
});

test('vertical 390 × 844 y 768 × 1024: sin desplazamiento lateral; la letra no baja de 8,5 px', async () => {
  for (const [ancho, alto] of TAMANOS_VERTICALES) {
    await conMapa({ ancho, alto }, async ({ page }) => {
      const m = await medir(page);
      assert.ok(m.ancho <= ancho, `${ancho}x${alto}: ancho de página ${m.ancho}`);
      assert.ok(m.piso >= PISO_LETRA_PX, `piso ${m.piso}`);
      assert.deepEqual(m.fuera, []);
      if (ancho === 390 && CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/mapa-390x844.png`, fullPage: true });
      await page.click('#mv-menu');
      const abierto = await medir(page);
      assert.ok(abierto.ancho <= ancho, `con el panel abierto: ${abierto.ancho}`);
      await hastaDom(page, () => getComputedStyle(/** @type {Element} */ (document.querySelector('#mv-lateral'))).transform === 'none');
      if (ancho === 390 && CAPTURAS) await page.screenshot({ path: `${CAPTURAS}/mapa-390x844-panel.png` });
    });
  }
});

test('con 25 filas del tablero caben en las bandas sin desbordar en 1366 × 768 y en 390 × 844', async () => {
  const cuerpo = monitorCon((o) => {
    const base = o.proyectos[5];
    o.proyectos = [...o.proyectos.slice(0, 5), ...Array.from({ length: 20 }, (_, i) => ({ ...base, id: `x${i}`, titulo: `Fila de ejemplo ${i}`, area: ['IDC', 'CGR', 'INV'][i % 3], estado: ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO'][i % 4] }))];
  });
  for (const [ancho, alto] of [[1366, 768], [390, 844]]) {
    await conMapa({ cuerpo, ancho, alto }, async ({ page }) => {
      assert.equal(await page.locator('#mv-bandas .mv-pastilla').count(), 25);
      const m = await medir(page);
      assert.ok(m.ancho <= ancho, `ancho ${m.ancho}`);
      if (ancho > alto) assert.ok(m.alto <= alto, `alto ${m.alto}`);
      const solapes = await page.evaluate(() => [...document.querySelectorAll('#mv-bandas .mv-lienzo')].map((u) => { const r = [...u.querySelectorAll('.mv-pila')].map((l) => l.getBoundingClientRect()); let n = 0; for (let i = 0; i < r.length; i += 1) for (let j = i + 1; j < r.length; j += 1) if (r[i].left < r[j].right - 1 && r[j].left < r[i].right - 1 && r[i].top < r[j].bottom - 1 && r[j].top < r[i].bottom - 1) n += 1; return n; }));
      assert.deepEqual(solapes, [0, 0, 0], 'ninguna pastilla pisa a otra');
    });
  }
});

test('una lectura que nunca termina no congela la pantalla: tras el plazo avisa y conserva lo último; Reanudar la rescata', async () => {
  await conMapa({}, async (c) => {
    const { page, ctl } = c;
    ctl.compuerta = new Promise(() => {});
    await page.clock.runFor(INTERVALO_MS);
    await page.clock.runFor(PLAZO_LECTURA_MS);
    await hastaDom(page, () => !document.querySelector('#mv-aviso')?.classList.contains('oculto'));
    assert.equal(await page.locator('#mv-filas > li').count(), 5);
    ctl.compuerta = null;
    await page.click('#mv-pausa');
    await page.click('#mv-pausa');
    await hastaDom(page, () => document.querySelector('#mv-aviso')?.classList.contains('oculto') === true);
  });
});

test('la hora de los datos y la próxima corrida salen en Bogotá aunque el JSON venga en UTC', async () => {
  const cuerpo = monitorCon((o) => { o.generado = '2026-12-18T04:59:00Z'; o.programadas[0].proxima = '2026-12-18T12:00:00+00:00'; o.proyectos[5].area = 'XXX'; });
  await conMapa({ cuerpo }, async ({ page }) => {
    assert.match(await page.textContent('#mv-pie') ?? '', /datos de las 23:59/);
    await page.click('#mv-menu');
    assert.match(await page.textContent('#mv-prog') ?? '', /próxima 12-18 07:00/);
    assert.match(await page.textContent('#mv-sinclas') ?? '', /SIN CLASIFICAR · 1/);
  });
});

test('monitor-5: la etapa dice «hace N min» y se atenúa pasada una hora; la píldora del tablero dice «actualizado dd-mm»', async () => {
  const pasada = 187;
  await conMapa({ cuerpo: monitorCon((o) => { o.proyectos[4].etapa.hace_min = pasada; }) }, async ({ page }) => {
    const etapa = (/** @type {string} */ id) => page.evaluate((/** @type {string} */ i) => {
      const dd = document.querySelector(`#mv-filas button[data-id="${i}"]`)?.closest('li')?.querySelector('.mv-ahora dd');
      return dd ? { texto: dd.textContent, vieja: dd.classList.contains('mv-vieja'), color: getComputedStyle(dd).color } : null;
    }, id);
    const reciente = await etapa('008');
    const vieja = await etapa('009');
    assert.equal(reciente?.texto, 'CONSTRUYE · inferido · hace 3 min');
    assert.equal(reciente?.vieja, false);
    assert.equal(vieja?.texto, 'REVISIÓN · inferido · hace 3 h');
    assert.equal(vieja?.vieja, true);
    assert.notEqual(vieja?.color, reciente?.color, 'la etapa vieja se ve atenuada');
    assert.equal(await page.locator('#mv-bandas .mv-pastilla[data-id="009"] .mv-pf').textContent(), 'actualizado 17-12');
  });
});

test('monitor-5: el detalle del proyecto trae «Actualizado», «Hito» y, del 008, «Versión»', async () => {
  await conMapa({}, async ({ page }) => {
    await page.locator('#mv-filas button[data-id="008"]').click();
    const filas = await page.evaluate(() => [...document.querySelectorAll('#mv-detalle > div')].map((d) => `${d.querySelector('dt')?.textContent}=${d.querySelector('dd')?.textContent}`));
    assert.ok(filas.includes('Actualizado=17-12'), filas.join('|'));
    assert.ok(filas.includes('Hito=18-12'), filas.join('|'));
    assert.ok(filas.includes('Versión=3f9d2c7a41be'), filas.join('|'));
  });
});
