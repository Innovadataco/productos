// @ts-check
/**
 * e2e de la barra de tableros en las tres páginas (Home, Control de operación y Mapa vivo): presencia, página actual,
 * clic y teclas 0/1/2 (solo con el foco en la barra), teclas ignoradas, último tablero guardado, una o dos filas según el ancho y estado «En vivo».
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/barra-nav.e2e.mjs`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirNavegador, reposo } from './navegador.mjs';
import {
  MIN_MS, ESPERA_MS, ANCHO_APAISADO, jsonCon, FOTO, sembrarUltimo, conTableros, hastaBarraLista, asentar, medirPagina,
} from './tableros-apoyo.mjs';

/** Las tres páginas: ruta, tablero actual y un id que solo ella tiene. */
const PAGINAS = Object.freeze([
  Object.freeze({ ruta: '/', actual: 'bn-inicio', id: 'home-saludo', nombre: 'Home' }),
  Object.freeze({ ruta: '/index.html', actual: 'bn-operacion', id: 'titulo-pagina', nombre: 'Control de operación' }),
  Object.freeze({ ruta: '/monitor.html', actual: 'bn-mapa', id: 'mv-titulo', nombre: 'Mapa vivo' }),
]);
const TECLAS = Object.freeze([['0', '/'], ['1', '/index.html'], ['2', '/monitor.html']]);
const ANCHOS = Object.freeze([320, 390, 639, 640, ANCHO_APAISADO]);
const ALTO_PRUEBA = 700;
const ALTO_UNA_FILA_PX = 52;
const ALTO_DOS_FILAS_PX = 92;
const UMBRAL_PX = 640;
const TOQUE_MIN_PX = 44;
const TEXTO_VIVO = 'En vivo · foto de 10:20';

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/** Abre la página y espera a que cargue su contenido y la barra. @param {any} c @param {typeof PAGINAS[number]} pag */
async function abrir({ page, ir }, pag) {
  await ir(pag.ruta);
  await page.waitForSelector(`#${pag.id}`, { timeout: ESPERA_MS });
  await page.waitForSelector('#bn', { timeout: ESPERA_MS });
  if (pag.ruta === '/index.html') await reposo(page);
  await hastaBarraLista(page);
}

/** @param {any} page @returns {Promise<string>} */
const ruta = (page) => Promise.resolve(new URL(page.url()).pathname);

/** Pone el foco dentro de la barra (G3: las teclas 0, 1 y 2 solo actúan desde ahí). @param {any} page */
const focoEnBarra = (page) => page.focus('#bn-logo');

/** Pulsa y comprueba que NO hubo navegación. @param {any} page @param {string} tecla */
async function pulsaSinIr(page, tecla) {
  const antes = page.url();
  await page.keyboard.press(tecla);
  await asentar();
  assert.equal(page.url(), antes, `«${tecla}» no debía navegar`);
}

test('la barra está en las tres páginas: un <nav aria-label="Tableros"> con logo, tres enlaces y el estado; solo el actual lleva aria-current', async () => {
  for (const pag of PAGINAS) {
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      const b = await c.page.evaluate(() => {
        const nav = document.querySelectorAll('#bn');
        const enlaces = [...document.querySelectorAll('#bn .bn-lista a')].map((a) => ({ id: a.id, texto: a.querySelector('.bn-texto')?.textContent, tecla: a.getAttribute('aria-keyshortcuts'), actual: a.getAttribute('aria-current') }));
        return {
          cuantas: nav.length, etiqueta: nav[0].tagName, nombre: nav[0].getAttribute('aria-label'),
          salto: [document.body.children[0].className, document.body.children[0].getAttribute('href'), document.body.children[0].textContent], segunda: document.body.children[1]?.id,
          logo: document.getElementById('bn-logo')?.getAttribute('href'), enlaces, headers: document.querySelectorAll('#bn header').length, vivo: document.getElementById('bn-vivo')?.textContent,
        };
      });
      assert.equal(b.cuantas, 1, pag.nombre);
      assert.equal(b.etiqueta, 'NAV');
      assert.equal(b.nombre, 'Tableros');
      assert.deepEqual(b.salto, ['saltar', '#principal', 'Saltar al contenido'], 'M2: el salto es lo primero del body');
      assert.equal(b.segunda, 'bn', 'y la barra va justo despues');
      assert.equal(b.logo, './');
      assert.equal(b.headers, 0, 'no es un segundo <header>');
      assert.deepEqual(b.enlaces.map((e) => [e.id, e.texto, e.tecla]), [['bn-inicio', 'Inicio', '0'], ['bn-operacion', 'Control de operación', '1'], ['bn-mapa', 'Mapa vivo', '2']]);
      assert.deepEqual(b.enlaces.filter((e) => e.actual !== null).map((e) => [e.id, e.actual]), [[pag.actual, 'page']], 'solo el tablero actual');
      assert.deepEqual(await c.page.evaluate(() => /** @type {any} */ (window).__violaciones), [], 'sin violaciones de CSP');
      assert.deepEqual(c.errores, []);
    });
  }
});

