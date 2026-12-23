// @ts-check
/**
 * e2e de la orientación: en horizontal (apaisado de 1024 × 600 o más) la página cabe en la ventana, con el mapa, la
 * consola y los mensajes en columnas que se desplazan por dentro; en vertical queda la columna de 520 px de siempre.
 * Datos inventados (`../foto-grafo.mjs`). Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/orientacion.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarServidor } from '../servidor.mjs';
import { fotoGrafoTexto, relleno } from '../foto-grafo.mjs';
import { abrirNavegador, abrirPagina, reposo, clasesBody, crearProveedor } from './navegador.mjs';

const MONITOR = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const COLUMNA_PX = 520;
const PISO_PX = 8.5;
const PANTALLA_RESIDUO_PX = 0;
const CAJAS_DEL_GRAFO = 19;
const ESPERA_TOPE_MS = 4000;
const SONDEO_MS = 50;
const ARO_FOCO_PX = 4;
const HORIZONTALES = Object.freeze([[1366, 768], [1440, 900]]);
const TAMANOS = Object.freeze([[1366, 768], [1440, 900], [390, 844], [768, 1024]]);
const BORDE_HORIZONTAL = Object.freeze([1024, 600]);
const BORDES_VERTICALES = Object.freeze([[1023, 768], [1280, 599]]);

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/**
 * Abre servidor y página, corre la prueba y cierra todo.
 * @param {{cuerpo?: string, estado?: number, ancho?: number, alto?: number}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conPagina({ cuerpo = fotoGrafoTexto(), estado = 200, ...vista }, fn) {
  const ctl = crearProveedor(cuerpo);
  ctl.estado = estado;
  const servidor = await iniciarServidor({ foto: ctl.proveedor, monitor: crearProveedor(MONITOR).proveedor });
  const p = await abrirPagina(navegador, servidor, vista);
  try {
    await p.ir();
    await reposo(p.page);
    await fn({ ...p, ctl });
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/** Foto con 25 eventos (más de los 20 de la vista). */
const foto25 = () => fotoGrafoTexto((f) => { f.eventos = [...f.eventos, ...relleno(25 - f.eventos.length)]; });

/** Medidas de la página y de sus secciones. @param {any} page */
const medir = (page) => page.evaluate(() => {
  const caja = (/** @type {string} */ s) => { const e = document.querySelector(s); if (e === null) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, alto: r.height, ancho: r.width, scroll: e.scrollHeight, cliente: e.clientHeight }; };
  const de = document.documentElement;
  // La columna `.lateral` se desplaza por dentro: se baja hasta #bandeja (el último plegable), se mide si queda dentro de la ventana y se deja todo como estaba.
  const lat = /** @type {HTMLElement | null} */ (document.querySelector('.lateral'));
  const ban = document.querySelector('#bandeja');
  let alcance = null;
  if (lat !== null && ban !== null) {
    const antes = lat.scrollTop;
    ban.scrollIntoView({ block: 'end' });
    const r = ban.getBoundingClientRect();
    alcance = { lateralScroll: lat.scrollHeight > lat.clientHeight, bandejaDentro: r.top >= 0 && r.bottom <= window.innerHeight + 0.5 };
    lat.scrollTop = antes;
  }
  return {
    ventana: { ancho: window.innerWidth, alto: window.innerHeight },
    paginaAlto: de.scrollHeight, paginaAncho: de.scrollWidth,
    pagina: caja('.pagina'), lateral: caja('.lateral'), mapa: caja('#mapa'), consola: caja('#tokens'), mensajes: caja('#mensajes'), bandeja: caja('#bandeja'),
    cabecera: caja('.cabecera'), pie: caja('.pie'),
    desborde: [...document.querySelectorAll('.celda, .fila-consola, #grafo')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).map((e) => e.className || e.id),
    cajas: document.querySelectorAll('#grafo g.caja').length,
    alcance,
  };
});

/** Textos de las cajas que salen de su rectángulo. @param {any} page */
const textosFuera = (page) => page.evaluate(() => [...document.querySelectorAll('#grafo g.caja')].flatMap((g) => {
  const r = /** @type {Element} */ (g.querySelector('.borde')).getBoundingClientRect();
  return [...g.querySelectorAll('text')].filter((t) => { const b = t.getBoundingClientRect(); return b.width > 0 && (b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5); }).map((t) => `${g.getAttribute('aria-label')} > ${t.textContent}`);
}));

