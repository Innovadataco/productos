// @ts-check
/**
 * e2e del Home: Chromium real contra el servidor de prueba, que sirve `home.html` en `/` y datos inventados.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/home.e2e.mjs`.
 * El reloj de la pagina esta detenido: el paso del tiempo se da a mano con `page.clock.runFor`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { INTERVALO_MS } from '../../../sitio/app/monitor-ciclo.mjs';
import { abrirNavegador } from './navegador.mjs';
import {
  MIN_MS, ANCHO_APAISADO, ALTO_APAISADO, ANCHO_VERTICAL, ALTO_VERTICAL, PETICIONES_DEL_HOME, ESPERA_MS,
  bogota, jsonCon, sembrarUltimo, conTableros, rutasPedidas, hastaHomeListo, asentar, medirPagina,
} from './tableros-apoyo.mjs';

const NOMBRE_DUENO = ['Je', 'lk'].join('');
const PROHIBIDOS = new RegExp(`${NOMBRE_DUENO}|alertas|sin login`, 'i');
const HORAS_DEL_SALUDO = Object.freeze([
  ['00:00', 'Buenas noches, Dirección.'], ['04:59', 'Buenas noches, Dirección.'], ['05:00', 'Buenos días, Dirección.'], ['11:59', 'Buenos días, Dirección.'],
  ['12:00', 'Buenas tardes, Dirección.'], ['18:59', 'Buenas tardes, Dirección.'], ['19:00', 'Buenas noches, Dirección.'], ['23:59', 'Buenas noches, Dirección.'],
]);
const PROHIBIDOS_EN_HTML = new RegExp(`${NOMBRE_DUENO}|alertas|sin login`, 'i');
const TEXTO_SIN_DATO = 'sin dato';

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** @param {any} page @param {string} id @returns {Promise<string>} */
const textoDe = (page, id) => page.evaluate((/** @type {string} */ i) => document.getElementById(i)?.textContent ?? '', id);

/**
 * Como `hastaHomeListo`, pero para un monitor con DECIDE «sin dato» (aquella espera la cifra de DECIDE): espera a que llegue
 * «trabajando» (2 en el fixture) y a que la barra haya pintado su estado. @param {any} page
 */
const hastaTrabajandoListo = (page) => page.waitForFunction(
  () => document.getElementById('home-c-trabajando')?.textContent === '2' && (document.querySelector('#bn-vivo')?.textContent ?? '') !== '',
  null,
  { timeout: ESPERA_MS },
);

/** Las cuatro filas del Home como `[codigo, titulo, estado]`. @param {any} page @returns {Promise<string[][]>} */
const filasDe = (page) => page.evaluate(() => [...document.querySelectorAll('#home-proyectos > li')].map((li) => [...li.children].map((s) => s.textContent ?? '')));

/** Cuatro proyectos, uno por estado, y el resto cerrados: prueba el orden EN_CURSO, ESPERA, EN_PAUSA, CERRADO. @param {any} o */
function unoPorEstado(o) {
  const estados = ['EN_CURSO', 'ESPERA', 'EN_PAUSA'];
  o.proyectos = o.proyectos.map((/** @type {any} */ p, /** @type {number} */ i) => ({ ...p, estado: estados[i] ?? 'CERRADO' }));
}