test('clic: el logo y las pestañas llevan a Home, Control de operación y Mapa vivo desde cualquier página', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[0]);
    for (const [id, destino] of [['#bn-operacion', '/index.html'], ['#bn-mapa', '/monitor.html'], ['#bn-logo', '/'], ['#bn-mapa', '/monitor.html'], ['#bn-inicio', '/'], ['#bn-operacion', '/index.html'], ['#bn-logo', '/']]) {
      await Promise.all([c.page.waitForURL((u) => u.pathname === destino), c.page.click(id)]);
      await c.page.waitForSelector('#bn-vivo', { timeout: ESPERA_MS });
      assert.equal(await ruta(c.page), destino, id);
    }
  });
});

test('G3 · teclas 0, 1 y 2 con el foco en la barra llevan al tablero; la tecla del tablero actual no hace nada', async () => {
  for (const pag of PAGINAS) {
    for (const [tecla, destino] of TECLAS) {
      await conTableros(navegador, {}, async (c) => {
        await abrir(c, pag);
        await focoEnBarra(c.page);
        if (destino === pag.ruta) { await pulsaSinIr(c.page, tecla); return; }
        await Promise.all([c.page.waitForURL((u) => u.pathname === destino), c.page.keyboard.press(tecla)]);
        assert.equal(await ruta(c.page), destino, `${pag.nombre} + ${tecla}`);
      });
    }
  }
});

test('G3 · con el foco FUERA de la barra (en el cuerpo o en el contenido) las teclas 0, 1 y 2 no hacen nada', async () => {
  for (const pag of PAGINAS) {
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      await c.page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
      for (const tecla of ['0', '1', '2']) await pulsaSinIr(c.page, tecla);
      await c.page.focus('#principal');
      for (const tecla of ['0', '1', '2']) await pulsaSinIr(c.page, tecla);
    });
  }
});

test('teclas ignoradas con el foco en la barra: con Ctrl, Alt, Meta o Shift, con otras teclas y dentro de campos de texto', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[0]);
    await focoEnBarra(c.page);
    for (const tecla of ['Control+1', 'Alt+1', 'Meta+2', 'Shift+2', '3', 'a', 'Enter']) await pulsaSinIr(c.page, tecla);
    for (const campo of ['<input type="text">', '<textarea></textarea>', '<select><option>x</option></select>', '<div contenteditable="true">x</div>']) {
      await c.page.evaluate((/** @type {string} */ html) => {
        document.getElementById('campo-prueba')?.remove();
        const caja = document.createElement('div');
        caja.id = 'campo-prueba';
        caja.appendChild(document.createRange().createContextualFragment(html));
        /** @type {Element} */ (document.getElementById('bn')).appendChild(caja); // dentro de la barra: ahi es donde las teclas actuarian
        /** @type {HTMLElement} */ (caja.firstElementChild).focus();
      }, campo);
      assert.equal(await c.page.evaluate(() => document.activeElement?.parentElement?.id), 'campo-prueba', campo);
      for (const tecla of ['0', '1', '2']) await pulsaSinIr(c.page, tecla);
    }
    await focoEnBarra(c.page);
    await Promise.all([c.page.waitForURL((u) => u.pathname === '/monitor.html'), c.page.keyboard.press('2')]);
  });
});

