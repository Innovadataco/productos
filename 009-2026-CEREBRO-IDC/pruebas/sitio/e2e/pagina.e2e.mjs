// @ts-check
/**
 * e2e de la página (R8): Chromium real contra el servidor de R6, con reloj fijo.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test 'pruebas/sitio/e2e/*.e2e.mjs'`.
 * Sin skip: si falta la herramienta, falla.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { iniciarServidor } from '../servidor.mjs';
import { fotoGrafoTexto } from '../foto-grafo.mjs';
import { peticionesEsperadas } from './peticiones-esperadas.mjs';
import { MS_MINUTO } from '../../../sitio/app/hora.mjs';
import { PARPADEO_MS } from '../../../sitio/app/ciclo.mjs';
import { abrirNavegador, abrirPagina, reposo, texto, estilo, clasesBody, crearProveedor, hastaDom, AHORA_MS } from './navegador.mjs';

const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const MONITOR = readFileSync(new URL('../fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MARCA = 'MARCA-ZZ9-NO-DEBE-SALIR';
const MIN = MS_MINUTO;
/** Todo lo que la página pide al cargar, derivado de `index.html` y de sus `import` reales (nada más: sin favicon ni terceros). */
const PETICIONES_ESPERADAS = Object.freeze(peticionesEsperadas(new URL('../../../sitio', import.meta.url).pathname, 'index.html', { fijas: ['/foto.json', '/eventos', '/monitor.json'] }));
/** Directivas que el navegador reporta al intentar un estilo y un script en línea, un atributo style y una imagen ajena. */
const DIRECTIVAS_VIOLADAS = Object.freeze(['img-src', 'script-src-elem', 'style-src-attr', 'style-src-elem']);
const VERDE = 'rgb(34, 197, 94)';
const CIAN = 'rgb(34, 211, 238)';
const AMBAR = 'rgb(245, 158, 11)';
const ROJO = 'rgb(239, 68, 68)';
const GRIS = 'rgb(122, 136, 157)';

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {(f: any) => void} cambio @returns {string} */
function fotoCon(cambio) {
  const f = JSON.parse(FOTO);
  cambio(f);
  return JSON.stringify(f);
}

/**
 * Abre servidor y página, corre la prueba y cierra todo.
 * @param {{eventos?: Function, cuerpo?: string, estado?: number, ancho?: number, alto?: number, reducido?: boolean, raiz?: string, esperar?: boolean, sinJs?: boolean, antes?: (page: any) => Promise<void>}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conPagina({ cuerpo = FOTO, estado = 200, esperar = true, antes, eventos, ...vista }, fn) {
  const ctl = crearProveedor(cuerpo);
  ctl.estado = estado;
  // La página también lee `/monitor.json` (panel de tokens): sin proveedor el servidor da 404 y la consola lo reporta.
  const servidor = await iniciarServidor({ foto: ctl.proveedor, monitor: crearProveedor(MONITOR).proveedor, ...(eventos ? { eventos } : {}), ...(vista.raiz ? { raiz: vista.raiz } : {}) });
  const p = await abrirPagina(navegador, servidor, vista);
  try {
    if (antes) await antes(p.page);
    const respuesta = await p.ir();
    if (esperar) await reposo(p.page);
    await fn({ ...p, ctl, respuesta });
  } finally {
    await p.contexto.close();
    await servidor.cerrar();
  }
}

/** Nombre accesible de la caja del grafo cuyo nombre empieza por `inicio`. @param {any} page @param {string} inicio */
const caja = (page, inicio) => page.evaluate((i) => [...document.querySelectorAll('#grafo g.caja')].map((g) => g.getAttribute('aria-label') ?? '').find((a) => a.startsWith(i)) ?? null, inicio);
/** Todo el texto que el grafo dibuja. @param {any} page */
const textoGrafo = (page) => page.evaluate(() => [...document.querySelectorAll('#grafo text, #grafo tspan')].map((t) => t.textContent ?? '').join('\n'));

test('C6a · foto ficticia: cabecera, barra, 12 nodos, consola y pie con los textos exactos de la FORMA', async () => {
  await conPagina({}, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
    assert.equal(await page.title(), 'Cerebro IDC · Control de operación');
    assert.equal(await texto(page, '#reloj'), '10:22:00');
    assert.equal(await texto(page, '#cab-estado-texto'), 'NOMINAL');
    assert.equal(await estilo(page, '#cab-estado', 'color'), VERDE);
    assert.equal(await texto(page, '#cab-bandeja'), '2 abiertos');
    assert.equal(await estilo(page, '#cab-bandeja', 'color'), AMBAR);
    assert.equal(await texto(page, '#cab-odin'), 'SINCRONIZADO · 10:07');
    assert.equal(await estilo(page, '#cab-odin', 'color'), VERDE);
    assert.equal(await texto(page, '#barra-estado'), 'EN VIVO · foto 10:20');
    assert.equal(await estilo(page, '#barra-estado', 'color'), CIAN);
    assert.equal(await texto(page, '#pie-1'), 'Solo lectura · se actualiza cada minuto · última foto 17-12 10:20 · Cerebro IDC [009]');
    assert.equal(await page.locator('#pie-2').count(), 0);
    assert.equal((await page.evaluate(() => document.body.innerText)).includes('no muestra el texto'), false);
  });
});

test('C6a · las 19 cajas del grafo con su estado y su nombre accesible', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.evaluate(() => document.querySelectorAll('#grafo g.caja').length), 19);
    assert.match(await caja(page, 'Líder de Fábrica') ?? '', /^Líder de Fábrica\. Estado: TRABAJANDO\./);
    assert.match(await caja(page, 'Fábrica PI') ?? '', /Estado: EN PAUSA/);
    assert.match(await caja(page, 'ODIN') ?? '', /Estado: 2 ABIERTOS/);
    assert.match(await caja(page, 'GitHub') ?? '', /Estado: 12 COMMITS HOY/);
    assert.match(await caja(page, 'Ship') ?? '', /Estado: SANO · 4\/4/);
    const t = await textoGrafo(page);
    for (const fijo of ['LÍDER DE FÁBRICA', 'CEO IDC', 'TRABAJANDO', 'AL DÍA', 'ESTADO COMPARTIDO']) assert.ok(t.includes(fijo), fijo);
    const color = await page.evaluate(() => { const e = [...document.querySelectorAll('#grafo .estado')].find((x) => x.textContent === 'TRABAJANDO'); return e === undefined ? null : getComputedStyle(e).fill; });
    assert.equal(color, 'rgb(63, 224, 207)', 'el estado TRABAJANDO va en el turquesa del boceto (clase de color, no estilo en línea)');
  });
});

test('rol deducido · la caja no lleva «~» ni «deducido»; su panel sí dice «Rol deducido»', async () => {
  await conPagina({ ancho: 375, alto: 812 }, async ({ page }) => {
    const aria = await caja(page, 'Fábrica Inv') ?? '';
    assert.match(aria, /^Fábrica Inv\. Estado: ACTIVO\./);
    assert.equal(aria.includes('deducido') || aria.includes('~'), false);
    assert.equal((await textoGrafo(page)).includes('~'), false, 'ninguna caja del grafo lleva «~»');
    await page.locator('#grafo g.caja[aria-label^="Fábrica Inv"]').click({ position: { x: 20, y: 8 } });
    const panel = await page.evaluate(() => document.querySelector('#hoja-cuerpo')?.textContent ?? '');
    assert.ok(panel.includes('Rol deducido'), panel);
    assert.ok(panel.includes('dedujo'), panel);
    assert.equal(panel.includes('~'), false);
  });
});

