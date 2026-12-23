// @ts-check
/**
 * e2e del rediseño (contrato monitor-3): Control de operación (`/index.html`) e Inicio (`/`) en Chromium real, con el monitor
 * inventado (`../fixtures/monitor-ejemplo.ficticio.json`), a 375 × 812 (teléfono) y a 1024 × 768 (horizontal mínimo).
 * Cubre: sin desborde horizontal, plegables cerrados por defecto que abren y cierran (aria-expanded, con ratón y teclado), el panel
 * de tokens con su leyenda literal, la cifra «Ahora» idéntica en las dos pantallas (con dato, «calculando…» y «sin dato»; nunca 0)
 * y movimiento reducido sin animaciones ni transiciones activas.
 * Corre aparte del corredor del CI: `PLAYWRIGHT_CORE=<carpeta> node --test pruebas/sitio/e2e/rediseno.e2e.mjs`.
 * El reloj de la página está detenido: el paso del tiempo (cuenta animada de las cifras) se da con `page.clock.runFor`.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirNavegador } from './navegador.mjs';
import { conTableros, jsonCon, hastaHomeListo, asentar, medirPagina, ESPERA_MS, MIN_MS, FOTO } from './tableros-apoyo.mjs';

const RUTA_CONTROL = '/index.html';
const RUTA_INICIO = '/';
const TAMANOS = Object.freeze([[375, 812], [1024, 768]]);
/** Lo que dura la cuenta animada de las cifras (900 ms) con margen. */
const PASO_RELOJ_MS = 1500;
/** La cifra «Ahora» del monitor de ejemplo (284 000 tokens por minuto) con el formato de la página. */
const AHORA_EJEMPLO = '284.000';
const LEYENDA_LITERAL = 'solo Claude Code de este Mac; no es el cupo del plan';
const ETIQUETA_INICIO = 'CONSUMO DE TOKENS · CLAUDE CODE EN ESTE MAC';
const CLASES_DE_TOKENS = Object.freeze(['Salida', 'Entrada', 'Caché escrita', 'Caché leída']);
const NOTA_CURVA = 'La curva empieza al abrir la página.';
const PARCIAL_DOS = 'cifra parcial · 2 archivos sin leer';
const PLEGABLES = Object.freeze(['mensajes', 'bandeja']);
const HORAS_DEL_DIA = 24;
const DIAS_DE_DICIEMBRE = 31;
/** Piso de letra del panel de tokens (px renderizados). */
const PISO_LETRA_PX = 9;
/** Ancho mínimo útil de la curva de «Ahora» (px renderizados): de 240 unidades de su lienzo, un cuarto. */
const MIN_CURVA_PX = 60;
/** Elementos del rediseño que animan o hacen transición; con movimiento reducido ninguno debe tener nada activo. */
const ANIMADOS = Object.freeze(['main#principal', '.tk-panel', '.hm-tarjeta', '.tk-transcurrido', '.tk-col', '.tk-halo', '.pl-flecha', '.pl-cuerpo', '.pl-conteo', '.tk-comp span']);

/** @type {any} */
let navegador;
before(async () => { navegador = await abrirNavegador(); });
after(async () => { await navegador?.close(); });

/**
 * Abre el servidor de prueba y la página (movimiento normal por omisión), va a `ruta` y espera a que el monitor esté pintado.
 * Con movimiento normal, da el paso de reloj que necesita la cuenta animada de las cifras.
 * @param {{ruta: string, ancho: number, alto: number, reducido?: boolean, monitor?: string}} o
 * @param {(c: any) => Promise<void>} fn
 */
async function conPantalla({ ruta, ancho, alto, reducido = false, monitor }, fn) {
  await conTableros(navegador, { ancho, alto, reducido, ...(monitor === undefined ? {} : { monitor }) }, async (c) => {
    await c.ir(ruta);
    if (ruta === RUTA_INICIO) await hastaHomeListo(c.page);
    else await c.page.waitForFunction(() => (document.querySelector('#bn-vivo')?.textContent ?? '') !== '' && (document.querySelector('#tk-hoy-total')?.textContent ?? '') !== '', null, { timeout: ESPERA_MS });
    if (!reducido) await c.page.clock.runFor(PASO_RELOJ_MS);
    await asentar();
    await fn(c);
  });
}

/** Texto de un elemento. @param {any} page @param {string} id @returns {Promise<string>} */
const textoDe = (page, id) => page.evaluate((/** @type {string} */ i) => document.getElementById(i)?.textContent ?? '', id);