test('teclas ignoradas con el panel del Mapa abierto; al cerrarlo vuelven a funcionar', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[2]);
    await c.page.waitForFunction(() => !document.body.classList.contains('mv-cargando'), null, { timeout: ESPERA_MS });
    await c.page.click('#mv-menu');
    await c.page.waitForFunction(() => document.querySelector('#mv-fondo')?.hasAttribute('inert') === true, null, { timeout: ESPERA_MS });
    assert.equal(await c.page.evaluate(() => document.getElementById('bn')?.hasAttribute('inert')), true, 'la barra también queda inerte');
    for (const tecla of ['0', '1']) await pulsaSinIr(c.page, tecla);
    await c.page.keyboard.press('Escape');
    await c.page.waitForFunction(() => document.querySelector('#mv-fondo')?.hasAttribute('inert') === false, null, { timeout: ESPERA_MS });
    assert.equal(await c.page.evaluate(() => document.getElementById('bn')?.hasAttribute('inert')), false);
    await focoEnBarra(c.page);
    await Promise.all([c.page.waitForURL((u) => u.pathname === '/index.html'), c.page.keyboard.press('1')]);
  });
});

test('N2 · con el panel del Mapa abierto «Saltar al contenido» queda inerte: Shift+Tab desde el panel no cae en el salto ni en la barra; al cerrarlo vuelve a ser enfocable', async () => {
  await conTableros(navegador, { ancho: 390, alto: 700 }, async (c) => {
    await abrir(c, PAGINAS[2]);
    await c.page.waitForFunction(() => !document.body.classList.contains('mv-cargando'), null, { timeout: ESPERA_MS });
    const salto = () => c.page.evaluate(() => document.querySelector('a.saltar[href="#principal"]')?.hasAttribute('inert'));
    assert.equal(await salto(), false, 'libre con el panel cerrado');
    await c.page.click('#mv-menu');
    await c.page.waitForFunction(() => document.querySelector('#mv-fondo')?.hasAttribute('inert') === true, null, { timeout: ESPERA_MS });
    assert.equal(await salto(), true, 'inerte con el panel abierto');
    assert.equal(await c.page.evaluate(() => document.activeElement?.id), 'mv-lateral-t', 'el foco entra al panel');
    const visitados = [];
    for (let i = 0; i < 6; i += 1) {
      await c.page.keyboard.press('Shift+Tab');
      visitados.push(await c.page.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName));
    }
    assert.equal(visitados.some((v) => v === 'saltar' || String(v).startsWith('bn')), false, `el foco no escapa del panel: ${visitados}`);
    await c.page.keyboard.press('Escape');
    await c.page.waitForFunction(() => document.querySelector('#mv-fondo')?.hasAttribute('inert') === false, null, { timeout: ESPERA_MS });
    assert.equal(await salto(), false, 'libre al cerrar');
    await c.page.focus('a.saltar[href="#principal"]');
    assert.equal(await c.page.evaluate(() => document.activeElement?.className), 'saltar', 'vuelve a ser enfocable');
  });
});

test('N2 · con el panel de la consola abierto «Saltar al contenido» queda inerte y se libera al cerrarlo', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[1]);
    await c.page.locator('#grafo g.caja').nth(2).click();
    await c.page.waitForFunction(() => document.querySelector('#fondo')?.hasAttribute('inert') === true, null, { timeout: ESPERA_MS });
    assert.equal(await c.page.evaluate(() => document.querySelector('a.saltar[href="#principal"]')?.hasAttribute('inert')), true);
    await c.page.keyboard.press('Escape');
    await c.page.waitForFunction(() => document.querySelector('#fondo')?.hasAttribute('inert') === false, null, { timeout: ESPERA_MS });
    assert.equal(await c.page.evaluate(() => document.querySelector('a.saltar[href="#principal"]')?.hasAttribute('inert')), false);
  });
});

test('teclas ignoradas con el panel de la consola abierto (se toca una caja del grafo)', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[1]);
    await c.page.locator('#grafo g.caja').nth(2).click();
    await c.page.waitForFunction(() => document.querySelector('#fondo')?.hasAttribute('inert') === true, null, { timeout: ESPERA_MS });
    assert.equal(await c.page.evaluate(() => document.getElementById('bn')?.hasAttribute('inert')), true);
    for (const tecla of ['0', '2']) await pulsaSinIr(c.page, tecla);
  });
});