/** Filas de la consola: [hora, etiqueta, frase, texto] de cada una. @param {any} page */
const filasDeConsola = (page) => page.evaluate(() => [...document.querySelectorAll('#filas > li')].map((li) => [...li.querySelectorAll('button > span')].map((e) => e.textContent)));

test('C6a · consola con las filas de la foto ficticia (con los tipos nuevos); texto fijo visible', async () => {
  await conPagina({}, async ({ page }) => {
    const filas = await filasDeConsola(page);
    assert.deepEqual(filas.map((f) => f.slice(0, 3)), [
      ['10:20', 'HACE', 'Desarrollo Cerebro'],
      ['10:15', 'COMMIT', '2 commits nuevos en el repo de código · Cerebro IDC'],
      ['10:12', 'SESIÓN', 'Líder de Fábrica → Fábrica Cerebro'],
      ['10:07', 'ODIN-SYNC', 'odin-sync sube ODIN a GitHub'],
      ['10:01', 'CIERRE', 'Se cierra un mensaje de CEO IDC para Líder de Fábrica'],
      ['09:58', 'MENSAJE', 'CEO IDC → Líder de Fábrica · mensaje nuevo en la BANDEJA'],
      ['09:40', 'RECUPERA', 'BI · responde de nuevo'],
      ['09:30', 'LLAMADA', 'Desarrollo Inv → VPS · ssh'],
    ]);
    assert.equal(filas[6][3], '· vigía', 'CAIDA y RECUPERA dicen quién lo detectó');
    assert.equal(filas[7][3], '· servidor-ficticio', 'la LLAMADA lleva su objetivo');
    const visible = await page.evaluate(() => document.body.innerText);
    for (const fijo of ['CONTROL DE OPERACIÓN', 'BOGOTÁ', 'ESTADO', 'BANDEJA', 'ODIN', 'TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN PAUSA']) {
      assert.ok(visible.includes(fijo), fijo);
    }
    assert.equal(visible.includes('Cargando la foto'), false);
    assert.equal(visible.includes('No se pudo leer la foto'), false);
  });
});

test('C6b · valor fuera de tabla: aviso de error y el valor no está en la página', async () => {
  const malas = [
    fotoCon((f) => { f.cabecera.estado_general = MARCA; }),
    fotoCon((f) => { f.nodos.lider.estado = 'DORMIDO'; }),
    fotoCon((f) => { f.eventos[0].tipo = MARCA; }),
    fotoCon((f) => { f.cabecera.odin_pendientes = 'constructor'; }),
  ];
  for (const cuerpo of malas) {
    await conPagina({ cuerpo }, async ({ page }) => {
      assert.deepEqual(await clasesBody(page), ['estado-error']);
      assert.equal(await texto(page, '#aviso-error'), 'No se pudo leer la foto. Se reintenta cada minuto.');
      assert.equal(await estilo(page, '#aviso-error', 'color'), ROJO);
      assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
      const html = await page.evaluate(() => document.documentElement.outerHTML + document.body.innerText);
      for (const valor of [MARCA, 'DORMIDO', 'constructor']) assert.equal(html.includes(valor), false, valor);
    });
  }
});

test('C6b · otra versión de esquema (cerebro-1): «No se pudo leer la foto» y sin el valor', async () => {
  await conPagina({ cuerpo: FOTO.replace('cerebro-2', 'cerebro-1') }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    assert.equal(html.includes('cerebro-1'), false);
  });
});

test('C6c · foto de 16 min: SIN DATOS en cabecera y barra, en rojo; fondos y bordes de las cajas al 50 % y el texto igual', async () => {
  const vieja = fotoCon((f) => { f.generada = '2026-12-17T10:06-05:00'; });
  await conPagina({ cuerpo: vieja }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-vieja']);
    assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
    assert.equal(await estilo(page, '#cab-estado', 'color'), ROJO);
    assert.equal(await texto(page, '#barra-estado'), 'SIN DATOS DESDE 10:06');
    assert.equal(await estilo(page, '#barra-estado', 'color'), ROJO);
    assert.equal(await estilo(page, '#grafo', 'opacity'), '1');
    assert.equal(await estilo(page, '#grafo g.caja .borde', 'stroke-opacity'), '0.5');
    assert.equal(await estilo(page, '#grafo g.caja .borde', 'fill-opacity'), '0.5');
    assert.equal(await estilo(page, '#grafo g.caja', 'opacity'), '1');
    assert.match(await caja(page, 'Líder de Fábrica') ?? '', /Estado: TRABAJANDO/);
  });
});

test('C6c · foto de 15 min exactos sigue viva', async () => {
  const limite = fotoCon((f) => { f.generada = '2026-12-17T10:07-05:00'; });
  await conPagina({ cuerpo: limite }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
    assert.equal(await texto(page, '#barra-estado'), 'EN VIVO · foto 10:07');
  });
});

test('C6d · sin foto (404): el mensaje de error de la FORMA y recuperación al minuto', async () => {
  await conPagina({ estado: 404, cuerpo: '' }, async ({ page, ctl }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    assert.equal(await texto(page, '#aviso-error'), 'No se pudo leer la foto. Se reintenta cada minuto.');
    assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
    const antes = ctl.lecturas;
    ctl.estado = 200;
    ctl.cuerpo = FOTO;
    await page.clock.runFor(MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-viva'));
    assert.ok(ctl.lecturas >= antes + 1, `lecturas ${ctl.lecturas}`);
    assert.equal(await texto(page, '#cab-estado-texto'), 'NOMINAL');
  });
});


test('E1 · cargando: «Cargando la foto…» en lugar del mapa, valores vacíos y SIN DATOS', async () => {
  let soltar = () => {};
  const compuerta = new Promise((ok) => { soltar = () => ok(undefined); });
  const ctl = crearProveedor(FOTO);
  ctl.compuerta = compuerta;
  const servidor = await iniciarServidor({ foto: ctl.proveedor });
  const p = await abrirPagina(navegador, servidor);
  try {
    await p.ir();
    assert.deepEqual(await clasesBody(p.page), ['estado-cargando']);
    assert.equal(await texto(p.page, '#aviso-cargando'), 'Cargando la foto…');
    assert.equal(await p.page.isVisible('#aviso-cargando'), true);
    assert.equal(await p.page.isVisible('#grafo'), false);
    assert.equal(await p.page.isVisible('#consola'), false);
    assert.equal(await p.page.isVisible('#pie-1'), false);
    assert.equal(await texto(p.page, '#cab-estado-texto'), 'SIN DATOS');
    for (const id of ['#cab-bandeja', '#cab-odin', '#barra-estado']) assert.equal(await texto(p.page, id), '', id);
    assert.equal(await p.page.evaluate(() => document.querySelectorAll('#filas > li').length), 0);
    soltar();
    assert.equal(await reposo(p.page), true);
    assert.deepEqual(await clasesBody(p.page), ['estado-viva']);
  } finally {
    soltar();
    await p.contexto.close();
    await servidor.cerrar();
  }
});

test('E2 · foto buena y luego mala: se vacían los valores, sin texto en su lugar, y vuelve al recuperarse', async () => {
  await conPagina({}, async ({ page, ctl }) => {
    assert.equal(await texto(page, '#cab-bandeja'), '2 abiertos');
    ctl.estado = 500;
    ctl.cuerpo = 'roto';
    await page.clock.runFor(MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-error'));
    assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
    for (const id of ['#cab-bandeja', '#cab-odin', '#barra-estado', '#pie-1']) {
      assert.equal(await texto(page, id), '', id);
    }
    assert.equal(await page.isVisible('#consola'), false);
    assert.equal(await page.isVisible('#pie-1'), false);
    ctl.estado = 200;
    ctl.cuerpo = FOTO;
    await page.clock.runFor(MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-viva'));
    assert.equal(await texto(page, '#cab-bandeja'), '2 abiertos');
  });
});

test('reloj: avanza cada segundo con la hora de Bogotá', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await texto(page, '#reloj'), '10:22:00');
    await page.clock.runFor(5000);
    await hastaDom(page, () => document.querySelector('#reloj')?.textContent === '10:22:05');
    assert.equal(await texto(page, '#reloj'), '10:22:05');
  });
});