test('con el monitor de ejemplo: «/» es el Home con saludo, fecha, cifras, 4 filas EN_CURSO y conteos 4/2/3/1', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    const respuesta = await ir('/');
    assert.equal(respuesta.status(), 200);
    assert.equal(new URL(page.url()).pathname, '/');
    await hastaHomeListo(page);
    assert.equal(await page.title(), 'Cerebro IDC · Inicio');
    assert.equal(await textoDe(page, 'home-saludo'), 'Buenos días, Dirección.');
    assert.equal(await textoDe(page, 'home-fecha'), 'JUEVES 17 DE DICIEMBRE · 10:22');
    assert.equal(await textoDe(page, 'home-c-decide'), '1');
    assert.equal(await textoDe(page, 'home-c-trabajando'), '2');
    assert.equal(await textoDe(page, 'home-op-trabajando'), '2');
    assert.equal(await textoDe(page, 'home-op-decide'), '1');
    assert.deepEqual(await filasDe(page), [
      ['[008]', 'Inversiones', 'EN CURSO'], ['[009]', 'Cerebro IDC', 'EN CURSO'], ['—', 'Estudio de ejemplo 2', 'EN CURSO'], ['—', 'Ahorro', 'EN CURSO'],
    ]);
    assert.deepEqual(
      await Promise.all(['en-curso', 'espera', 'en-pausa', 'cerrado'].map((e) => textoDe(page, `home-n-${e}`))),
      ['4', '2', '3', '1'],
    );
    assert.equal(await page.getAttribute('.hm-tarjeta-titulo a >> nth=0', 'href'), 'index.html');
    assert.equal(await page.getAttribute('.hm-tarjeta-titulo a >> nth=1', 'href'), 'monitor.html');
  });
});

test('las 4 filas salen en el orden EN_CURSO, ESPERA, EN_PAUSA, CERRADO cuando hay uno de cada estado', async () => {
  await conTableros(navegador, { monitor: jsonCon(unoPorEstado) }, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    const filas = await filasDe(page);
    assert.deepEqual(filas.map((f) => f[2]), ['EN CURSO', 'ESPERA', 'EN PAUSA', 'CERRADO']);
    assert.deepEqual(filas.map((f) => f[0]), ['[002]', '[006]', '[007]', '[008]']);
    assert.equal(await textoDe(page, 'home-n-en-curso'), '1');
    assert.equal(await textoDe(page, 'home-n-espera'), '1');
    assert.equal(await textoDe(page, 'home-n-en-pausa'), '1');
    assert.equal(await textoDe(page, 'home-n-cerrado'), '7', 'el conteo cubre todo proyectos[], no solo las filas');
  });
});

test('el saludo sigue la hora de Bogota del reloj de la página (tramos G5, en los bordes)', async () => {
  for (const [hora, esperado] of HORAS_DEL_SALUDO) {
    await conTableros(navegador, { ahoraMs: bogota(hora) }, async ({ page, ir }) => {
      await ir('/');
      await page.waitForFunction(() => document.getElementById('home-saludo')?.textContent !== 'Cerebro IDC', null, { timeout: ESPERA_MS });
      assert.equal(await textoDe(page, 'home-saludo'), esperado, hora);
      assert.match(await textoDe(page, 'home-fecha'), new RegExp(`· ${hora}$`));
    });
  }
});

test('al pasar el minuto del reloj, el saludo y la fecha cambian solos (11:59 → 12:00)', async () => {
  await conTableros(navegador, { ahoraMs: bogota('11:59', 30) }, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await textoDe(page, 'home-saludo'), 'Buenos días, Dirección.');
    assert.match(await textoDe(page, 'home-fecha'), /· 11:59$/);
    await page.clock.runFor(MIN_MS);
    assert.equal(await textoDe(page, 'home-saludo'), 'Buenas tardes, Dirección.');
    assert.match(await textoDe(page, 'home-fecha'), /· 12:00$/);
  });
});

test('«Continuar» según localStorage: operación y mapa se ofrecen; vacío o inválido, no; nunca redirige solo', async () => {
  const casos = [['operacion', 'Continuar en Control de operación', 'index.html'], ['mapa', 'Continuar en Mapa vivo', 'monitor.html']];
  for (const [valor, texto, href] of casos) {
    await conTableros(navegador, { antes: (page) => sembrarUltimo(page, valor) }, async ({ page, ir }) => {
      await ir('/');
      await hastaHomeListo(page);
      assert.equal(await textoDe(page, 'home-continuar'), texto);
      assert.equal(await page.getAttribute('#home-continuar', 'href'), href);
      assert.equal(await page.isVisible('#home-continuar'), true);
      await page.clock.runFor(MIN_MS);
      assert.equal(new URL(page.url()).pathname, '/', 'no redirige solo');
    });
  }
  for (const valor of [null, 'inicio', 'monitor.html', '__proto__', 'javascript:alert(1)']) {
    await conTableros(navegador, { antes: valor === null ? undefined : (page) => sembrarUltimo(page, valor) }, async ({ page, ir }) => {
      await ir('/');
      await hastaHomeListo(page);
      assert.equal(await page.isVisible('#home-continuar'), false, String(valor));
      assert.equal(await page.getAttribute('#home-continuar', 'href'), null);
      assert.equal(await textoDe(page, 'home-continuar'), '');
    });
  }
});