test('«cerebro.ultimo»: Control de operación y Mapa lo guardan; el Home no lo toca; un valor ajeno se reemplaza o se ignora', async () => {
  await conTableros(navegador, {}, async (c) => {
    const guardado = () => c.page.evaluate(() => localStorage.getItem('cerebro.ultimo'));
    await abrir(c, PAGINAS[0]);
    assert.equal(await guardado(), null, 'el Home no guarda nada');
    await abrir(c, PAGINAS[1]);
    assert.equal(await guardado(), 'operacion');
    await abrir(c, PAGINAS[0]);
    assert.equal(await guardado(), 'operacion', 'volver al Home no lo borra ni lo cambia');
    assert.equal(await c.page.textContent('#home-continuar'), 'Continuar en Control de operación');
    await abrir(c, PAGINAS[2]);
    assert.equal(await guardado(), 'mapa');
    await abrir(c, PAGINAS[0]);
    assert.equal(await c.page.textContent('#home-continuar'), 'Continuar en Mapa vivo');
  });
  await conTableros(navegador, { antes: (page) => sembrarUltimo(page, 'inicio') }, async (c) => {
    await abrir(c, PAGINAS[0]);
    assert.equal(await c.page.evaluate(() => localStorage.getItem('cerebro.ultimo')), 'inicio', 'el Home no corrige lo ajeno, pero tampoco lo ofrece');
    assert.equal(await c.page.isVisible('#home-continuar'), false);
    await abrir(c, PAGINAS[2]);
    assert.equal(await c.page.evaluate(() => localStorage.getItem('cerebro.ultimo')), 'mapa', 'el Mapa lo reemplaza por un valor válido');
  });
});

test('«cerebro.ultimo» solo guarda lo que ya existe en la lista: el almacenamiento bloqueado no rompe la página', async () => {
  await conTableros(navegador, {
    antes: (page) => page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new Error('bloqueado'); } });
    }),
  }, async (c) => {
    await abrir(c, PAGINAS[2]);
    assert.equal(await c.page.locator('#bn').count(), 1);
    assert.deepEqual(c.errores, []);
  });
});

/** Posición de la barra y sus partes. @param {any} page */
function medirBarra(page) {
  return page.evaluate(() => {
    const caja = (/** @type {Element} */ e) => { const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, alto: b.height, ancho: b.width, medioY: (b.top + b.bottom) / 2 }; };
    const por = (/** @type {string} */ s) => caja(/** @type {Element} */ (document.querySelector(s)));
    return {
      barra: por('#bn'), logo: por('#bn-logo'), lista: por('.bn-lista'), vivo: por('#bn-vivo'),
      enlaces: [...document.querySelectorAll('.bn-enlace')].map((e) => caja(e)),
      cabecera: getComputedStyle(document.documentElement).getPropertyValue('--barra-h').trim(),
      desbordeInterno: /** @type {HTMLElement} */ (document.getElementById('bn')).scrollWidth - /** @type {HTMLElement} */ (document.getElementById('bn')).clientWidth,
    };
  });
}

for (const ancho of ANCHOS) {
  test(`${ancho} px: ${ancho >= UMBRAL_PX ? 'una fila' : 'dos filas'} y sin desborde horizontal en las tres páginas`, async () => {
    for (const pag of PAGINAS) {
      await conTableros(navegador, { ancho, alto: ALTO_PRUEBA }, async (c) => {
        await abrir(c, pag);
        const m = await medirBarra(c.page);
        const una = ancho >= UMBRAL_PX;
        const donde = `${pag.nombre} a ${ancho}`;
        assert.equal(Math.round(m.barra.alto), una ? ALTO_UNA_FILA_PX : ALTO_DOS_FILAS_PX, donde);
        assert.equal(m.cabecera, una ? `${ALTO_UNA_FILA_PX}px` : `${ALTO_DOS_FILAS_PX}px`, `--barra-h ${donde}`);
        if (una) {
          assert.equal(Math.abs(m.logo.medioY - m.lista.medioY) < 2 && Math.abs(m.vivo.medioY - m.lista.medioY) < 2, true, `una sola fila: ${donde}`);
        } else {
          assert.equal(m.lista.top >= m.logo.bottom - 1, true, `pestañas debajo del logo: ${donde}`);
          assert.equal(Math.abs(m.vivo.medioY - m.logo.medioY) < 2, true, `estado junto al logo: ${donde}`);
        }
        assert.equal(m.enlaces.every((e) => e.alto >= TOQUE_MIN_PX), true, `blancos de toque de ${TOQUE_MIN_PX} px: ${donde}`);
        assert.equal([m.logo, m.lista, m.vivo, ...m.enlaces].every((e) => e.left >= 0 && e.right <= ancho), true, `la barra cabe a lo ancho: ${donde}`);
        assert.equal(m.desbordeInterno <= 0, true, `la barra no desborda por dentro: ${donde}`);
        const p = await medirPagina(c.page);
        assert.equal(p.desbordeX <= 0, true, `${donde}: desborde horizontal de ${p.desbordeX} px`);
        const arriba = await c.page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top ?? -1, pag.id);
        assert.equal(arriba >= m.barra.bottom - 1, true, `${donde}: la barra no tapa el título`);
      });
    }
  });
}