/** Resumen legible del alto de cada sección (para el mensaje de falla). @param {any} m */
const altos = (m) => `ventana ${m.ventana.ancho}x${m.ventana.alto}; página ${m.paginaAlto}; cabecera ${m.cabecera?.alto}; mapa ${m.mapa?.alto} (scroll ${m.mapa?.scroll}); consola ${m.consola?.alto} (scroll ${m.consola?.scroll}); mensajes ${m.mensajes?.alto}; bandeja ${m.bandeja?.alto}; pie ${m.pie?.alto}`;

/** Criterio del modo horizontal. @param {any} m */
function afirmarHorizontal(m) {
  assert.ok(m.paginaAlto <= m.ventana.alto + PANTALLA_RESIDUO_PX, `la página no cabe: ${altos(m)}`);
  // Rediseño: mensajes y bandeja son plegables cerrados dentro de `.lateral`, que se desplaza entera por dentro. Lo que debe caber en la
  // ventana es la columna (no cada panel) y la bandeja debe poder alcanzarse desplazando esa columna.
  for (const [nombre, c] of [['mapa', m.mapa], ['consola', m.consola], ['lateral', m.lateral]]) {
    assert.ok(c !== null && c.top >= 0 && c.bottom <= m.ventana.alto + PANTALLA_RESIDUO_PX, `${nombre} fuera de la ventana: ${JSON.stringify(c)}; ${altos(m)}`);
  }
  assert.ok(m.mensajes !== null && m.bandeja !== null, 'faltan #mensajes o #bandeja');
  assert.ok(m.alcance?.bandejaDentro === true, `#bandeja no se alcanza desplazando .lateral: ${JSON.stringify(m.alcance)}; ${altos(m)}`);
  assert.ok(m.mapa.right <= m.consola.left, `mapa y consola no están en columnas: ${m.mapa.right} > ${m.consola.left}`);
  assert.ok(m.consola.right <= m.mensajes.left && m.consola.right <= m.bandeja.left, 'consola y mensajes no están en columnas');
  assert.ok(m.mensajes.bottom <= m.bandeja.top + PANTALLA_RESIDUO_PX, 'mensajes va sobre la bandeja');
  assert.ok(m.pagina.ancho > COLUMNA_PX, `la página debe ocupar el ancho: ${m.pagina.ancho}`);
  assert.ok(m.paginaAncho <= m.ventana.ancho, `desplazamiento horizontal: ${m.paginaAncho} > ${m.ventana.ancho}`);
  assert.deepEqual(m.desborde, []);
}

/** Criterio del modo vertical. @param {any} m */
function afirmarVertical(m) {
  assert.ok(m.pagina.ancho <= COLUMNA_PX, `columna de ${m.pagina.ancho}`);
  assert.ok(m.paginaAncho <= m.ventana.ancho, `desplazamiento horizontal: ${m.paginaAncho} > ${m.ventana.ancho}`);
  assert.ok(m.paginaAlto > m.ventana.alto, 'en vertical la página se desplaza y la columna es única');
  assert.deepEqual(m.desborde, []);
}

test('horizontal (1366 × 768 y 1440 × 900): la página cabe en la ventana y mapa | consola | mensajes sobre bandeja van en columnas', async () => {
  for (const [ancho, alto] of HORIZONTALES) {
    await conPagina({ ancho, alto }, async ({ page }) => {
      assert.deepEqual(await clasesBody(page), ['estado-viva']);
      afirmarHorizontal(await medir(page));
    });
  }
});

test('en los 4 tamaños no hay desplazamiento horizontal ni .celda, .fila-consola o #grafo pasan del borde; en vertical la columna es de 520 px como máximo', async () => {
  for (const [ancho, alto] of TAMANOS) {
    await conPagina({ ancho, alto }, async ({ page }) => {
      const m = await medir(page);
      assert.ok(m.paginaAncho <= m.ventana.ancho, `${ancho}x${alto}: scrollWidth ${m.paginaAncho}`);
      assert.deepEqual(m.desborde, [], `${ancho}x${alto}`);
      if (ancho < 1024) afirmarVertical(m);
    });
  }
});