test('clic en «Continuar en Mapa vivo» lleva al Mapa', async () => {
  await conTableros(navegador, { antes: (page) => sembrarUltimo(page, 'mapa') }, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    await Promise.all([page.waitForURL(/\/monitor\.html$/), page.click('#home-continuar')]);
    assert.equal(await page.locator('#mv-titulo').count(), 1);
  });
});

test('las dos tarjetas llevan a sus tableros con clic', async () => {
  for (const [selector, ruta, id] of [['.hm-tarjeta-titulo a >> nth=0', '/index.html', 'titulo-pagina'], ['.hm-tarjeta-titulo a >> nth=1', '/monitor.html', 'mv-titulo']]) {
    await conTableros(navegador, {}, async ({ page, ir }) => {
      await ir('/');
      await hastaHomeListo(page);
      await Promise.all([page.waitForURL((u) => u.pathname === ruta), page.click(selector)]);
      await page.waitForSelector(`#${id}`, { timeout: ESPERA_MS });
    });
  }
});

test('sin violaciones de CSP, sin atributos style, sin errores de consola y sin peticiones fuera de lo esperado', async () => {
  await conTableros(navegador, {}, async ({ page, ir, peticiones, consola, errores, servidor }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__violaciones), [], 'sin violaciones de la CSP');
    assert.equal(await page.locator('[style]').count(), 0, 'sin style en línea');
    assert.deepEqual(consola.filter((l) => /^(error|warning)/.test(l)), []);
    assert.deepEqual(errores, []);
    assert.equal(peticiones.every((u) => u.startsWith(`${servidor.url}/`)), true, 'solo el mismo origen');
    assert.deepEqual(rutasPedidas(peticiones, servidor), PETICIONES_DEL_HOME);
    assert.equal(peticiones.filter((u) => u.endsWith('/monitor.json')).length, 1, 'una lectura del monitor al cargar');
    assert.equal(peticiones.filter((u) => u.endsWith('/foto.json')).length, 1, 'una lectura de la foto (la barra) al cargar');
    assert.equal(peticiones.some((u) => u.includes('eventos')), false, 'sin SSE');
  });
});

test('el texto visible no menciona al dueño, «alertas» ni «Sin login»', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.doesNotMatch(await page.innerText('body'), PROHIBIDOS);
    assert.doesNotMatch(await page.content(), PROHIBIDOS_EN_HTML, 'ni en el HTML (menos la clave del contador)');
  });
});

test('si monitor.json falla (500, JSON roto o vacío): cifras «sin dato», sin inventar filas y las tarjetas siguen enlazando', async () => {
  const casos = [{ estadoMonitor: 500 }, { monitor: '{no es json' }, { monitor: '' }];
  for (const caso of casos) {
    await conTableros(navegador, caso, async ({ page, ir, ctlMonitor, errores }) => {
      await ir('/');
      for (let i = 0; i < 50 && ctlMonitor.lecturas === 0; i += 1) await asentar();
      await asentar();
      for (const id of ['home-c-decide', 'home-c-trabajando', 'home-op-trabajando', 'home-op-decide', 'home-n-en-curso', 'home-n-espera', 'home-n-en-pausa', 'home-n-cerrado']) {
        assert.equal(await textoDe(page, id), TEXTO_SIN_DATO, `${id} ${JSON.stringify(caso)}`);
      }
      assert.equal(await page.locator('#home-proyectos > li').count(), 1, 'un solo renglón de aviso');
      assert.equal(await textoDe(page, 'home-proyectos'), TEXTO_SIN_DATO);
      assert.equal(await page.getAttribute('.hm-tarjeta-titulo a >> nth=0', 'href'), 'index.html');
      assert.equal(await page.getAttribute('.hm-tarjeta-titulo a >> nth=1', 'href'), 'monitor.html');
      assert.equal(await page.locator('#bn').count(), 1, 'la barra sigue');
      assert.deepEqual(errores, []);
    });
  }
});