const ZOOM_TEXTO = Object.freeze([['390x844 con letra al 200 %', 390, 844, 200], ['320x568 con letra al 200 %', 320, 568, 200], ['640x800 con letra al 200 %', 640, 800, 200], [`${ANCHO_APAISADO}x800 con letra al 200 %`, ANCHO_APAISADO, 800, 200]]);

/** Zoom de texto: la letra raíz sube (por CSSOM, que la CSP no frena). @param {any} page @param {number} porcentaje */
const textoAl = (page, porcentaje) => page.evaluate((p) => { document.documentElement.style.fontSize = `${p}%`; }, porcentaje);

for (const [nombre, ancho, alto, zoom] of ZOOM_TEXTO) {
  test(`A2 · ${nombre}: la barra crece con el texto, no se solapa con el contenido, no recorta ni desborda (las tres páginas)`, async () => {
    for (const pag of PAGINAS) {
      await conTableros(navegador, { ancho: Number(ancho), alto: Number(alto) }, async (c) => {
        await abrir(c, pag);
        await textoAl(c.page, Number(zoom));
        await asentar();
        const m = await c.page.evaluate((id) => {
          const nav = /** @type {HTMLElement} */ (document.getElementById('bn'));
          const b = nav.getBoundingClientRect();
          const dentro = [...nav.querySelectorAll('a, #bn-vivo')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.id, izq: r.left, der: r.right, ab: r.bottom, arr: r.top }; });
          const texto = [...nav.querySelectorAll('.bn-enlace')].map((e) => e.scrollWidth - e.clientWidth);
          const contenido = document.getElementById(id)?.getBoundingClientRect().top ?? -1;
          const raiz = document.documentElement;
          // El panel lateral del Mapa (fuera de pantalla) se desborda con letra grande aun sin barra: es de la pagina, no de la barra.
          const ancho = raiz.clientWidth;
          const fuera = [...document.querySelectorAll('body *')].filter((e) => !e.closest('#mv-lateral') && e.getBoundingClientRect().right > ancho + 1).map((e) => `${e.tagName}#${e.id}`);
          return { fuera, arriba: b.top, abajo: b.bottom, alto: b.height, scrollH: nav.scrollHeight - nav.clientHeight, scrollW: nav.scrollWidth - nav.clientWidth, dentro, texto, contenido, letra: getComputedStyle(raiz).fontSize };
        }, pag.id);
        const donde = `${pag.nombre} a ${nombre}`;
        assert.equal(m.letra, `${16 * Number(zoom) / 100}px`, `${donde}: el zoom de texto se aplicó`);
        assert.equal(m.arriba, 0, `${donde}: la barra sigue arriba`);
        assert.equal(m.contenido >= m.abajo - 1, true, `${donde}: el título (${m.contenido}) no queda bajo la barra (${m.abajo})`);
        assert.equal(m.scrollH <= 0 && m.scrollW <= 0, true, `${donde}: la barra no recorta ni desborda por dentro (${m.scrollH}, ${m.scrollW})`);
        assert.equal(m.dentro.every((e) => e.izq >= 0 && e.der <= Number(ancho) && e.ab <= m.abajo + 1 && e.arr >= -1), true, `${donde}: logo, pestañas y estado dentro de la barra y de la pantalla ${JSON.stringify(m.dentro)}`);
        assert.equal(m.texto.every((d) => d <= 1), true, `${donde}: ningún texto de pestaña se sale de su pestaña ${m.texto}`);
        assert.deepEqual(m.fuera, [], `${donde}: nada se sale de la pantalla por la derecha`);
        const alturaNormal = Number(ancho) >= UMBRAL_PX ? ALTO_UNA_FILA_PX : ALTO_DOS_FILAS_PX;
        assert.equal(m.alto >= alturaNormal, true, `${donde}: nunca menos que su altura mínima`);
        if (Number(ancho) < ANCHO_APAISADO) assert.equal(m.alto > alturaNormal, true, `${donde}: con la letra grande la barra es más alta que la mínima (${m.alto})`);
      });
    }
  });
}