test('cambio en vivo 1366 × 768 → 390 × 844 → 1366 × 768: sin recargar, una sola petición de «/», cada modo con su criterio, 19 cajas y textos dentro', async () => {
  await conPagina({ ancho: 1366, alto: 768 }, async ({ page, peticiones, servidor }) => {
    await page.evaluate(() => { /** @type {any} */ (window).__sinRecarga = 1; });
    const ajustar = async (/** @type {number} */ ancho, /** @type {number} */ alto) => {
      await page.setViewportSize({ width: ancho, height: alto });
      // Espera por condición: el ancho de la ventana ya es el nuevo y el texto de las cajas ya se recortó con la medida nueva.
      await page.waitForFunction((a) => window.innerWidth === a && [...document.querySelectorAll('#grafo g.caja')].every((g) => {
        const r = /** @type {Element} */ (g.querySelector('.borde')).getBoundingClientRect();
        return [...g.querySelectorAll('text')].every((t) => { const b = t.getBoundingClientRect(); return b.width === 0 || (b.left >= r.left - 0.5 && b.right <= r.right + 0.5); });
      }), ancho, { timeout: ESPERA_TOPE_MS, polling: SONDEO_MS });
      return medir(page);
    };
    afirmarHorizontal(await medir(page));
    for (const [ancho, alto, modo] of /** @type {[number, number, (m: any) => void][]} */ ([[390, 844, afirmarVertical], [1366, 768, afirmarHorizontal]])) {
      const m = await ajustar(ancho, alto);
      modo(m);
      assert.equal(m.cajas, CAJAS_DEL_GRAFO, `${ancho}: cajas`);
      assert.deepEqual(await textosFuera(page), [], `${ancho}: textos fuera de su caja`);
    }
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__sinRecarga), 1, 'la página se recargó');
    assert.equal(peticiones.filter((u) => u === `${servidor.url}/`).length, 1, 'más de una petición de «/»');
  });
});

test('1366 × 768 con 25 eventos: con el flujo abierto la columna lateral se desplaza por dentro, la página no, y «Ver más» muestra el resto', async () => {
  await conPagina({ ancho: 1366, alto: 768, cuerpo: foto25() }, async ({ page }) => {
    await page.click('#flujo-boton');
    await page.waitForFunction(() => { const l = /** @type {HTMLElement} */ (document.querySelector('.lateral')); return l.scrollHeight > l.clientHeight; });
    const m = await medir(page);
    assert.ok(m.lateral.scroll > m.lateral.cliente, `la columna lateral no tiene scroll propio: ${altos(m)}`);
    assert.ok(m.paginaAlto <= m.ventana.alto + PANTALLA_RESIDUO_PX, `la página se desplaza: ${altos(m)}`);
    assert.equal(await page.locator('.fila-consola:visible').count(), 20);
    assert.equal(await page.isVisible('#ver-mas'), true);
    await page.click('#ver-mas');
    assert.equal(await page.locator('.fila-consola:visible').count(), 25);
    afirmarHorizontal(await medir(page));
  });
});

test('piso de texto: a 1366 × 768 el texto de las cajas se renderiza a 8,5 px o más', async () => {
  await conPagina({ ancho: 1366, alto: 768 }, async ({ page }) => {
    const m = await page.evaluate(() => {
      const svg = /** @type {any} */ (document.querySelector('#grafo'));
      const escala = svg.getScreenCTM().a;
      const tam = [...svg.querySelectorAll('g.caja text, g.caja tspan')].filter((t) => (t.textContent ?? '') !== '').map((t) => parseFloat(getComputedStyle(t).fontSize) * escala);
      return { minimo: Math.min(...tam), n: tam.length, escala };
    });
    assert.ok(m.n > 40, `${m.n} textos medidos`);
    assert.ok(m.minimo >= PISO_PX, `el mínimo renderizado es ${m.minimo.toFixed(2)} px (escala ${m.escala.toFixed(3)})`);
  });
});

test('1366 × 768 con error de lectura: sin desplazamiento de la página', async () => {
  await conPagina({ ancho: 1366, alto: 768, estado: 404, cuerpo: '' }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    const m = await medir(page);
    assert.ok(m.paginaAlto <= m.ventana.alto + PANTALLA_RESIDUO_PX, `la página se desplaza: ${altos(m)}`);
    assert.ok(m.paginaAncho <= m.ventana.ancho);
  });
});