test('C8 · ninguna petición fuera del origen y ninguna violación de CSP', async () => {
  await conPagina({ eventos: sseConFoto(FOTO) }, async ({ page, peticiones, consola, servidor, respuesta }) => {
    const csp = (await respuesta.allHeaders())['content-security-policy'];
    assert.equal(csp, "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
    assert.equal(peticiones.length, PETICIONES_ESPERADAS.length, peticiones.map((u) => new URL(u).pathname).join(' '));
    for (const url of peticiones) assert.equal(new URL(url).origin, servidor.url, url);
    assert.deepEqual(peticiones.map((u) => new URL(u).pathname).sort(), PETICIONES_ESPERADAS);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__violaciones), []);
    assert.deepEqual(consola.filter((m) => /Content Security Policy|Refused|Failed to load/.test(m)), []);
  });
});

test('§6 · la CSP muerde: estilo y script en línea y un origen ajeno no se ejecutan', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'cerebro-csp-'));
  try {
    const raiz = join(tmp, 'sitio');
    const cabeceras = readFileSync(new URL('../../../sitio/_headers', import.meta.url), 'utf8');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(raiz);
    writeFileSync(join(raiz, '_headers'), cabeceras);
    writeFileSync(join(raiz, 'index.html'), '<!doctype html><meta charset="utf-8"><style>body{background:rgb(255,0,0)}</style>'
      + '<script>window.__ejecuto = true;</script><img src="http://127.0.0.1:9/ajeno.png"><p id="p" style="color:rgb(255,0,0)">x</p>');
    await conPagina({ raiz, esperar: false }, async ({ page }) => {
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).__ejecuto), undefined);
      assert.notEqual(await estilo(page, 'body', 'background-color'), 'rgb(255, 0, 0)');
      assert.notEqual(await estilo(page, '#p', 'color'), 'rgb(255, 0, 0)');
      const violaciones = await page.evaluate(() => /** @type {any} */ (window).__violaciones);
      assert.deepEqual([...new Set(violaciones)].sort(), [...DIRECTIVAS_VIOLADAS]);
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('celular 375 × 812: cabecera, grafo y lista, sin desplazamiento horizontal y con todo visible', async () => {
  await conPagina({ ancho: 375, alto: 812 }, async ({ page }) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#grafo g.caja').length), 19);
    for (const id of ['#cab-estado', '#cab-bandeja', '#cab-odin', '#reloj', '#grafo']) assert.equal(await page.isVisible(id), true, id);
    const sobran = await page.evaluate(() => [...document.querySelectorAll('.celda, .fila-consola, #grafo')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).length);
    assert.equal(sobran, 0);
  });
});

/** Anchos de celular de FORMA §9b.5 (alto 812) y escritorio. */
const ANCHOS = [[320, 812], [375, 812], [390, 812], [430, 812], [1280, 800]];

test('sin desplazamiento horizontal y «Cerrar sesión» de 44 px o más, a 320, 375, 390, 430 y 1280', async () => {
  for (const [ancho, alto] of ANCHOS) {
    await conPagina({ ancho, alto }, async ({ page }) => {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${ancho}: scroll horizontal`);
      const c = await page.locator('.cab-fila button').boundingBox();
      assert.ok(c !== null && c.width >= 44 && c.height >= 44, `${ancho}: ${JSON.stringify(c)}`);
      assert.ok(c.x >= 0 && c.x + c.width <= ancho, `${ancho}: el botón cabe`);
    });
  }
});

/** Umbral del grafo a 375 × 812 (FORMA §9b.6c): la rama y SHARED STATE (ODIN · BANDEJA) completas en pantalla; el resto puede pasar un poco, hasta 1,15 pantallas. */
const FACTOR_GRAFO_MAXIMO = 1.15;

test('el grafo a 375 × 812: hasta la caja ODIN · BANDEJA completa a la vista y el grafo no pasa de 1,15 pantallas', async () => {
  await conPagina({ ancho: 375, alto: 812 }, async ({ page }) => {
    const r = await page.evaluate(() => {
      const caja = (/** @type {string} */ i) => [...document.querySelectorAll('#grafo g.caja')].find((g) => (g.getAttribute('aria-label') ?? '').startsWith(i)).getBoundingClientRect();
      const g = document.querySelector('#grafo').getBoundingClientRect();
      return { top: g.top, bottom: g.bottom, left: g.left, right: g.right, h: window.innerHeight, odin: caja('ODIN'), pi: caja('Fábrica PI') };
    });
    assert.ok(r.top >= 0 && r.left >= 0 && r.right <= 375, JSON.stringify(r));
    assert.ok(r.pi.top >= 0, 'la rama empieza a la vista');
    assert.ok(r.odin.bottom <= r.h, `ODIN · BANDEJA termina en ${r.odin.bottom} (pantalla ${r.h})`);
    assert.ok(r.bottom <= r.h * FACTOR_GRAFO_MAXIMO, `el grafo termina en ${r.bottom}`);
  });
});

test('piso de texto: a 375 × 812 el texto de las cajas se renderiza a 8,5 px o más', async () => {
  const PISO_PX = 8.5;
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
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

test('ningún texto de una caja sale de su rectángulo (textos largos, a 375 y a 1280)', async () => {
  for (const [ancho, alto] of [[375, 812], [1280, 800]]) {
    await conPagina({ ancho, alto, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
      const fuera = await page.evaluate(() => [...document.querySelectorAll('#grafo g.caja')].flatMap((g) => {
        const r = g.querySelector('.borde').getBoundingClientRect();
        return [...g.querySelectorAll('text')].filter((t) => { const b = t.getBoundingClientRect(); return b.width > 0 && (b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5); }).map((t) => g.getAttribute('aria-label') + ' > ' + t.textContent);
      }));
      assert.deepEqual(fuera, [], `${ancho}`);
    });
  }
});

test('130 %: la cabecera, la lista y el panel crecen y no hay desplazamiento horizontal', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto(), sinCsp: true }, async ({ page }) => {
    const medir = () => page.evaluate(() => ({
      cabecera: document.querySelector('.cabecera').getBoundingClientRect().height,
      fila: document.querySelector('.fila-consola').getBoundingClientRect().height,
      pie: parseFloat(getComputedStyle(document.querySelector('#pie-1')).fontSize),
      grafo: document.querySelector('#grafo').getBoundingClientRect().height,
    }));
    const antes = await medir();
    await page.locator('#grafo g.caja').nth(2).click();
    const panelAntes = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#hoja-cuerpo')).fontSize));
    await page.keyboard.press('Escape');
    await page.addStyleTag({ content: 'html{font-size:130%}' });
    const despues = await medir();
    assert.ok(despues.cabecera > antes.cabecera, `cabecera ${antes.cabecera} -> ${despues.cabecera}`);
    assert.ok(despues.fila > antes.fila, `fila ${antes.fila} -> ${despues.fila}`);
    assert.ok(despues.pie > antes.pie, `pie ${antes.pie} -> ${despues.pie}`);
    await page.locator('#grafo g.caja').nth(2).click();
    const panelDespues = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#hoja-cuerpo')).fontSize));
    assert.ok(panelDespues > panelAntes, `panel ${panelAntes} -> ${panelDespues}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin desplazamiento horizontal al 130 %');
  });
});

test('abrir una caja con clic: la hoja es la única activa y lo de atrás queda inerte; Esc la cierra y el foco vuelve a la caja', async () => {
  await conPagina({ ancho: 375, alto: 812 }, async ({ page }) => {
    const cajas = page.locator('#grafo g.caja');
    assert.equal(await page.evaluate(() => document.querySelector('#fondo').inert), false);
    await cajas.nth(2).click();
    assert.equal(await page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta')), true);
    assert.equal(await texto(page, '#hoja-titulo'), 'LÍDER DE FÁBRICA');
    assert.equal(await page.evaluate(() => document.querySelector('#fondo').inert), true, 'el contenido de atrás es inerte (M2)');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta')), false);
    assert.equal(await page.evaluate(() => document.querySelector('#fondo').inert), false);
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Líder de Fábrica')), true);
    await cajas.nth(4).click({ position: { x: 20, y: 8 } });
    assert.equal(await page.evaluate(() => document.querySelectorAll('.hoja.abierta').length), 1);
    assert.equal(await texto(page, '#hoja-titulo'), 'FÁBRICA INV');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Fábrica Inv')), true);
  });
});

test('una línea encendida se abre por el teclado y muestra «de → para · hh:mm · primera línea» y el mensaje completo', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
    const n = await page.evaluate(() => document.querySelectorAll('#grafo .zona.viva').length);
    assert.ok(n >= 1, `${n} líneas encendidas`);
    await page.locator('#grafo .zona.viva').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta')), true);
    assert.match(await texto(page, '#hoja-titulo'), /→/);
    const cuerpo = await texto(page, '#hoja-cuerpo');
    assert.match(cuerpo ?? '', /\d\d:\d\d/);
    const aria = await page.evaluate(() => document.querySelector('#grafo .zona.viva').getAttribute('aria-label'));
    assert.match(aria ?? '', /^Línea encendida: .+ → .+, \d\d:\d\d\. Abrir mensaje\.$/);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta')), false);
  });
});