/** Afirma que la página no se desplaza en horizontal. @param {any} page @param {string} donde */
async function sinDesborde(page, donde) {
  const m = await medirPagina(page);
  assert.ok(m.desbordeX <= 0, `${donde}: desborde horizontal de ${m.desbordeX} px (scrollWidth - clientWidth)`);
}

for (const [ancho, alto] of TAMANOS) {
  const vista = `${ancho}×${alto}`;

  test(`${vista} · Control de operación: sin desborde horizontal, con los plegables cerrados y con ellos abiertos`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page, errores }) => {
      await sinDesborde(page, `Control ${vista}`);
      for (const p of PLEGABLES) await page.click(`#${p}-boton`);
      await asentar();
      await sinDesborde(page, `Control ${vista} con los plegables abiertos`);
      const fuera = await page.evaluate(() => {
        const ancho = document.documentElement.clientWidth;
        return ['#tokens', '#mensajes', '#bandeja'].filter((s) => { const r = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return r.left < -0.5 || r.right > ancho + 0.5; });
      });
      assert.deepEqual(fuera, [], `${vista}: paneles que se salen del ancho de la ventana`);
      assert.deepEqual(errores, [], 'sin errores de la página');
    });
  });

  test(`${vista} · Inicio: sin desborde horizontal y con las tres tarjetas dentro de la ventana`, async () => {
    await conPantalla({ ruta: RUTA_INICIO, ancho, alto }, async ({ page, errores }) => {
      await sinDesborde(page, `Inicio ${vista}`);
      const fuera = await page.evaluate(() => {
        const ancho = document.documentElement.clientWidth;
        return [...document.querySelectorAll('.hm-tarjeta')].map((t, i) => [i, t.getBoundingClientRect()]).filter(([, r]) => /** @type {DOMRect} */ (r).left < -0.5 || /** @type {DOMRect} */ (r).right > ancho + 0.5).map(([i]) => i);
      });
      assert.deepEqual(fuera, [], `${vista}: tarjetas fuera de la ventana`);
      assert.equal(await page.locator('.hm-tarjeta').count(), 3);
      assert.deepEqual(errores, [], 'sin errores de la página');
    });
  });

  test(`${vista} · Inicio: la etiqueta de la tarjeta de tokens se lee en dos líneas como máximo y «Ver detalle →» no comparte línea con su texto cuando falta ancho`, async () => {
    await conPantalla({ ruta: RUTA_INICIO, ancho, alto }, async ({ page }) => {
      const m = await page.evaluate(() => {
        const cab = /** @type {HTMLElement} */ (document.querySelector('.hm-tokens .hm-tarjeta-cab'));
        const etiqueta = /** @type {HTMLElement} */ (cab.querySelector('.hm-etiqueta')).getBoundingClientRect();
        const entrar = /** @type {HTMLElement} */ (cab.querySelector('.hm-entrar')).getBoundingClientRect();
        const lineaPx = parseFloat(getComputedStyle(/** @type {Element} */ (cab.querySelector('.hm-etiqueta'))).lineHeight) || parseFloat(getComputedStyle(cab).fontSize) * 1.3;
        return { lineas: Math.round(etiqueta.height / lineaPx), juntos: entrar.top < etiqueta.bottom - 1 && entrar.left >= etiqueta.right - 1, anchoEtiqueta: etiqueta.width, anchoCab: cab.getBoundingClientRect().width };
      });
      assert.ok(m.lineas <= 2, `${vista}: la etiqueta ocupa ${m.lineas} líneas`);
      if (ancho < 640) assert.equal(m.juntos, false, `${vista}: «Ver detalle →» comparte línea con la etiqueta (${JSON.stringify(m)})`);
    });
  });

  test(`${vista} · Control: si un plegable se queda sin elementos con el foco en su botón, el foco no se pierde (pasa a la columna lateral)`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page, ctlFoto }) => {
      await page.click('#bandeja-boton');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'bandeja-boton');
      ctlFoto.cuerpo = jsonCon((f) => { f.bandeja = []; f.cabecera.bandeja_abiertos = 0; }, FOTO);
      await page.clock.runFor(MIN_MS);
      await page.waitForFunction(() => document.getElementById('bandeja')?.classList.contains('oculto') === true, null, { timeout: ESPERA_MS });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'lateral', 'el foco queda en la columna lateral, no en el cuerpo');
    });
  });

  test(`${vista} · plegables de Control: cerrados por defecto con su conteo visible, abren y cierran con el clic y con el teclado (aria-expanded)`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page }) => {
      for (const p of PLEGABLES) {
        const n = await page.locator(`#lista-${p} > li`).count();
        assert.ok(n > 0, `${p}: el monitor de ejemplo trae elementos`);
        assert.equal(await page.getAttribute(`#${p}-boton`, 'aria-expanded'), 'false', `${p}: cerrado por defecto`);
        assert.equal(await page.isVisible(`#${p}-conteo`), true, `${p}: el conteo se ve con el panel cerrado`);
        assert.equal(await textoDe(page, `${p}-conteo`), String(n), `${p}: el conteo es el número de elementos`);
        assert.equal(await page.isVisible(`#lista-${p} > li >> nth=0`), false, `${p}: la lista no se ve cerrada`);
        await page.click(`#${p}-boton`);
        assert.equal(await page.getAttribute(`#${p}-boton`, 'aria-expanded'), 'true', `${p}: abre con el clic`);
        await page.locator(`#lista-${p} > li >> nth=0`).waitFor({ state: 'visible', timeout: ESPERA_MS });
        assert.equal(await textoDe(page, `${p}-conteo`), String(n), `${p}: el conteo sigue visible abierto`);
        await page.click(`#${p}-boton`);
        assert.equal(await page.getAttribute(`#${p}-boton`, 'aria-expanded'), 'false', `${p}: cierra con otro clic`);
        await page.focus(`#${p}-boton`);
        await page.keyboard.press('Enter');
        assert.equal(await page.getAttribute(`#${p}-boton`, 'aria-expanded'), 'true', `${p}: abre con Enter`);
        await page.keyboard.press('Space');
        assert.equal(await page.getAttribute(`#${p}-boton`, 'aria-expanded'), 'false', `${p}: cierra con Espacio`);
      }
      // Cada plegable es independiente: abrir uno no abre el otro.
      await page.click('#mensajes-boton');
      assert.equal(await page.getAttribute('#bandeja-boton', 'aria-expanded'), 'false');
    });
  });

  test(`${vista} · panel de tokens de Control: ahora con su curva, hoy por hora, mes por día, 4 clases y la leyenda literal`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page }) => {
      assert.equal(await page.isVisible('#tokens'), true);
      assert.match(await textoDe(page, 'tk-titulo'), /Claude Code · este Mac/);
      assert.match(await page.textContent('#tokens .tk-cab .tk-rot') ?? '', /CONSUMO DE TOKENS/);
      assert.equal(await textoDe(page, 'tk-ahora'), AHORA_EJEMPLO);
      assert.equal(await page.locator('#tk-hoy-cols > *').count(), HORAS_DEL_DIA, 'hoy: una columna por hora');
      assert.equal(await page.locator('#tk-mes-cols > *').count(), DIAS_DE_DICIEMBRE, 'mes: una columna por día');
      assert.equal(await page.locator('#tk-comp > *').count(), CLASES_DE_TOKENS.length, 'composición del día en 4 clases');
      const leyenda = await textoDe(page, 'tk-leyenda');
      for (const clase of CLASES_DE_TOKENS) assert.ok(leyenda.includes(clase), `la leyenda dice «${clase}»: ${leyenda}`);
      const fuente = await textoDe(page, 'tk-fuente');
      assert.ok(fuente.includes(LEYENDA_LITERAL), `la fuente dice literalmente «${LEYENDA_LITERAL}»: ${fuente}`);
      assert.match(await textoDe(page, 'tk-mes-nombre'), /diciembre/i);
      const letra = await page.evaluate(() => [...document.querySelectorAll('#tokens *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')).map((e) => ({ clase: e.className, px: parseFloat(getComputedStyle(e).fontSize) })));
      const chica = letra.filter((l) => l.px < PISO_LETRA_PX);
      assert.deepEqual(chica, [], `texto del panel por debajo de ${PISO_LETRA_PX} px`);
    });
  });

  test(`${vista} · Inicio: franja de 3 cifras de tokens (ahora, hoy y el mes) con su etiqueta`, async () => {
    await conPantalla({ ruta: RUTA_INICIO, ancho, alto }, async ({ page }) => {
      assert.equal(await page.isVisible('.hm-tokens'), true);
      assert.equal(await page.textContent('.hm-tokens .hm-etiqueta'), ETIQUETA_INICIO);
      assert.equal(await textoDe(page, 'home-tk-ahora'), AHORA_EJEMPLO);
      for (const id of ['home-tk-hoy', 'home-tk-mes']) assert.match(await textoDe(page, id), /^\d+(,\d)? (M|k|mil|MM)?/, `${id}: una cifra, no un texto de estado`);
      assert.match(await textoDe(page, 'home-tk-mes-rotulo'), /diciembre/i);
      assert.equal(await page.locator('.hm-tokens .hm-datos > .hm-dato').count(), 3);
      assert.equal(await page.getAttribute('.hm-tokens .hm-tarjeta-titulo a', 'href'), 'index.html');
    });
  });

  test(`${vista} · la cifra «Ahora» es idéntica en Inicio y en Control, con dato, «calculando…» y «sin dato» (nunca 0)`, async () => {
    const casos = /** @type {[string, string | undefined][]} */ ([
      [AHORA_EJEMPLO, undefined],
      ['calculando…', jsonCon((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; })],
      ['sin dato', jsonCon((o) => { o.tokens = null; })],
    ]);
    for (const [esperado, monitor] of casos) {
      /** @type {string[]} */ const vistas = [];
      for (const [ruta, id] of /** @type {[string, string][]} */ ([[RUTA_CONTROL, 'tk-ahora'], [RUTA_INICIO, 'home-tk-ahora']])) {
        await conPantalla({ ruta, ancho, alto, ...(monitor === undefined ? {} : { monitor }) }, async ({ page }) => { vistas.push(await textoDe(page, id)); });
      }
      assert.deepEqual(vistas, [esperado, esperado], `${vista}: «Ahora» en Control e Inicio con ${esperado}`);
      assert.notEqual(vistas[0], '0');
    }
  });

  test(`${vista} · con movimiento reducido no hay animaciones ni transiciones activas y las cifras salen sin esperar al reloj`, async () => {
    for (const ruta of [RUTA_CONTROL, RUTA_INICIO]) {
      await conPantalla({ ruta, ancho, alto, reducido: true }, async ({ page }) => {
        if (ruta === RUTA_CONTROL) for (const p of PLEGABLES) await page.click(`#${p}-boton`);
        await asentar();
        const m = await page.evaluate((selectores) => ({
          activas: document.getAnimations().map((a) => `${/** @type {any} */ (a.effect)?.target?.tagName}.${/** @type {any} */ (a.effect)?.target?.className?.baseVal ?? /** @type {any} */ (a.effect)?.target?.className}: ${/** @type {any} */ (a).animationName ?? /** @type {any} */ (a).transitionProperty}`),
          estilos: selectores.flatMap((s) => [...document.querySelectorAll(s)].map((e) => { const c = getComputedStyle(e); return { s, animacion: c.animationName, dur: c.animationDuration, transicion: c.transitionDuration }; })),
        }), ANIMADOS);
        assert.deepEqual(m.activas, [], `${ruta} ${ancho}: animaciones o transiciones activas con movimiento reducido`);
        const con = m.estilos.filter((e) => e.animacion !== 'none' || /[1-9]/.test(e.transicion.replace(/0(\.0+)?m?s/g, '')));
        assert.deepEqual(con, [], `${ruta} ${ancho}: elementos del rediseño con animación o transición declarada`);
        assert.ok(m.estilos.length > 0, 'se midió algún elemento animado del rediseño');
        assert.equal(await textoDe(page, ruta === RUTA_CONTROL ? 'tk-ahora' : 'home-tk-ahora'), AHORA_EJEMPLO, 'la cifra sale directa, sin cuenta');
      });
    }
  });

  test(`${vista} · control de la prueba de movimiento: sin la preferencia el rediseño sí anima (la prueba reducida no es vacía)`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto, reducido: false }, async ({ page }) => {
      const n = await page.evaluate(() => document.getAnimations().length);
      assert.ok(n > 0, 'con movimiento normal hay animaciones activas');
    });
  });

  test(`${vista} · la curva de «Ahora» conserva un ancho útil`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page }) => {
      const w = await page.evaluate(() => document.querySelector('.tk-chispa')?.getBoundingClientRect().width ?? 0);
      assert.ok(w >= MIN_CURVA_PX, `${vista}: la curva «Ahora» (.tk-chispa) mide ${w.toFixed(1)} px y el mínimo útil es ${MIN_CURVA_PX} px: la cifra y su unidad le quitan el ancho`);
    });
  });

  test(`${vista} · cifra parcial: con sin_leer 2 la leyenda se ve en Control y en Inicio sin desborde; con 0 no hay ningún texto «cifra parcial»`, async () => {
    const conDos = jsonCon((o) => { o.tokens.sin_leer = 2; });
    for (const [ruta, id] of /** @type {[string, string][]} */ ([[RUTA_CONTROL, 'tk-parcial'], [RUTA_INICIO, 'home-tk-parcial']])) {
      await conPantalla({ ruta, ancho, alto, monitor: conDos }, async ({ page, errores }) => {
        assert.equal(await textoDe(page, id), PARCIAL_DOS, `${vista} ${ruta}`);
        assert.equal(await page.isVisible(`#${id}`), true, `${vista} ${ruta}: la leyenda se ve`);
        const caja = await page.evaluate((/** @type {string} */ i) => { const r = /** @type {Element} */ (document.getElementById(i)).getBoundingClientRect(); return { izq: r.left, der: r.right, ancho: document.documentElement.clientWidth, alto: r.height }; }, id);
        assert.ok(caja.izq >= -0.5 && caja.der <= caja.ancho + 0.5, `${vista} ${ruta}: la leyenda se sale de la ventana (${JSON.stringify(caja)})`);
        assert.ok(caja.alto > 0, `${vista} ${ruta}: la leyenda tiene alto`);
        await sinDesborde(page, `${ruta} ${vista} con cifra parcial`);
        assert.notEqual(await textoDe(page, ruta === RUTA_CONTROL ? 'tk-hoy-total' : 'home-tk-hoy'), 'sin dato', 'el total sigue siendo una cifra');
        assert.deepEqual(errores, [], 'sin errores de la página');
      });
      await conPantalla({ ruta, ancho, alto }, async ({ page }) => {
        assert.equal(await page.evaluate(() => document.body.innerText.includes('cifra parcial')), false, `${vista} ${ruta}: con sin_leer 0 no hay texto «cifra parcial»`);
        assert.equal(await page.isVisible(`#${id}`), false);
        assert.equal(await textoDe(page, id), '');
      });
    }
  });

  test(`${vista} · cifra parcial con letra al 200 %: la leyenda de Control y de Inicio sigue dentro de la ventana, sin desborde horizontal`, async () => {
    const conDos = jsonCon((o) => { o.tokens.sin_leer = 2; });
    for (const [ruta, id] of /** @type {[string, string][]} */ ([[RUTA_CONTROL, 'tk-parcial'], [RUTA_INICIO, 'home-tk-parcial']])) {
      await conPantalla({ ruta, ancho, alto, monitor: conDos }, async ({ page }) => {
        // La CSP no admite estilos en línea: la letra raíz sube por CSSOM, como en barra-nav.e2e.mjs.
        await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        await asentar();
        assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px', 'la letra al 200 % se aplicó');
        assert.equal(await page.isVisible(`#${id}`), true, `${ruta} ${vista}: la leyenda sigue visible`);
        const caja = await page.evaluate((/** @type {string} */ i) => { const r = /** @type {Element} */ (document.getElementById(i)).getBoundingClientRect(); return { izq: r.left, der: r.right, ancho: document.documentElement.clientWidth }; }, id);
        assert.ok(caja.izq >= -0.5 && caja.der <= caja.ancho + 0.5, `${ruta} ${vista}: la leyenda se sale de la ventana con letra al 200 % (${JSON.stringify(caja)})`);
        await sinDesborde(page, `${ruta} ${vista} con letra al 200 %`);
      });
    }
  });

  test(`${vista} · la nota «${NOTA_CURVA}» se ve bajo la curva de «Ahora»`, async () => {
    await conPantalla({ ruta: RUTA_CONTROL, ancho, alto }, async ({ page }) => {
      assert.equal(await textoDe(page, 'tk-curva-nota'), NOTA_CURVA);
      assert.equal(await page.isVisible('#tk-curva-nota'), true);
      const m = await page.evaluate(() => {
        const curva = /** @type {Element} */ (document.querySelector('.tk-chispa')).getBoundingClientRect();
        const nota = /** @type {Element} */ (document.getElementById('tk-curva-nota')).getBoundingClientRect();
        return { debajo: nota.top >= curva.bottom - 0.5, izq: nota.left, der: nota.right, ancho: document.documentElement.clientWidth };
      });
      assert.equal(m.debajo, true, 'la nota está bajo la curva');
      assert.ok(m.izq >= -0.5 && m.der <= m.ancho + 0.5, 'la nota no se sale de la ventana');
    });
  });
}
