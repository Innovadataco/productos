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
import { MS_MINUTO } from '../../../sitio/app/hora.mjs';
import { PARPADEO_MS } from '../../../sitio/app/ciclo.mjs';
import { abrirNavegador, abrirPagina, reposo, texto, estilo, clasesBody, crearProveedor, hastaDom, AHORA_MS } from './navegador.mjs';

const FOTO = readFileSync(new URL('../foto-pagina.ficticio.json', import.meta.url), 'utf8');
const MARCA = 'MARCA-ZZ9-NO-DEBE-SALIR';
const MIN = MS_MINUTO;
/** Todo lo que la página pide al cargar: documento, estilos, sus módulos, los 4 del esquema, la foto y `eventos`; nada más (sin favicon ni terceros). */
const PETICIONES_ESPERADAS = Object.freeze([
  '/', '/estilos/pagina.css', '/app/principal.mjs', '/esquema/validar.mjs', '/esquema/esquema.mjs', '/esquema/json-estricto.mjs', '/esquema/delta.mjs',
  '/app/ciclo.mjs', '/app/foto.mjs', '/app/hora.mjs', '/app/vista.mjs', '/app/pintar.mjs', '/app/textos.mjs', '/app/mapa.mjs',
  '/app/conexion.mjs', '/app/sse.mjs', '/app/barra.mjs', '/app/consola.mjs', '/app/util.mjs', '/foto.json', '/eventos',
].sort());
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
  const servidor = await iniciarServidor({ foto: ctl.proveedor, ...(eventos ? { eventos } : {}), ...(vista.raiz ? { raiz: vista.raiz } : {}) });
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

/** @param {any} page @param {string} id */
const nodo = async (page, id) => [await texto(page, `#nodo-${id}-nombre`), await texto(page, `#nodo-${id}-estado`)];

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
    assert.equal(await texto(page, '#pie-1'), 'Solo lectura · se actualiza cada 5 minutos · última foto 17-12 10:20 · Cerebro IDC [009]');
    assert.equal(await page.locator('#pie-2').count(), 0);
    assert.equal((await page.evaluate(() => document.body.innerText)).includes('no muestra el texto'), false);
  });
});

test('C6a · los 12 nodos con su nombre y su línea de estado', async () => {
  await conPagina({}, async ({ page }) => {
    const esperado = [
      ['direccion', 'Dirección', 'DECIDE'], ['ceo_idc', 'CEO IDC', 'ESPERANDO'], ['bandeja', 'ODIN · BANDEJA', '2 ABIERTOS'],
      ['lider', 'Líder de Fábrica', 'TRABAJANDO'], ['fabrica_pi', 'Fábrica PI', 'EN PAUSA'], ['desarrollo_pi', 'Desarrollo PI', 'EN PAUSA'],
      ['github', 'GitHub', '12 COMMITS HOY'], ['fabrica_inv', 'Fábrica Inv', 'ACTIVO'], ['desarrollo_inv', 'Desarrollo Inv', 'TRABAJANDO'],
      ['produccion', 'Producción', 'SANO · 4/4 PRODUCTOS'], ['fabrica_cerebro', 'Fábrica Cerebro', 'ACTIVO'], ['desarrollo_cerebro', 'Desarrollo Cerebro', 'TRABAJANDO'],
    ];
    for (const [id, nombre, linea] of esperado) assert.deepEqual(await nodo(page, id), [nombre, linea], id);
    assert.equal(await estilo(page, '#nodo-lider-estado', 'color'), CIAN);
    assert.equal(await estilo(page, '#nodo-fabrica_pi-nombre', 'color'), 'rgb(139, 153, 173)');
    assert.equal(await estilo(page, '#nodo-lider-nombre', 'color'), 'rgb(255, 255, 255)');
  });
});

/** Filas de la consola: [hora, etiqueta, frase, texto] de cada una. @param {any} page */
const filasDeConsola = (page) => page.evaluate(() => [...document.querySelectorAll('#filas > li')].map((li) => [...li.querySelectorAll('button > span')].map((e) => e.textContent)));