test('N1 · un click sobre la zona de foco de una línea encendida abre su panel (lector de pantalla); sobre una apagada no abre nada', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
    const abierta = () => page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta'));
    await page.evaluate(() => document.querySelector('#grafo .zona:not(.viva)').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert.equal(await abierta(), false, 'una zona apagada no abre nada');
    await page.evaluate(() => document.querySelector('#grafo .zona.viva').dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert.equal(await abierta(), true);
    assert.match(await texto(page, '#hoja-titulo'), /→/);
  });
});

test('la región aria-live recibe «Mensaje nuevo» solo con un evento nuevo, y con movimiento reducido no hay punto', async () => {
  await conPagina({ ancho: 375, alto: 812, reducido: true, cuerpo: fotoGrafoTexto() }, async ({ page, ctl }) => {
    assert.equal(await texto(page, '#vivo'), '', 'la primera lectura no anuncia nada');
    ctl.cuerpo = fotoGrafoTexto((f) => { f.eventos.unshift({ hora: '10:21', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', repo: null, producto: null, cantidad: null, texto: 'Mensaje de prueba nuevo', detalle: null, herramienta: null, objetivo: null, para_nombre: null }); f.generada = '2026-12-17T10:21-05:00'; });
    await page.clock.runFor(MIN);
    await hastaDom(page, () => (document.querySelector('#vivo')?.textContent ?? '').startsWith('Mensaje nuevo'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('#grafo .punto-msg').length), 0, 'sin punto con movimiento reducido');
  });
});

/** Espera (tiempo real) a que el servidor haya atendido `n` lecturas y la respuesta se haya pintado. @param {any} ctl @param {number} n */
async function hastaLectura(ctl, n) {
  const LIMITE_MS = 4000;
  const PASO_MS = 20;
  const inicio = Date.now();
  while (ctl.lecturas < n && Date.now() - inicio < LIMITE_MS) await new Promise((r) => { setTimeout(r, PASO_MS); });
  assert.ok(ctl.lecturas >= n, `lecturas ${ctl.lecturas}`);
  await new Promise((r) => { setTimeout(r, PASO_MS * 5); });
}

/** @param {any} page */
const parpadeando = async (page) => (await estilo(page, '#cab-punto', 'animation-name')) === 'parpadeo';

test('P5 · el punto de ESTADO parpadea PARPADEO_MS tras el cambio de estado y luego queda fijo', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await parpadeando(page), true);
    await page.clock.runFor(PARPADEO_MS - 1);
    assert.equal(await parpadeando(page), true);
    await page.clock.runFor(1);
    await hastaDom(page, () => !document.querySelector('#cab-punto')?.classList.contains('parpadea'));
    assert.equal(await parpadeando(page), false);
    assert.equal(await estilo(page, '#cab-punto', 'opacity'), '1');
  });
});

test('P5 · con movimiento reducido el punto nunca parpadea', async () => {
  await conPagina({ reducido: true }, async ({ page }) => {
    assert.equal(await parpadeando(page), false);
    assert.equal(await estilo(page, '#cab-punto', 'animation-name'), 'none');
  });
});

test('P5 · una lectura sin cambio de estado no reinicia el parpadeo; un cambio sí', async () => {
  const falla = fotoCon((f) => { f.cabecera.estado_general = 'FALLA'; });
  await conPagina({}, async ({ page, ctl }) => {
    await page.clock.runFor(PARPADEO_MS);
    await hastaDom(page, () => !document.querySelector('#cab-punto')?.classList.contains('parpadea'));
    assert.equal(await parpadeando(page), false);
    // La lectura periódica cae justo al final de cada avance, para que su respuesta no se cruce con el reloj falso.
    await page.clock.runFor(MIN - PARPADEO_MS);
    await hastaLectura(ctl, 2);
    assert.equal(await parpadeando(page), false);
    ctl.cuerpo = falla;
    await page.clock.runFor(MIN);
    await hastaLectura(ctl, 3);
    await hastaDom(page, () => document.querySelector('#cab-estado-texto')?.textContent === 'FALLA');
    assert.equal(await texto(page, '#cab-estado-texto'), 'FALLA');
    assert.equal(await parpadeando(page), true);
  });
});