test('A2 · la barra sigue pegada arriba al desplazar la página (sticky), en una pantalla alta', async () => {
  for (const pag of PAGINAS.slice(0, 2)) {
    await conTableros(navegador, { ancho: 390, alto: 600 }, async (c) => {
      await abrir(c, pag);
      await textoAl(c.page, 200);
      await c.page.evaluate(() => window.scrollTo(0, 400));
      await asentar();
      const y = await c.page.evaluate(() => ({ barra: document.getElementById('bn')?.getBoundingClientRect().top, scroll: window.scrollY }));
      assert.equal(y.scroll > 0, true, `${pag.nombre}: la página se desplazó`);
      assert.equal(y.barra, 0, pag.nombre);
    });
  }
});

test('M1 · la pestaña activa lleva un borde inferior de 3 px del acento; las demás, transparente', async () => {
  for (const pag of PAGINAS) {
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      const bordes = await c.page.evaluate(() => [...document.querySelectorAll('.bn-enlace')].map((e) => { const s = getComputedStyle(e); return [e.id, s.borderBottomWidth, s.borderBottomColor]; }));
      for (const [id, ancho, color] of bordes) {
        assert.equal(ancho, '3px', `${pag.nombre} ${id}`);
        assert.equal(color, id === pag.actual ? 'rgb(63, 224, 207)' : 'rgba(0, 0, 0, 0)', `${pag.nombre} ${id}`);
      }
    });
  }
});

test('M2 · con Tab el primer foco es «Saltar al contenido», después la barra; Enter en el salto lleva al contenido y la barra no lo tapa', async () => {
  for (const pag of PAGINAS) {
    await conTableros(navegador, { ancho: 390, alto: 700 }, async (c) => {
      await abrir(c, pag);
      const orden = [];
      for (let i = 0; i < 5; i += 1) {
        await c.page.keyboard.press('Tab');
        orden.push(await c.page.evaluate(() => document.activeElement?.id || document.activeElement?.className));
      }
      assert.deepEqual(orden, ['saltar', 'bn-logo', 'bn-inicio', 'bn-operacion', 'bn-mapa'], pag.nombre);
      await c.page.focus('a.saltar[href="#principal"]');
      const z = await c.page.evaluate(() => {
        const s = /** @type {HTMLElement} */ (document.querySelector('a.saltar[href="#principal"]')).getBoundingClientRect();
        const el = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2);
        return { arriba: s.top, encima: el?.classList.contains('saltar') === true };
      });
      assert.equal(z.encima, true, `${pag.nombre}: el salto enfocado queda por encima de la barra`);
      assert.equal(z.arriba >= 0, true);
      await c.page.keyboard.press('Enter');
      assert.equal(await c.page.evaluate(() => document.activeElement?.id), 'principal', pag.nombre);
      const arriba = await c.page.evaluate(() => document.getElementById('principal')?.getBoundingClientRect().top ?? -1);
      const abajoBarra = await c.page.evaluate(() => document.getElementById('bn')?.getBoundingClientRect().bottom ?? 0);
      assert.equal(arriba >= abajoBarra - 1, true, `${pag.nombre}: el contenido (${arriba}) no queda bajo la barra (${abajoBarra})`);
    });
  }
});

test('B9 · Control de operación: si la consola reconecta, la barra dice «Reconectando · foto de HH:MM» (no «En vivo»)', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[1]);
    await c.page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('barra-estado')).textContent = 'RECONECTANDO · foto 10:20'; });
    await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'Reconectando · foto de 10:20', null, { timeout: ESPERA_MS });
  });
});