test('sin JavaScript: el aviso se ve y las tres tarjetas (Control, Mapa y consumo de tokens) siguen siendo enlaces', async () => {
  await conTableros(navegador, { sinJs: true }, async ({ page, ir }) => {
    await ir('/');
    assert.equal(await page.locator('.aviso-js').isVisible(), true);
    assert.equal(await page.locator('.hm-tarjeta-titulo a').count(), 3);
    assert.equal(await page.locator('#bn').count(), 0, 'la barra necesita JS');
  });
});

test('el monitor sondea cada 5 s: un cambio en proyectos se ve en el Home sin recargar', async () => {
  await conTableros(navegador, {}, async ({ page, ir, ctlMonitor }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await textoDe(page, 'home-c-decide'), '1');
    ctlMonitor.cuerpo = jsonCon((o) => { o.contadores.decide_direccion = 3; });
    const antes = ctlMonitor.lecturas;
    await page.clock.runFor(INTERVALO_MS);
    for (let i = 0; i < 50 && ctlMonitor.lecturas === antes; i += 1) await asentar();
    await page.waitForFunction(() => document.getElementById('home-c-decide')?.textContent === '3', null, { timeout: ESPERA_MS });
    assert.equal(await textoDe(page, 'home-op-decide'), '3');
  });
});

for (const [ancho, alto, nombre] of [[ANCHO_VERTICAL, ALTO_VERTICAL, 'vertical'], [ANCHO_APAISADO, ALTO_APAISADO, 'horizontal']]) {
  test(`${nombre} ${ancho}x${alto}: sin desborde horizontal, la barra no tapa el saludo y las tarjetas se acomodan`, async () => {
    await conTableros(navegador, { ancho, alto }, async ({ page, ir }) => {
      await ir('/');
      await hastaHomeListo(page);
      const m = await medirPagina(page);
      assert.equal(m.desbordeX <= 0, true, `desborde horizontal de ${m.desbordeX} px`);
      const r = await page.evaluate(() => {
        const caja = (/** @type {string} */ s) => { const b = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
        return {
          barra: caja('#bn'), fecha: caja('#home-fecha'), a: caja('.hm-tarjetas > article:nth-child(1)'), b: caja('.hm-tarjetas > article:nth-child(2)'),
          filas: [...document.querySelectorAll('#home-proyectos > li')].map((li) => { const b = li.getBoundingClientRect(); return { left: b.left, right: b.right, ancho: b.width }; }),
        };
      });
      assert.equal(r.fecha.top >= r.barra.bottom, true, 'la barra fija no tapa el contenido');
      assert.equal(r.filas.length, 4);
      assert.equal(r.filas.every((f) => f.left >= 0 && f.right <= ancho && f.ancho > 0), true, 'las 4 filas caben a lo ancho');
      if (nombre === 'vertical') assert.equal(r.a.bottom <= r.b.top, true, 'en vertical, una tarjeta debajo de otra');
      else assert.equal(r.a.right <= r.b.left, true, 'en horizontal, las tarjetas van lado a lado');
    });
  });
}

test('el foco entra por «Saltar al contenido», sigue por la barra (logo, Inicio, Control de operación, Mapa vivo) y luego por el Home', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    const ids = [];
    for (let i = 0; i < 5; i += 1) {
      await page.keyboard.press('Tab');
      ids.push(await page.evaluate(() => document.activeElement?.id || document.activeElement?.className));
    }
    assert.deepEqual(ids, ['saltar', 'bn-logo', 'bn-inicio', 'bn-operacion', 'bn-mapa']);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Control de operación', 'luego, la primera tarjeta');
  });
});