test('FORMA v0.5 · la consola no atenúa: todas las filas visibles tienen opacity 1', async () => {
  await conPagina({}, async ({ page }) => {
    const opacidades = await page.evaluate(() => [...document.querySelectorAll('.fila-consola:not(.oculto)')].map((e) => getComputedStyle(e).opacity));
    assert.ok(opacidades.length >= 5);
    assert.deepEqual([...new Set(opacidades)], ['1']);
  });
});

test('FORMA v0.5 · foto adelantada: exactamente 5 min sobre el reloj se lee; 1 min más es «No se pudo leer la foto»', async () => {
  const justa = fotoCon((f) => { f.generada = '2026-12-17T10:27-05:00'; });
  const pasada = fotoCon((f) => { f.generada = '2026-12-17T10:28-05:00'; });
  await conPagina({ cuerpo: justa }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
  });
  await conPagina({ cuerpo: pasada }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    assert.equal(await texto(page, '#aviso-error'), 'No se pudo leer la foto. Se reintenta cada minuto.');
  });
});

test('FORMA v0.5 · a11y: estructura semántica, región status, región aria-live y sin botones PAUSA ni REPETIR', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.evaluate(() => document.querySelectorAll('#btn-pausa, #btn-repetir').length), 0);
    assert.equal(await page.evaluate(() => document.querySelectorAll('main header, main footer').length), 0);
    assert.equal(await page.evaluate(() => document.querySelector('[role=status] #aviso-error') !== null), true);
    assert.equal(await page.evaluate(() => document.querySelector('#barra-estado').closest('[role=status], [aria-live]') === null), true, 'la hora de la barra no es región viva (A1)');
    assert.equal(await texto(page, '#estado-vivo'), 'EN VIVO');
    assert.equal(await page.evaluate(() => document.querySelector('h1')?.textContent), 'CONTROL DE OPERACIÓN');
    assert.equal(await page.evaluate(() => document.querySelector('#reloj')?.getAttribute('role')), 'timer');
    assert.equal(await page.evaluate(() => document.querySelector('#mapa')?.getAttribute('aria-label')), 'Mapa del flujo');
    assert.equal(await page.evaluate(() => document.querySelector('#consola')?.getAttribute('aria-label')), 'Consola de eventos');
    assert.equal(await page.evaluate(() => document.querySelector('#vivo')?.getAttribute('aria-live')), 'polite');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('#grafo g.caja')].every((g) => g.getAttribute('role') === 'button' && g.getAttribute('tabindex') === '0' && (g.getAttribute('aria-label') ?? '').endsWith('Abrir detalle.'))), true);
  });
});

/** Foto con más eventos que filas visibles de la consola. @param {number} n */
const fotoConEventos = (n) => fotoCon((f) => {
  f.eventos = Array.from({ length: n }, (_, i) => ({
    hora: `09:${String(i).padStart(2, '0')}`, tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null,
  }));
});
const filasVisibles = (/** @type {any} */ page) => page.evaluate(() => [...document.querySelectorAll('.fila-consola')].filter((e) => e.getClientRects().length > 0).length);
const desborda = (/** @type {any} */ page) => page.evaluate(() => { const l = document.querySelector('#filas'); return l !== null && l.scrollHeight > l.clientHeight; });

test('consola: 20 filas a la vista y «Ver más» muestra el resto; con 20 o menos no hay botón', async () => {
  await conPagina({ cuerpo: fotoConEventos(20) }, async ({ page }) => {
    await page.click('#flujo-boton'); // «Flujo · mensajes» abre plegado
    assert.equal(await filasVisibles(page), 20);
    assert.equal(await page.isVisible('#ver-mas'), false);
  });
  await conPagina({ cuerpo: fotoConEventos(25) }, async ({ page }) => {
    await page.click('#flujo-boton');
    assert.equal(await filasVisibles(page), 20);
    assert.equal(await page.isVisible('#ver-mas'), true);
    await page.click('#ver-mas');
    assert.equal(await filasVisibles(page), 25);
  });
});

test('red caída: fetch abortado da estado-error y SIN DATOS, y se recupera al minuto', async () => {
  let caida = true;
  const antes = async (/** @type {any} */ page) => {
    await page.route('**/foto.json', (/** @type {any} */ r) => (caida ? r.abort() : r.continue()));
  };
  await conPagina({ antes }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
    assert.equal(await texto(page, '#aviso-error'), 'No se pudo leer la foto. Se reintenta cada minuto.');
    assert.equal(await page.isVisible('#aviso-error'), true);
    caida = false;
    await page.clock.runFor(MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-viva'));
    assert.equal(await texto(page, '#cab-estado-texto'), 'NOMINAL');
  });
});