test('C6a · consola con las 7 filas de la foto ficticia (con los tipos nuevos); texto fijo visible', async () => {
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
    ]);
    const visible = await page.evaluate(() => document.body.innerText);
    for (const fijo of ['IDC · CEREBRO', 'CONTROL DE OPERACIÓN', 'BOGOTÁ', 'ESTADO', 'BANDEJA', 'ODIN', 'TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN PAUSA', 'PAUSA', 'REPETIR 24 H']) {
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

test('C6c · foto de 16 min: SIN DATOS en cabecera y barra, en rojo; fondos y bordes de nodos al 50 % y el texto igual', async () => {
  const vieja = fotoCon((f) => { f.generada = '2026-12-17T10:06-05:00'; });
  await conPagina({ cuerpo: vieja }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-vieja']);
    assert.equal(await texto(page, '#cab-estado-texto'), 'SIN DATOS');
    assert.equal(await estilo(page, '#cab-estado', 'color'), ROJO);
    assert.equal(await texto(page, '#barra-estado'), 'SIN DATOS DESDE 10:06');
    assert.equal(await estilo(page, '#barra-estado', 'color'), ROJO);
    assert.equal(await estilo(page, '#lienzo', 'opacity'), '1');
    assert.equal(await estilo(page, '#nodo-lider', 'background-color'), 'rgba(15, 21, 32, 0.5)');
    assert.equal(await estilo(page, '#nodo-lider', 'border-top-color'), 'rgba(36, 48, 68, 0.5)');
    assert.equal(await estilo(page, '#nodo-lider', 'opacity'), '1');
    assert.equal(await estilo(page, '#nodo-lider-nombre', 'color'), 'rgb(255, 255, 255)');
    assert.equal(await estilo(page, '#nodo-lider-estado', 'color'), CIAN);
    assert.equal(await texto(page, '#nodo-lider-estado'), 'TRABAJANDO');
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
    assert.equal(await p.page.isVisible('#lienzo'), false);
    assert.equal(await p.page.isVisible('#consola'), false);
    assert.equal(await p.page.isVisible('#pie-1'), false);
    assert.equal(await texto(p.page, '#cab-estado-texto'), 'SIN DATOS');
    for (const id of ['#cab-bandeja', '#cab-odin', '#barra-estado', '#nodo-lider-estado']) assert.equal(await texto(p.page, id), '', id);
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
    for (const id of ['#cab-bandeja', '#cab-odin', '#barra-estado', '#nodo-lider-estado', '#nodo-github-estado', '#pie-1']) {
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

test('C9 · celular 375 × 812: cabecera, lista de 12 nodos y consola de 5, sin botones ni desplazamiento horizontal', async () => {
  await conPagina({ ancho: 375, alto: 812 }, async ({ page }) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll('#btn-pausa, #btn-repetir, #lineas').length), 3);
    assert.equal(await page.isVisible('#btn-pausa'), false);
    assert.equal(await page.isVisible('#btn-repetir'), false);
    assert.equal(await page.isVisible('#lineas'), false);
    const orden = await page.evaluate(() => [...document.querySelectorAll('.nodo')].filter((e) => e.getClientRects().length > 0).map((e) => e.id));
    assert.deepEqual(orden, [
      'nodo-direccion', 'nodo-ceo_idc', 'nodo-bandeja', 'nodo-lider', 'nodo-fabrica_pi', 'nodo-desarrollo_pi',
      'nodo-github', 'nodo-fabrica_inv', 'nodo-desarrollo_inv', 'nodo-produccion', 'nodo-fabrica_cerebro', 'nodo-desarrollo_cerebro',
    ]);
    const filas = await page.evaluate(() => [...document.querySelectorAll('.fila-consola')].filter((e) => e.getClientRects().length > 0).length);
    assert.equal(filas, 5);
    for (const id of ['#cab-estado', '#cab-bandeja', '#cab-odin', '#reloj', '#pie-1']) assert.equal(await page.isVisible(id), true, id);
    const sobran = await page.evaluate(() => [...document.querySelectorAll('.nodo, .celda, .fila-consola')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5).length);
    assert.equal(sobran, 0);
  });
});

test('escritorio: los nombres y líneas de estado caben dentro de los 168 px del nodo', async () => {
  await conPagina({}, async ({ page }) => {
    const medidas = await page.evaluate(() => [...document.querySelectorAll('.nodo')].map((n) => {
      const caja = n.getBoundingClientRect();
      const hijos = [...n.querySelectorAll('.nombre, .linea-estado')].map((e) => e.scrollWidth - e.clientWidth);
      return { id: n.id, ancho: caja.width, alto: caja.height, desborde: Math.max(...hijos) };
    }));
    assert.equal(medidas.length, 12);
    for (const m of medidas) {
      assert.equal(m.ancho, 168, m.id);
      assert.equal(m.alto, 64, m.id);
      assert.ok(m.desborde <= 0, `${m.id} desborda ${m.desborde}`);
    }
  });
});

test('escritorio: nodos en las celdas de FORMA §4 (posición dentro del lienzo)', async () => {
  await conPagina({}, async ({ page }) => {
    const pos = await page.evaluate(() => {
      const lienzo = document.querySelector('#lienzo')?.getBoundingClientRect();
      return Object.fromEntries([...document.querySelectorAll('.nodo')].map((n) => {
        const c = n.getBoundingClientRect();
        return [n.id, [Math.round(c.left - (lienzo?.left ?? 0)), Math.round(c.top - (lienzo?.top ?? 0))]];
      }));
    });
    assert.deepEqual(pos['nodo-lider'], [466, 168]);
    assert.deepEqual(pos['nodo-direccion'], [26, 28]);
    assert.deepEqual(pos['nodo-desarrollo_cerebro'], [906, 448]);
    assert.deepEqual(pos['nodo-github'], [246, 308]);
  });
});

test('peor caso de texto: DEGRADADO 3/4, 99 abiertos y 999 commits caben en el nodo sin desbordar', async () => {
  const peor = fotoCon((f) => {
    f.cabecera.bandeja_abiertos = 99;
    f.nodos.github.commits_hoy = 999;
    f.nodos.produccion = { estado: 'DEGRADADO', arriba: 3, total: 4 };
  });
  await conPagina({ cuerpo: peor }, async ({ page }) => {
    assert.equal(await texto(page, '#nodo-produccion-estado'), 'DEGRADADO · 3/4 PRODUCTOS');
    const medidas = await page.evaluate(() => [...document.querySelectorAll('.nodo')].map((n) => ({
      id: n.id, ancho: n.scrollWidth - n.clientWidth, alto: n.scrollHeight - n.clientHeight,
      hijos: Math.max(...[...n.querySelectorAll('.nombre, .linea-estado')].map((e) => e.scrollWidth - e.clientWidth)),
    })));
    for (const m of medidas) assert.ok(m.ancho <= 0 && m.alto <= 0 && m.hijos <= 0, JSON.stringify(m));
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

test('FORMA v0.5 · el «●» lo dibuja el CSS: no está en el texto y sí en el contenido generado', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await texto(page, '#nodo-lider-estado'), 'TRABAJANDO');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#nodo-lider-estado'), '::before').content), '"● " / ""');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#nodo-lider-estado'), '::before').color), CIAN);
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

test('FORMA v0.5 · nombre largo: el nodo crece y el nombre se parte sin recortarse', async () => {
  await conPagina({}, async ({ page }) => {
    const m = await page.evaluate(() => {
      const n = /** @type {HTMLElement} */ (document.querySelector('#nodo-lider'));
      const nombre = /** @type {HTMLElement} */ (document.querySelector('#nodo-lider-nombre'));
      nombre.textContent = 'Un nombre muy largo que debe partirse en varias líneas dentro del nodo';
      return { alto: n.getBoundingClientRect().height, scroll: n.scrollHeight - n.clientHeight, overflow: getComputedStyle(nombre).overflow, ws: getComputedStyle(nombre).whiteSpace };
    });
    assert.ok(m.alto > 64);
    assert.ok(m.scroll <= 0);
    assert.equal(m.overflow, 'visible');
    assert.equal(m.ws, 'normal');
  });
});

test('FORMA v0.5 · a11y: botones deshabilitados, estructura semántica y región status', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.evaluate(() => document.querySelectorAll('#btn-pausa, #btn-repetir').length), 2);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('#btn-pausa, #btn-repetir')].every((b) => /** @type {HTMLButtonElement} */ (b).disabled)), true);
    assert.equal(await page.evaluate(() => document.querySelectorAll('main header, main footer').length), 0);
    assert.equal(await page.evaluate(() => document.querySelector('[role=status] #barra-estado') !== null), true);
    assert.equal(await page.evaluate(() => document.querySelector('h1')?.textContent), 'CONTROL DE OPERACIÓN');
    assert.equal(await page.evaluate(() => document.querySelector('#reloj')?.getAttribute('role')), 'timer');
    assert.equal(await page.evaluate(() => document.querySelector('#mapa')?.getAttribute('aria-label')), 'Mapa del flujo');
    assert.equal(await page.evaluate(() => document.querySelector('#consola')?.getAttribute('aria-label')), 'Consola de eventos');
  });
});