test('1366 × 768: el mapa no cabe completo y desplaza solo en vertical (sin desplazamiento horizontal); el aro de foco no se recorta', async () => {
  await conPagina({ ancho: 1366, alto: 768 }, async ({ page }) => {
    const m = await page.evaluate((aro) => {
      const mapa = /** @type {HTMLElement} */ (document.querySelector('#mapa'));
      const consola = /** @type {HTMLElement} */ (document.querySelector('#consola'));
      const holgura = (/** @type {HTMLElement} */ c, /** @type {string} */ sel) => {
        const caja = c.getBoundingClientRect();
        const izq = c.getBoundingClientRect().left + c.clientLeft;
        const der = izq + c.clientWidth;
        const rs = [...c.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        return { izq: Math.min(...rs.map((r) => r.left)) - aro - izq, der: der - (Math.max(...rs.map((r) => r.right)) + aro), n: rs.length, caja: caja.width };
      };
      return {
        mapa: { sh: mapa.scrollHeight, ch: mapa.clientHeight, sw: mapa.scrollWidth, cw: mapa.clientWidth },
        consola: { sw: consola.scrollWidth, cw: consola.clientWidth },
        aroMapa: holgura(mapa, 'g.caja .borde'), aroConsola: holgura(consola, '.fila-boton'),
      };
    }, ARO_FOCO_PX);
    assert.ok(m.mapa.sh > m.mapa.ch, `el mapa debe desplazar por dentro: ${JSON.stringify(m.mapa)}`);
    assert.ok(m.mapa.sw <= m.mapa.cw, `el mapa no debe desplazar en horizontal: ${JSON.stringify(m.mapa)}`);
    assert.ok(m.consola.sw <= m.consola.cw, `la consola no debe desplazar en horizontal: ${JSON.stringify(m.consola)}`);
    for (const [nombre, a] of [['mapa', m.aroMapa], ['consola', m.aroConsola]]) {
      assert.ok(a.n > 0 && a.izq >= 0 && a.der >= 0, `el aro de foco se recorta en ${nombre}: ${JSON.stringify(a)}`);
    }
  });
});

test('teclado: #mensajes y #bandeja no son parada de Tab; solo el botón de cada plegable se alcanza, en orden', async () => {
  await conPagina({ ancho: 1366, alto: 768 }, async ({ page }) => {
    const tab = await page.evaluate(() => ['#mensajes', '#bandeja'].map((s) => /** @type {HTMLElement} */ (document.querySelector(s)).tabIndex));
    assert.deepEqual(tab, [-1, -1], 'una sección sin tabindex vale -1: no entra en el orden de Tab');
    await page.focus('#mensajes-boton');
    const orden = [];
    for (let i = 0; i < 2; i += 1) {
      await page.keyboard.press('Tab');
      orden.push(await page.evaluate(() => document.activeElement?.id));
    }
    assert.equal(orden[0], 'bandeja-boton', 'tras el botón de mensajes, el siguiente es el botón de la BANDEJA (sin parada intermedia)');
    assert.notEqual(orden[1], 'bandeja', 'la sección no recibe el foco con Tab');
  });
});

test('bordes de la consulta: 1024 × 600 es horizontal (sin desplazar la página, letra de 8,5 px o más); 1023 × 768 y 1280 × 599 quedan en columna vertical sin desplazamiento lateral', async () => {
  const [ancho, alto] = BORDE_HORIZONTAL;
  await conPagina({ ancho, alto }, async ({ page }) => {
    afirmarHorizontal(await medir(page));
    const m = await page.evaluate(() => {
      const svg = /** @type {any} */ (document.querySelector('#grafo'));
      const escala = svg.getScreenCTM().a;
      const tam = [...svg.querySelectorAll('g.caja text, g.caja tspan')].filter((t) => (t.textContent ?? '') !== '').map((t) => parseFloat(getComputedStyle(t).fontSize) * escala);
      return { minimo: Math.min(...tam), n: tam.length, escala };
    });
    assert.ok(m.minimo >= PISO_PX, `1024 × 600: el mínimo renderizado es ${m.minimo.toFixed(2)} px (escala ${m.escala.toFixed(3)})`);
  });
  for (const [a, h] of BORDES_VERTICALES) {
    await conPagina({ ancho: a, alto: h }, async ({ page }) => {
      const m = await medir(page);
      afirmarVertical(m);
      assert.ok(m.pagina.ancho <= COLUMNA_PX, `${a} × ${h}: ${altos(m)}`);
    });
  }
});