test('viva a vieja con el paso del tiempo: la misma foto pasa a estado-vieja y vuelve con una foto nueva', async () => {
  const MIN_VIEJA = 14;
  await conPagina({}, async ({ page, ctl }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
    await page.clock.runFor(MIN_VIEJA * MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-vieja'));
    assert.equal(await texto(page, '#barra-estado'), 'SIN DATOS DESDE 10:20');
    assert.equal(await estilo(page, '#barra-estado', 'color'), ROJO);
    ctl.cuerpo = fotoCon((f) => { f.generada = '2026-12-17T10:36-05:00'; });
    await page.clock.runFor(MIN);
    await hastaDom(page, () => document.body.classList.contains('estado-viva'));
    assert.equal(await texto(page, '#barra-estado'), 'EN VIVO · foto 10:36');
  });
});

/** Casos de FORMA §2, §4 y §6: [nombre, cambio a la foto, [selector, texto, color?]...]. */
const ESTADOS = [
  ['BANDEJA al día', (/** @type {any} */ f) => { f.cabecera.bandeja_abiertos = 0; }, [['#cab-bandeja', 'al día', VERDE], ['@ODIN', 'Estado: AL DÍA']]],
  ['BANDEJA 1 abierto', (/** @type {any} */ f) => { f.cabecera.bandeja_abiertos = 1; }, [['#cab-bandeja', '1 abierto', AMBAR], ['@ODIN', 'Estado: 1 ABIERTO']]],
  ['GitHub 1 commit', (/** @type {any} */ f) => { f.nodos.github.commits_hoy = 1; }, [['@GitHub', 'Estado: 1 COMMIT HOY']]],
  ['GitHub sin commits', (/** @type {any} */ f) => { f.nodos.github.commits_hoy = 0; }, [['@GitHub', 'Estado: SIN COMMITS HOY']]],
  ['Producción CAÍDO', (/** @type {any} */ f) => { f.nodos.produccion = { estado: 'CAIDO', arriba: 0, total: 4 }; }, [['@Ship', 'Estado: CAÍDO']]],
  ['rol SIN DATO', (/** @type {any} */ f) => { f.nodos.fabrica_pi.estado = 'SIN_DATO'; }, [['@Fábrica PI', 'Estado: SIN DATO']]],
  ['ODIN PENDIENTE 1 a 9', (/** @type {any} */ f) => { f.cabecera.odin_sincronizado = false; f.cabecera.odin_pendientes = '1_9'; }, [['#cab-odin', 'PENDIENTE · 1 a 9', AMBAR]]],
  ['ODIN PENDIENTE 10 o más', (/** @type {any} */ f) => { f.cabecera.odin_sincronizado = false; f.cabecera.odin_pendientes = '10_MAS'; }, [['#cab-odin', 'PENDIENTE · 10 o más', AMBAR]]],
  ['ODIN sin dato', (/** @type {any} */ f) => { f.cabecera.odin_sincronizado = false; f.cabecera.odin_pendientes = '0'; }, [['#cab-odin', 'sin dato', GRIS]]],
  ['ODIN sincronizado sin hora', (/** @type {any} */ f) => { f.cabecera.odin_ultima_sync = null; }, [['#cab-odin', 'SINCRONIZADO', VERDE]]],
  ['consola sin eventos', (/** @type {any} */ f) => { f.eventos = []; }, [['#consola-vacia', 'Sin eventos en las últimas 24 horas.']]],
];

test('estados de FORMA §2, §4 y §6: cada valor sale con su texto y su color exactos', async () => {
  for (const [nombre, cambio, esperados] of ESTADOS) {
    await conPagina({ cuerpo: fotoCon(/** @type {any} */ (cambio)) }, async ({ page }) => {
      assert.deepEqual(await clasesBody(page), ['estado-viva'], nombre);
      for (const [selector, esperado, color] of /** @type {any[]} */ (esperados)) {
        if (selector.startsWith('@')) {
          assert.ok((await caja(page, selector.slice(1)) ?? '').includes(esperado), `${nombre} ${selector}`);
          continue;
        }
        assert.equal(await texto(page, selector), esperado, `${nombre} ${selector}`);
        if (color !== undefined) assert.equal(await estilo(page, selector, 'color'), color, `${nombre} ${selector} color`);
      }
    });
  }
});

test('columna de 520 px como máximo, centrada, a 768 px; a 1280 × 900 (horizontal) ancho completo; a 767 px ocupa el ancho', async () => {
  const COLUMNA_PX = 520;
  await conPagina({ ancho: 768, alto: 900 }, async ({ page }) => {
    const m = await page.evaluate(() => { const b = document.querySelector('.pagina').getBoundingClientRect(); return { ancho: b.width, izq: b.left, der: window.innerWidth - b.right }; });
    assert.ok(m.ancho <= COLUMNA_PX, `768: ${m.ancho}`);
    assert.ok(Math.abs(m.izq - m.der) <= 1, `768: centrada ${m.izq} ${m.der}`);
  });
  await conPagina({ ancho: 1280, alto: 900 }, async ({ page }) => {
    const m = await page.evaluate(() => { const b = document.querySelector('.pagina').getBoundingClientRect(); return { ancho: b.width, ventana: window.innerWidth }; });
    assert.equal(m.ancho, m.ventana, `1280: ancho completo ${m.ancho}`);
  });
  await conPagina({ ancho: 400, alto: 900 }, async ({ page }) => {
    assert.equal(await page.evaluate(() => Math.round(document.querySelector('.pagina').getBoundingClientRect().width)), 400);
  });
});

test('celular 375: foto vieja y error se ven sin desbordar y sin el mapa en el error', async () => {
  const vieja = fotoCon((f) => { f.generada = '2026-12-17T09:46-05:00'; });
  await conPagina({ cuerpo: vieja, ancho: 375, alto: 812 }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-vieja']);
    assert.equal(await texto(page, '#barra-estado'), 'SIN DATOS DESDE 09:46');
    assert.equal(await page.isVisible('#barra-estado'), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await estilo(page, '#grafo g.caja .borde', 'stroke-opacity'), '0.5');
  });
  await conPagina({ estado: 404, cuerpo: '', ancho: 375, alto: 812 }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    assert.equal(await page.isVisible('#aviso-error'), true);
    assert.equal(await page.isVisible('#grafo'), false);
    assert.equal(await page.isVisible('#consola'), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  });
});

test('sin JavaScript: se ve el texto exacto del noscript', async () => {
  await conPagina({ sinJs: true, esperar: false }, async ({ page }) => {
    const visible = await page.evaluate(() => document.body.innerText);
    assert.ok(visible.includes('Esta página necesita JavaScript para leer la foto.'), visible);
    assert.equal(await texto(page, 'noscript p'), 'Esta página necesita JavaScript para leer la foto.');
    assert.equal(await page.isVisible('.aviso-js'), true);
  });
});

test('metas: robots noindex y la CSP del meta siguen en el DOM', async () => {
  await conPagina({}, async ({ page }) => {
    const metas = await page.evaluate(() => ({
      robots: document.querySelector('meta[name="robots"]')?.getAttribute('content'),
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'),
      primero: [...document.head.children].slice(0, 2).map((e) => e.tagName),
    }));
    assert.equal(metas.robots, 'noindex');
    assert.equal(metas.csp, "default-src 'self'; base-uri 'none'; form-action 'self'");
    assert.deepEqual(metas.primero, ['META', 'META']);
  });
});

const MALICIOSO = '<img src=x onerror="window.__xss=1"> "comillas" \'simples\' <script>window.__xss=2</script>';

test('CONTENIDO · texto con etiquetas se ve literal: no crea nodos, no ejecuta nada y la CSP no se toca', async () => {
  const cuerpo = fotoCon((f) => {
    f.eventos[0].texto = MALICIOSO;
    f.eventos[5].detalle = `${MALICIOSO}\nsegunda línea ñ é «x»`;
    f.bandeja[0].titulo = MALICIOSO;
    f.bandeja[0].cuerpo = MALICIOSO;
    f.nodos.lider.ultima_texto = MALICIOSO;
  });
  await conPagina({ cuerpo }, async ({ page, consola }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
    assert.equal(await page.evaluate(() => document.querySelectorAll('img, script[src=""], #filas img, #lista-bandeja img').length), 0);
    assert.equal(await page.evaluate(() => document.querySelectorAll('body img').length), 0);
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).__xss), undefined);
    assert.ok((await filasDeConsola(page))[0][3].includes('<img src=x onerror="window.__xss=1">'));
    assert.ok((await texto(page, '#lista-bandeja')).includes(MALICIOSO));
    assert.ok((await textoGrafo(page)).includes(MALICIOSO) || (await textoGrafo(page)).includes('<img'), 'el texto de la caja del Líder está literal');
    await page.locator('#grafo g.caja').nth(2).click();
    assert.ok((await texto(page, '#hoja-cuerpo') ?? '').includes(MALICIOSO), 'y también en el panel');
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__violaciones), []);
    assert.deepEqual(consola.filter((m) => /Content Security Policy|Refused/.test(m)), []);
  });
});