/** Foto con más eventos que filas visibles de la consola. @param {number} n */
const fotoConEventos = (n) => fotoCon((f) => {
  f.eventos = Array.from({ length: n }, (_, i) => ({
    hora: `10:0${i}`, tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, texto: null, detalle: null,
  }));
});
const filasVisibles = (/** @type {any} */ page) => page.evaluate(() => [...document.querySelectorAll('.fila-consola')].filter((e) => e.getClientRects().length > 0).length);
const desborda = (/** @type {any} */ page) => page.evaluate(() => { const l = document.querySelector('#filas'); return l !== null && l.scrollHeight > l.clientHeight; });

test('consola: con 8 eventos caben sin desplazar; con 9 hay 9 filas, 8 a la vista y el resto se desplaza; en celular se ven 5', async () => {
  await conPagina({ cuerpo: fotoConEventos(8) }, async ({ page }) => {
    assert.equal(await filasVisibles(page), 8);
    assert.equal(await desborda(page), false);
  });
  await conPagina({ cuerpo: fotoConEventos(9) }, async ({ page }) => {
    assert.equal(await filasVisibles(page), 9);
    assert.equal(await desborda(page), true);
  });
  await conPagina({ cuerpo: fotoConEventos(9), ancho: 375, alto: 812 }, async ({ page }) => {
    assert.equal(await filasVisibles(page), 5);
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
  ['BANDEJA al día', (/** @type {any} */ f) => { f.cabecera.bandeja_abiertos = 0; }, [['#cab-bandeja', 'al día', VERDE], ['#nodo-bandeja-estado', 'AL DÍA', VERDE]]],
  ['BANDEJA 1 abierto', (/** @type {any} */ f) => { f.cabecera.bandeja_abiertos = 1; }, [['#cab-bandeja', '1 abierto', AMBAR], ['#nodo-bandeja-estado', '1 ABIERTO', AMBAR]]],
  ['GitHub 1 commit', (/** @type {any} */ f) => { f.nodos.github.commits_hoy = 1; }, [['#nodo-github-estado', '1 COMMIT HOY', VERDE]]],
  ['GitHub sin commits', (/** @type {any} */ f) => { f.nodos.github.commits_hoy = 0; }, [['#nodo-github-estado', 'SIN COMMITS HOY', GRIS]]],
  ['Producción CAÍDO', (/** @type {any} */ f) => { f.nodos.produccion = { estado: 'CAIDO', arriba: 0, total: 4 }; }, [['#nodo-produccion-estado', 'CAÍDO', ROJO]]],
  ['rol SIN DATO', (/** @type {any} */ f) => { f.nodos.fabrica_pi.estado = 'SIN_DATO'; }, [['#nodo-fabrica_pi-estado', 'SIN DATO', GRIS]]],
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
        assert.equal(await texto(page, selector), esperado, `${nombre} ${selector}`);
        if (color !== undefined) assert.equal(await estilo(page, selector, 'color'), color, `${nombre} ${selector} color`);
      }
    });
  }
});