test('M4 · la línea de cifras concuerda en número («1 decisión espera por Dirección · 2 sesiones trabajando») y, con N=1, singular en ambas', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await page.innerText('.hm-linea'), '1 decisión espera por Dirección · 2 sesiones trabajando');
  });
  await conTableros(navegador, { monitor: jsonCon((o) => { o.contadores.trabajando = 1; }) }, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await page.innerText('.hm-linea'), '1 decisión espera por Dirección · 1 sesión trabajando');
  });
  await conTableros(navegador, { monitor: jsonCon((o) => { o.contadores.decide_direccion = 0; }) }, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await page.innerText('.hm-linea'), '0 decisiones esperan por Dirección · 2 sesiones trabajando');
  });
  await conTableros(navegador, { monitor: jsonCon((o) => { o.contadores.decide_direccion = null; }) }, async ({ page, ir }) => {
    await ir('/');
    await hastaTrabajandoListo(page);
    assert.equal(await page.innerText('.hm-linea'), 'Decisiones por Dirección: sin dato · 2 sesiones trabajando');
  });
});

test('sin dato: decide_direccion null y programadas null: «sin dato» en la línea y en la tarjeta (nunca 0), trabajando con su cifra y el resto del Home vivo', async () => {
  const monitor = jsonCon((o) => { o.contadores.decide_direccion = null; o.programadas = null; });
  await conTableros(navegador, { monitor }, async ({ page, ir }) => {
    await ir('/');
    await hastaTrabajandoListo(page);
    assert.equal(await textoDe(page, 'home-c-decide'), TEXTO_SIN_DATO);
    assert.equal(await textoDe(page, 'home-op-decide'), TEXTO_SIN_DATO);
    assert.equal(await page.innerText('.hm-linea'), 'Decisiones por Dirección: sin dato · 2 sesiones trabajando');
    assert.equal(await textoDe(page, 'home-c-trabajando'), '2');
    assert.equal(await textoDe(page, 'home-op-trabajando'), '2');
    assert.equal(await page.locator('#home-proyectos > li').count(), 4);
    assert.equal(await textoDe(page, 'home-estado'), '', 'un contador sin dato no es un fallo de lectura');
  });
});

test('un monitor.json del esquema anterior (monitor-1) deja todo el Home en «sin dato» y avisa una vez: nunca un 0', async () => {
  const monitor = jsonCon((o) => { o.esquema = 'monitor-1'; });
  await conTableros(navegador, { monitor }, async ({ page, ir }) => {
    await ir('/');
    await page.waitForFunction(() => document.getElementById('home-c-decide')?.textContent === 'sin dato', null, { timeout: ESPERA_MS });
    for (const id of ['home-c-decide', 'home-c-trabajando', 'home-op-decide', 'home-op-trabajando']) assert.equal(await textoDe(page, id), TEXTO_SIN_DATO, id);
    assert.equal(await textoDe(page, 'home-estado'), 'Sin datos del monitor: no se pudo leer.');
  });
});

test('M3 y M4 · hasta la primera lectura el Home dice «cargando»; si falla, «sin dato» legible y UN aviso en la región de estado; al volver el dato, otro', async () => {
  await conTableros(navegador, {}, async ({ page, ir, ctlMonitor }) => {
    let soltar = () => {};
    await page.route('**/monitor.json', (ruta) => { soltar = () => ruta.continue(); });
    await ir('/');
    await page.waitForFunction(() => document.getElementById('home-c-decide')?.textContent === 'cargando', null, { timeout: ESPERA_MS });
    assert.equal(await page.innerText('.hm-linea'), 'Decisiones por Dirección: cargando · Sesiones trabajando: cargando');
    assert.equal(await textoDe(page, 'home-proyectos'), 'cargando');
    assert.equal(await textoDe(page, 'home-estado'), '', 'cargando no se anuncia');
    ctlMonitor.estado = 500;
    soltar();
    await page.waitForFunction(() => document.getElementById('home-c-decide')?.textContent === 'sin dato', null, { timeout: ESPERA_MS });
    assert.equal(await page.innerText('.hm-linea'), 'Decisiones por Dirección: sin dato · Sesiones trabajando: sin dato');
    assert.equal(await textoDe(page, 'home-estado'), 'Sin datos del monitor: no se pudo leer.');
    assert.equal(await page.getAttribute('#home-estado', 'role'), 'status');
    await page.unroute('**/monitor.json');
    ctlMonitor.estado = 200;
    await page.clock.runFor(INTERVALO_MS);
    await page.waitForFunction(() => document.getElementById('home-estado')?.textContent === 'Datos del monitor al día.', null, { timeout: ESPERA_MS });
    assert.equal(await page.innerText('.hm-linea'), '1 decisión espera por Dirección · 2 sesiones trabajando');
  });
});