test('CONTENIDO · una fila se abre con clic y muestra el texto completo (con saltos); solo una abierta; Esc la cierra', async () => {
  const cuerpo = fotoCon((f) => { f.eventos[5].detalle = 'línea uno\nlínea dos <b>x</b>'; }); // el MENSAJE de la BANDEJA (un SESION_MSG ya no lleva texto)
  await conPagina({ cuerpo }, async ({ page }) => {
    await page.click('#flujo-boton'); // «Flujo · mensajes» abre plegado
    const boton = (/** @type {number} */ i) => `#filas > li:nth-child(${i + 1}) > button`;
    assert.equal(await page.getAttribute(boton(5), 'aria-expanded'), 'false');
    await page.click(boton(5));
    assert.equal(await page.getAttribute(boton(5), 'aria-expanded'), 'true');
    const detalle = await page.evaluate(() => { const d = document.querySelector('#filas > li:nth-child(6) > div'); return d === null ? null : [d.textContent, getComputedStyle(d).whiteSpace, getComputedStyle(d).fontFamily.includes('mono') || getComputedStyle(d).fontFamily.includes('Menlo'), d.getClientRects().length > 0]; });
    assert.deepEqual(detalle, ['Revisar el plan de ejemplo\n\nlínea uno\nlínea dos <b>x</b>', 'pre-wrap', true, true]);
    await page.click(boton(1));
    assert.equal(await page.getAttribute(boton(5), 'aria-expanded'), 'false');
    assert.equal(await page.getAttribute(boton(1), 'aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute(boton(1), 'aria-expanded'), 'false');
  });
});

test('CONTENIDO · la fila de una sola línea corta a 140 caracteres con «…»', async () => {
  const cuerpo = fotoCon((f) => { f.eventos[5].texto = 'x'.repeat(300); });
  await conPagina({ cuerpo }, async ({ page }) => {
    const t = (await filasDeConsola(page))[5][3];
    assert.equal(t.length, 2 + 140);
    assert.ok(t.endsWith('…'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('#filas > li:nth-child(6) > button')[0].getClientRects().length), 1);
  });
});

test('CONTENIDO · el panel de una caja con acción muestra «Ahora» y la acción completa; el CEO IDC dice su último ítem', async () => {
  await conPagina({}, async ({ page }) => {
    assert.match(await caja(page, 'CEO IDC') ?? '', /último ítem en BANDEJA: /);
    await page.locator('#grafo g.caja').nth(2).click();
    assert.match(await texto(page, '#hoja-cuerpo') ?? '', /Edit /);
  });
});

test('CONTENIDO · el panel abierto de una caja es una lista de definición dt/dd con el mismo texto visible', async () => {
  await conPagina({}, async ({ page }) => {
    await page.locator('#grafo g.caja').nth(2).click();
    const r = await page.evaluate(() => {
      const dl = document.querySelectorAll('#hoja-cuerpo dl');
      const dt = [...document.querySelectorAll('#hoja-cuerpo dl dt')];
      const dd = [...document.querySelectorAll('#hoja-cuerpo dl dd')];
      return {
        dls: dl.length, dt: dt.length, dd: dd.length,
        pares: dt.every((e) => e.nextElementSibling?.tagName === 'DD' && e.nextElementSibling.nextElementSibling?.tagName !== 'DD'),
        spans: document.querySelectorAll('#hoja-cuerpo span.panel-k, #hoja-cuerpo span.panel-v').length,
        k: dt.map((e) => e.textContent), margenDd: getComputedStyle(dd[0]).marginLeft,
      };
    });
    assert.equal(r.dls, 1);
    assert.ok(r.dt > 0 && r.dt === r.dd, JSON.stringify(r));
    assert.equal(r.pares, true);
    assert.equal(r.spans, 0);
    assert.equal(r.margenDd, '0px');
    assert.match((await texto(page, '#hoja-cuerpo')) ?? '', /Edit /);
  });
});

test('CONTENIDO · lista de mensajes entre sesiones (solo la flecha, hora y SESIÓN, sin texto) y de la BANDEJA con su texto', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.isVisible('#mensajes'), true);
    assert.equal(await texto(page, '#lista-mensajes'), '10:12 · Líder de Fábrica → Fábrica Cerebro · SESIÓN');
    const fila = (await filasDeConsola(page)).find((f) => f.includes('SESIÓN'));
    assert.ok(fila !== undefined && fila.some((c) => c === 'Líder de Fábrica → Fábrica Cerebro'), 'un SESION_MSG sin texto se pinta como flecha en la consola y no se descarta');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('#lista-mensajes .item-texto')].every((e) => e.textContent === '' && e.classList.contains('oculto'))), true);
    assert.equal(await page.isVisible('#bandeja'), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#lista-bandeja > li').length), 2);
  });
});

/** Proveedor de /eventos: abre el flujo con una foto buena y un ping. */
const sseConFoto = (/** @type {string} */ cuerpo) => () => ({
  estado: 200,
  trozos: [`id: 1\nevent: foto\ndata: ${JSON.stringify(JSON.parse(cuerpo))}\n\n`, 'event: ping\ndata: 0\n\n'],
});

test('TIEMPO REAL · con /eventos el pie dice «en tiempo real» y la barra EN VIVO; un minuto sin latido: RECONECTANDO y vuelve la lectura', async () => {
  await conPagina({ eventos: sseConFoto(FOTO) }, async ({ page, ctl }) => {
    await hastaDom(page, () => document.querySelector('#pie-1')?.textContent?.includes('en tiempo real') === true);
    assert.equal(await texto(page, '#barra-estado'), 'EN VIVO · foto 10:20');
    const antes = ctl.lecturas;
    await page.clock.runFor(MIN);
    await hastaLectura(ctl, antes + 1);
    await hastaDom(page, () => document.querySelector('#barra-estado')?.textContent === 'RECONECTANDO · foto 10:20');
    assert.equal(await estilo(page, '#barra-estado', 'color'), AMBAR);
  });
});

test('TIEMPO REAL · sin /eventos (404, como el servidor del PR 1) la página no se rompe y sigue con la lectura cada minuto', async () => {
  await conPagina({}, async ({ page, ctl }) => {
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
    assert.match(await texto(page, '#pie-1'), /se actualiza cada minuto/);
    assert.equal(await texto(page, '#barra-estado'), 'EN VIVO · foto 10:20');
    const antes = ctl.lecturas;
    await page.clock.runFor(MIN);
    await hastaLectura(ctl, antes + 1);
    assert.deepEqual(await clasesBody(page), ['estado-viva']);
  });
});

test('sesión caída · un 401 de la foto lleva a /login y no se pinta como «No se pudo leer la foto»', async () => {
  await conPagina({ estado: 401, cuerpo: 'No autorizado', esperar: false }, async ({ page, peticiones }) => {
    await page.waitForURL(/\/login$/, { timeout: 4000 });
    assert.ok(peticiones.some((u) => new URL(u).pathname === '/login'));
    assert.equal((await page.evaluate(() => document.body.innerText)).includes('No se pudo leer la foto'), false);
  });
});

test('«Cerrar sesión» · botón de 44×44 como mínimo, visible, con foco; al enviarlo va a /login sin violar la CSP', async () => {
  await conPagina({}, async ({ page, consola }) => {
    const boton = page.locator('.cab-fila button');
    assert.equal(await boton.innerText(), 'Cerrar sesión');
    const caja = await boton.boundingBox();
    assert.ok(caja && caja.width >= 44 && caja.height >= 44, JSON.stringify(caja));
    await boton.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.notEqual(await estilo(page, '.cab-fila button:focus-visible', 'outline-style'), 'none');
    await Promise.all([page.waitForURL(/\/login$/, { timeout: 4000 }), boton.click()]);
    assert.deepEqual(consola.filter((l) => /Content Security Policy|Refused/i.test(l)), []);
  });
});