test('celular: 767 px ya es lista y 768 px es el mapa de escritorio', async () => {
  const BORDE_CELULAR = 767;
  const BORDE_ESCRITORIO = 768;
  await conPagina({ ancho: BORDE_CELULAR, alto: 900 }, async ({ page }) => {
    assert.equal(await page.isVisible('#lineas'), false);
    assert.equal(await page.isVisible('#btn-pausa'), false);
    assert.equal(await estilo(page, '.nodo', 'position'), 'static');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  });
  await conPagina({ ancho: BORDE_ESCRITORIO, alto: 900 }, async ({ page }) => {
    assert.equal(await page.isVisible('#lineas'), true);
    assert.equal(await page.isVisible('#btn-pausa'), true);
    assert.equal(await estilo(page, '.nodo', 'position'), 'absolute');
  });
});

test('celular 375: foto vieja y error se ven sin desbordar y sin el mapa en el error', async () => {
  const vieja = fotoCon((f) => { f.generada = '2026-12-17T09:46-05:00'; });
  await conPagina({ cuerpo: vieja, ancho: 375, alto: 812 }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-vieja']);
    assert.equal(await texto(page, '#barra-estado'), 'SIN DATOS DESDE 09:46');
    assert.equal(await page.isVisible('#barra-estado'), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    assert.equal(await estilo(page, '#nodo-lider', 'background-color'), 'rgba(15, 21, 32, 0.5)');
  });
  await conPagina({ estado: 404, cuerpo: '', ancho: 375, alto: 812 }, async ({ page }) => {
    assert.deepEqual(await clasesBody(page), ['estado-error']);
    assert.equal(await page.isVisible('#aviso-error'), true);
    assert.equal(await page.isVisible('#nodo-lider'), false);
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

/** Márgenes izquierdo y derecho del lienzo dentro del interior del panel del mapa. @param {any} page */
const margenesLienzo = (page) => page.evaluate(() => {
  const mapa = /** @type {HTMLElement} */ (document.querySelector('#mapa'));
  const l = /** @type {HTMLElement} */ (document.querySelector('#lienzo')).getBoundingClientRect();
  const m = mapa.getBoundingClientRect();
  const izq = l.left - (m.left + mapa.clientLeft);
  const der = (m.left + mapa.clientLeft + mapa.clientWidth) - l.right;
  return { izq, der, ancho: l.width, alto: l.height, desplazable: mapa.scrollWidth > mapa.clientWidth };
});

test('mapa: a 1280 y a 1440 px el lienzo queda centrado en el panel (márgenes iguales ±1 px) y mide lo de la FORMA', async () => {
  const TOLERANCIA_PX = 1;
  for (const ancho of [1280, 1440]) {
    await conPagina({ ancho, alto: 900 }, async ({ page }) => {
      const m = await margenesLienzo(page);
      assert.ok(m.izq > TOLERANCIA_PX, `${ancho} izq ${m.izq}`);
      assert.ok(Math.abs(m.izq - m.der) <= TOLERANCIA_PX, `${ancho} izq ${m.izq} der ${m.der}`);
      assert.equal(m.ancho, 1090);
      assert.equal(m.alto, 528);
      assert.equal(m.desplazable, false);
    });
  }
});

test('mapa: a 1024 px sigue el desplazamiento horizontal y el lienzo arranca en el borde izquierdo', async () => {
  await conPagina({ ancho: 1024, alto: 900 }, async ({ page }) => {
    const m = await margenesLienzo(page);
    assert.equal(m.desplazable, true);
    assert.ok(Math.abs(m.izq) <= 1, `izq ${m.izq}`);
    assert.equal(m.ancho, 1090);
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
    f.eventos[2].detalle = `${MALICIOSO}\nsegunda línea ñ é «x»`;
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
    assert.equal(await texto(page, '#nodo-lider-panel'), `10:19 · ${MALICIOSO}`);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__violaciones), []);
    assert.deepEqual(consola.filter((m) => /Content Security Policy|Refused/.test(m)), []);
  });
});

test('CONTENIDO · una fila se abre con clic y muestra el texto completo (con saltos); solo una abierta; Esc la cierra', async () => {
  const cuerpo = fotoCon((f) => { f.eventos[2].detalle = 'línea uno\nlínea dos <b>x</b>'; });
  await conPagina({ cuerpo }, async ({ page }) => {
    const boton = (/** @type {number} */ i) => `#filas > li:nth-child(${i + 1}) > button`;
    assert.equal(await page.getAttribute(boton(2), 'aria-expanded'), 'false');
    await page.click(boton(2));
    assert.equal(await page.getAttribute(boton(2), 'aria-expanded'), 'true');
    const detalle = await page.evaluate(() => { const d = document.querySelector('#filas > li:nth-child(3) > div'); return d === null ? null : [d.textContent, getComputedStyle(d).whiteSpace, getComputedStyle(d).fontFamily.includes('mono') || getComputedStyle(d).fontFamily.includes('Menlo'), d.getClientRects().length > 0]; });
    assert.deepEqual(detalle, ['línea uno\nlínea dos <b>x</b>', 'pre-wrap', true, true]);
    await page.click(boton(1));
    assert.equal(await page.getAttribute(boton(2), 'aria-expanded'), 'false');
    assert.equal(await page.getAttribute(boton(1), 'aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.getAttribute(boton(1), 'aria-expanded'), 'false');
  });
});

test('CONTENIDO · la fila de una sola línea corta a 140 caracteres con «…»', async () => {
  const cuerpo = fotoCon((f) => { f.eventos[2].texto = 'x'.repeat(300); });
  await conPagina({ cuerpo }, async ({ page }) => {
    const t = (await filasDeConsola(page))[2][3];
    assert.equal(t.length, 2 + 140);
    assert.ok(t.endsWith('…'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('#filas > li:nth-child(3) > button')[0].getClientRects().length), 1);
  });
});

test('CONTENIDO · panel de la última acción de un rol: aparece al recibir el foco y no existe sin acción', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.isVisible('#nodo-lider-panel'), false);
    await page.focus('#nodo-lider');
    assert.equal(await page.isVisible('#nodo-lider-panel'), true);
    assert.match(await texto(page, '#nodo-lider-panel'), /^10:19 · Edit /);
    assert.equal(await page.evaluate(() => document.querySelector('#nodo-ceo_idc')?.hasAttribute('tabindex')), false);
    assert.equal(await page.isVisible('#nodo-ceo_idc-panel'), false);
  });
});

test('CONTENIDO · listas de mensajes entre sesiones y de la BANDEJA con su texto', async () => {
  await conPagina({}, async ({ page }) => {
    assert.equal(await page.isVisible('#mensajes'), true);
    assert.match(await texto(page, '#lista-mensajes'), /^10:12 · Líder de Fábrica → Fábrica Cerebro/);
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
    assert.match(await texto(page, '#pie-1'), /se actualiza cada 5 minutos/);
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
    const boton = page.locator('.cerrar-sesion button');
    assert.equal(await boton.innerText(), 'Cerrar sesión');
    const caja = await boton.boundingBox();
    assert.ok(caja && caja.width >= 44 && caja.height >= 44, JSON.stringify(caja));
    await boton.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    assert.notEqual(await estilo(page, '.cerrar-sesion button:focus-visible', 'outline-style'), 'none');
    await Promise.all([page.waitForURL(/\/login$/, { timeout: 4000 }), boton.click()]);
    assert.deepEqual(consola.filter((l) => /Content Security Policy|Refused/i.test(l)), []);
  });
});