test('M5 · un título de proyecto largo no se trunca: salta de línea y la píldora de estado baja a una segunda línea bajo 480 px', async () => {
  const largo = 'Un titulo de proyecto inventado bastante largo para comprobar que salta de linea sin cortarse';
  const monitor = jsonCon((o) => { for (const p of o.proyectos) p.titulo = largo; });
  for (const [ancho, bajaPildora] of [[ANCHO_VERTICAL, true], [ANCHO_APAISADO, false]]) {
    await conTableros(navegador, { monitor, ancho, alto: ALTO_VERTICAL }, async ({ page, ir }) => {
      await ir('/');
      await hastaHomeListo(page);
      const m = await page.evaluate(() => {
        const fila = document.querySelector('#home-proyectos > li');
        const [cod, titulo, pil] = [...(fila?.children ?? [])].map((e) => e.getBoundingClientRect());
        const t = /** @type {HTMLElement} */ (fila?.children[1]);
        return { texto: t.textContent, cortado: t.scrollWidth > t.clientWidth + 1, alto: titulo.height, tituloAbajo: titulo.bottom, pilArriba: pil.top, pilIzq: pil.left, tituloDer: titulo.right, elipsis: getComputedStyle(t).textOverflow, filaDer: fila?.getBoundingClientRect().right ?? 0, pilDer: pil.right, cod: cod.right };
      });
      assert.equal(m.texto, largo, 'el texto completo está en el DOM');
      assert.equal(m.cortado, false, `${ancho}: sin recorte`);
      assert.equal(m.elipsis, 'clip', 'sin puntos suspensivos');
      assert.equal(m.pilDer <= ancho, true, `${ancho}: la píldora cabe`);
      if (bajaPildora) assert.equal(m.pilArriba >= m.tituloAbajo - 1, true, 'bajo 480 px la píldora va en una segunda línea');
      else assert.equal(m.pilIzq >= m.tituloDer - 1 && m.pilArriba < m.tituloAbajo, true, 'desde 480 px la píldora queda a la derecha del título');
    });
  }
});

test('B1 y B7 · la fecha no es un «timer» y cada tarjeta es un artículo con nombre (el de su título)', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    assert.equal(await page.getAttribute('#home-fecha', 'role'), null);
    assert.equal(await page.getByRole('article', { name: 'Control de operación' }).count(), 1);
    assert.equal(await page.getByRole('article', { name: 'Mapa vivo · Proyectos' }).count(), 1);
  });
});

test('N1 · las etiquetas de las tarjetas dicen solo «TABLERO 1», «TABLERO 2» y la del consumo de tokens (sin «TECLA»): las teclas se explican en el pie, con el foco en la barra', async () => {
  await conTableros(navegador, {}, async ({ page, ir }) => {
    await ir('/');
    await hastaHomeListo(page);
    const etiquetas = await page.evaluate(() => [...document.querySelectorAll('.hm-tarjeta .hm-etiqueta')].map((e) => e.textContent));
    assert.deepEqual(etiquetas, ['TABLERO 1', 'TABLERO 2', 'CONSUMO DE TOKENS · CLAUDE CODE EN ESTE MAC']);
    const enTarjetas = await page.evaluate(() => [...document.querySelectorAll('.hm-tarjeta')].map((t) => /tecla/i.test(t.textContent ?? '')));
    assert.deepEqual(enTarjetas, [false, false, false]);
    assert.match(await page.textContent('.hm-pie'), /Con el foco en la barra, las teclas 0, 1 y 2/);
  });
});