test('A2 · el foco recorre las 19 cajas y después las líneas encendidas; el enlace «Saltar» lleva a la lista', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
    const orden = await page.evaluate(() => [...document.querySelectorAll('#grafo [tabindex="0"]')].map((e) => (e.classList.contains('caja') ? 'caja' : 'zona')));
    const ultimaCaja = orden.lastIndexOf('caja');
    assert.equal(ultimaCaja, 18, 'las 19 cajas primero');
    assert.ok(orden.length > 19 && orden.slice(19).every((x) => x === 'zona'), 'las zonas encendidas después');
    const ys = await page.evaluate(() => [...document.querySelectorAll('#grafo .zona.viva')].map((z) => z.getBoundingClientRect().top));
    assert.deepEqual(ys, [...ys].sort((a, b) => a - b), 'de arriba abajo');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Saltar al contenido', 'M2: el salto va antes que todo');
    for (const id of ['bn-logo', 'bn-inicio', 'bn-operacion', 'bn-mapa']) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.id), id, 'la barra de tableros va después del salto y en su orden');
    }
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Cerrar sesión');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Saltar al flujo de mensajes', 'el enlace va antes del mapa');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'button', 'y después, la primera caja');
    await page.focus('a.saltar[href="#flujo-boton"]');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'flujo-boton', 'el salto lleva al botón del flujo (plegado): ahí queda el foco');
  });
});

test('D1 · en la lista, «De → Para» completo en la línea 1 con la hora a la derecha, y etiqueta y texto en una sola línea (375 y 130 %)', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto(), sinCsp: true }, async ({ page }) => {
    for (const ampliado of [false, true]) {
      if (ampliado) await page.addStyleTag({ content: 'html{font-size:130%}' });
      const m = await page.evaluate(() => [...document.querySelectorAll('.fila-consola')].filter((li) => /→/.test(li.querySelector('.frase').textContent) && li.querySelector('.frase').textContent.length <= 40).slice(0, 4).map((li) => {
        const [hora, etiqueta, frase, texto] = [...li.querySelectorAll('button > span')].map((e) => e.getBoundingClientRect());
        const f = li.querySelector('.frase');
        return { frase: f.textContent, recortada: f.scrollHeight > f.clientHeight + 1, aLaDerecha: hora.left >= frase.right - 1, misma: texto.width === 0 || Math.abs(etiqueta.top - texto.top) < 6 };
      }));
      assert.ok(m.length >= 3, `${m.length} filas «De → Para»`);
      for (const f of m) {
        assert.equal(f.recortada, false, `${ampliado ? '130 % ' : ''}«${f.frase}» pierde texto`);
        assert.equal(f.aLaDerecha, true, `${f.frase}: la hora no está a la derecha`);
        assert.equal(f.misma, true, `${f.frase}: etiqueta y texto en líneas distintas`);
      }
    }
  });
});

test('DECIDE y DESPLIEGUE nuevos animan un punto: violeta hacia MISIÓN y uno por el tramo de GitHub a Producción; lo ya visto, no', async () => {
  const nuevo = { de: 'lider', para: 'ceo_idc', fecha: '17-12 10:21', titulo: 'Decisión nueva de ejemplo · DECIDE DIRECCION', cuerpo: '' };
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page, ctl }) => {
    await page.evaluate(() => {
      /** @type {any} */ (window).__puntos = [];
      new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains('punto-msg')) /** @type {any} */ (window).__puntos.push([...n.classList].join(' ')); })
        .observe(document.querySelector('#grafo'), { childList: true });
    });
    ctl.cuerpo = fotoGrafoTexto((f) => { f.bandeja.unshift(nuevo); f.generada = '2026-12-17T10:21-05:00'; });
    await page.clock.runFor(MIN);
    await hastaDom(page, () => /** @type {any} */ (window).__puntos.length >= 1);
    assert.ok((await page.evaluate(() => /** @type {any} */ (window).__puntos)).some((c) => c.split(' ').includes('dec')), 'punto violeta');
    ctl.cuerpo = fotoGrafoTexto((f) => { f.bandeja.unshift(nuevo); f.generada = '2026-12-17T10:22-05:00'; });
    await page.clock.runFor(MIN);
    const total = await page.evaluate(() => /** @type {any} */ (window).__puntos.length);
    assert.equal(total, 1, 'el ítem ya visto no vuelve a animar');
  });
});

/** Puntos de la primera línea encendida en pantalla, con si caen dentro de alguna caja. */
const PUNTOS_DE_LINEA = () => {
  const toque = document.querySelector('#grafo .toque-linea.viva');
  const m = toque.getScreenCTM();
  const cajas = [...document.querySelectorAll('#grafo g.caja')].map((g) => g.querySelector('.borde').getBoundingClientRect());
  const largo = toque.getTotalLength();
  const fuera = (/** @type {number} */ x, /** @type {number} */ y) => !cajas.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1);
  const dentro = (/** @type {number} */ x, /** @type {number} */ y) => cajas.some((r) => x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1);
  const salida = { sobreCaja: null, libre: null };
  for (let d = 0; d <= largo; d += 1) {
    const p = toque.getPointAtLength(d);
    const x = m.a * p.x + m.e;
    const y = m.d * p.y + m.f;
    if (y < 0 || y > window.innerHeight) continue;
    if (salida.libre === null && fuera(x, y) && document.elementFromPoint(x, y)?.classList.contains('toque-linea')) salida.libre = { x, y };
  }
  // Los extremos de la línea tocan el borde de una caja: unos pocos px hacia dentro de la caja, el trazo de toque (44 px) la cubre.
  const DIRECCIONES = [[0, 4], [0, -4], [4, 0], [-4, 0], [4, 4], [-4, -4], [4, -4], [-4, 4]];
  for (const d of [0, largo]) {
    const p = toque.getPointAtLength(d);
    for (const [dx, dy] of DIRECCIONES) {
      const x = m.a * p.x + m.e + dx;
      const y = m.d * p.y + m.f + dy;
      if (salida.sobreCaja === null && y > 0 && y < window.innerHeight && dentro(x, y)) salida.sobreCaja = { x, y };
    }
  }
  return salida;
};

test('toque (375 × 812, táctil) · un toque donde una línea encendida pasa por encima de una caja abre la CAJA; fuera de las cajas, la LÍNEA', async () => {
  await conPagina({ ancho: 375, alto: 812, tactil: true, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
    const { sobreCaja, libre } = await page.evaluate(PUNTOS_DE_LINEA);
    assert.ok(libre !== null, 'hay un punto libre de la línea');
    assert.ok(sobreCaja !== null, 'hay un punto de la línea encendida sobre una caja');
    await page.touchscreen.tap(libre.x, libre.y);
    assert.match(await texto(page, '#hoja-titulo') ?? '', /→/, 'abre la línea');
    await page.keyboard.press('Escape');
    await page.touchscreen.tap(sobreCaja.x, sobreCaja.y);
    assert.equal(await page.evaluate(() => document.querySelector('#hoja').classList.contains('abierta')), true);
    assert.doesNotMatch(await texto(page, '#hoja-titulo') ?? '', /→/, 'abre la caja, no la línea');
  });
});

test('toque · las zonas de foco no capturan toques (pointer-events none)', async () => {
  await conPagina({ ancho: 375, alto: 812, cuerpo: fotoGrafoTexto() }, async ({ page }) => {
    const r = await page.evaluate(() => [...document.querySelectorAll('#grafo .zona')].map((z) => getComputedStyle(z).pointerEvents));
    assert.ok(r.length === 22 && r.every((v) => v === 'none'), r.join());
  });
});