test('«En vivo · foto de HH:MM» en las tres páginas; SIN DATOS en Home y Mapa cuando la foto pasa de 3 min', async () => {
  for (const pag of PAGINAS) {
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      assert.equal(await c.page.textContent('#bn-vivo'), TEXTO_VIVO, pag.nombre);
      assert.equal(await c.page.getAttribute('#bn-vivo', 'class'), 'bn-vivo');
      if (pag.actual === 'bn-operacion') return; // la consola decide su propio estado: ver la prueba siguiente
      await c.page.clock.runFor(2 * MIN_MS + 1);
      await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'SIN DATOS', null, { timeout: ESPERA_MS });
      assert.equal(await c.page.getAttribute('#bn-vivo', 'class'), 'bn-vivo bn-sin-datos', pag.nombre);
    });
  }
});

test('Control de operación sin canal en vivo: la barra copia a la consola y pasa a SIN DATOS cuando la consola lo hace (foto de más de 15 min)', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[1]);
    await c.page.clock.runFor(2 * MIN_MS + 1);
    await asentar();
    assert.equal(await c.page.textContent('#barra-estado'), 'EN VIVO · foto 10:20', 'sin canal, la consola sigue en vivo a los 3 min');
    assert.equal(await c.page.textContent('#bn-vivo'), TEXTO_VIVO, 'y la barra dice lo mismo que la consola');
    await c.page.clock.runFor(14 * MIN_MS);
    await c.page.waitForFunction(() => (document.getElementById('barra-estado')?.textContent ?? '').startsWith('SIN DATOS'), null, { timeout: ESPERA_MS });
    await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'SIN DATOS', null, { timeout: ESPERA_MS });
    assert.equal(await c.page.getAttribute('#bn-vivo', 'class'), 'bn-vivo bn-sin-datos');
  });
});

test('Home y Mapa: la foto se lee al cargar y cada minuto; una foto nueva renueva la hora', async () => {
  for (const pag of [PAGINAS[0], PAGINAS[2]]) {
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      assert.equal(c.ctlFoto.lecturas, 1, `${pag.nombre}: una lectura al cargar`);
      c.ctlFoto.cuerpo = jsonCon((f) => { f.generada = '2026-12-17T10:23-05:00'; }, FOTO);
      await c.page.clock.runFor(MIN_MS);
      await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'En vivo · foto de 10:23', null, { timeout: ESPERA_MS });
      assert.equal(c.ctlFoto.lecturas, 2, `${pag.nombre}: otra lectura por minuto`);
    });
  }
});

test('Home y Mapa: si la foto falla se avisa SIN DATOS; una foto buena que falla después se conserva hasta los 3 min', async () => {
  for (const pag of [PAGINAS[0], PAGINAS[2]]) {
    await conTableros(navegador, { estadoFoto: 500 }, async (c) => {
      await abrir(c, pag);
      assert.equal(await c.page.textContent('#bn-vivo'), 'SIN DATOS', `${pag.nombre}: foto 500`);
      assert.deepEqual(c.errores, []);
    });
    await conTableros(navegador, { foto: '{no es json' }, async (c) => {
      await abrir(c, pag);
      assert.equal(await c.page.textContent('#bn-vivo'), 'SIN DATOS', `${pag.nombre}: foto rota`);
    });
    await conTableros(navegador, {}, async (c) => {
      await abrir(c, pag);
      c.ctlFoto.estado = 500;
      await c.page.clock.runFor(MIN_MS);
      for (let i = 0; i < 50 && c.ctlFoto.lecturas < 2; i += 1) await asentar();
      await asentar();
      assert.equal(await c.page.textContent('#bn-vivo'), TEXTO_VIVO, `${pag.nombre}: a los 3 min justos todavía vale`);
      await c.page.clock.runFor(MIN_MS);
      await c.page.waitForFunction(() => document.getElementById('bn-vivo')?.textContent === 'SIN DATOS', null, { timeout: ESPERA_MS });
    });
  }
});

test('Control de operación: la barra no pide la foto (la consola ya lo hace) y copia su estado', async () => {
  await conTableros(navegador, {}, async (c) => {
    await abrir(c, PAGINAS[1]);
    const lecturasConsola = c.ctlFoto.lecturas;
    assert.equal(lecturasConsola, 1, 'solo la lectura de la consola');
    assert.equal(c.peticiones.filter((/** @type {string} */ u) => u.endsWith('/foto.json')).length, 1);
    assert.equal(await c.page.textContent('#bn-vivo'), TEXTO_VIVO);
  });
});
