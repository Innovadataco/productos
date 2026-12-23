// @ts-check
/**
 * Contrato v0.4.3: `tokens.sin_leer` > 0 hace que Control de operación (panel de tokens) y el Inicio (franja de tokens) digan,
 * en texto visible, «cifra parcial · N archivos sin leer» (singular con 1). Con 0, en «calculando», en «sin dato» y en cualquier
 * bloque sin el campo no aparece nada: el nodo queda `oculto` y sin texto. El total nunca se vuelve «sin dato» por esto.
 * Además, la nota fija bajo la curva de «Ahora»: «La curva empieza al abrir la página.».
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarHome } from '../../sitio/app/home-app.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { leyendaParcial } from '../../sitio/app/tokens-modelo.mjs';
import { crearDocHome } from './home-doc.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const HTML_HOME = readFileSync(new URL('../../sitio/home.html', import.meta.url), 'utf8');
const AHORA = Date.parse('2026-12-17T10:22:00-05:00');
const NOTA_CURVA = 'La curva empieza al abrir la página.';

/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
const temporizador = () => (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
/** @param {(t: any) => any} cambio @returns {string} */
const conTokens = (cambio) => { const o = JSON.parse(TEXTO); o.tokens = cambio(o.tokens); return JSON.stringify(o); };
/** @param {number} n @returns {string} */
const conSinLeer = (n) => conTokens((t) => ({ ...t, sin_leer: n }));

/** Monta las dos pantallas y devuelve lo que dicen y si lo muestran. @param {string} cuerpo */
async function montar(cuerpo) {
  const inicio = crearDocHome();
  const home = iniciarHome({ doc: inicio.doc, pedir: respuesta(cuerpo), ahora: () => AHORA, unaVez: temporizador(), cadaIntervalo: temporizador(), leerUltimo: () => null });
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo), unaVez: temporizador() });
  await home.ciclo.espera();
  await tokens.ciclo.espera();
  const c = /** @type {any} */ (control.elementos.get('tk-parcial'));
  const h = inicio.el('home-tk-parcial');
  return {
    control: { texto: c.textContent, oculto: c.clases.has('oculto'), total: control.elementos.get('tk-hoy-total')?.textContent, ahora: control.elementos.get('tk-ahora')?.textContent },
    inicio: { texto: h.textContent, oculto: h.classes.has('oculto'), total: inicio.el('home-tk-hoy').textContent, ahora: inicio.el('home-tk-ahora').textContent },
  };
}

test('leyendaParcial: texto exacto con N > 1, singular con 1, y vacío con 0, sin el campo, calculando, null o valores que no son enteros ≥ 0', () => {
  const dato = (/** @type {unknown} */ n) => ({ calculando: false, sinLeer: n });
  assert.equal(leyendaParcial(dato(3)), 'cifra parcial · 3 archivos sin leer');
  assert.equal(leyendaParcial(dato(2)), 'cifra parcial · 2 archivos sin leer');
  assert.equal(leyendaParcial(dato(1)), 'cifra parcial · 1 archivo sin leer');
  assert.equal(leyendaParcial(dato(1234)), 'cifra parcial · 1234 archivos sin leer');
  for (const n of [0, -1, 1.5, '3', null, undefined, Number.NaN, Infinity]) assert.equal(leyendaParcial(dato(n)), '', `sin_leer ${String(n)}`);
  assert.equal(leyendaParcial({ calculando: true, sinLeer: 3 }), '', 'calculando no lleva leyenda');
  assert.equal(leyendaParcial(null), '');
  assert.equal(leyendaParcial(undefined), '');
  assert.equal(leyendaParcial('texto'), '');
});

test('sin_leer 3: Control e Inicio dicen «cifra parcial · 3 archivos sin leer», visible, y el total sigue siendo una cifra', async () => {
  const v = await montar(conSinLeer(3));
  for (const [nombre, pantalla] of Object.entries(v)) {
    assert.equal(pantalla.texto, 'cifra parcial · 3 archivos sin leer', nombre);
    assert.equal(pantalla.oculto, false, `${nombre}: visible`);
    assert.notEqual(pantalla.total, 'sin dato', `${nombre}: el total no se vuelve «sin dato»`);
    assert.match(pantalla.total ?? '', /^\d/, `${nombre}: el total es una cifra`);
    assert.equal(pantalla.ahora, '284.000', `${nombre}: «Ahora» sigue igual`);
  }
});

test('sin_leer 1: singular en las dos pantallas', async () => {
  const v = await montar(conSinLeer(1));
  assert.equal(v.control.texto, 'cifra parcial · 1 archivo sin leer');
  assert.equal(v.inicio.texto, 'cifra parcial · 1 archivo sin leer');
  assert.equal(v.control.oculto, false);
  assert.equal(v.inicio.oculto, false);
});

test('sin_leer 0, «calculando», null y un bloque sin el campo: ni leyenda ni texto, el nodo queda oculto', async () => {
  const casos = /** @type {[string, string][]} */ ([
    ['sin_leer 0', conSinLeer(0)],
    ['calculando', conTokens(() => ({ fuente: 'claude-code-mac', calculando: true }))],
    ['calculando con sin_leer ajeno', conTokens(() => ({ fuente: 'claude-code-mac', calculando: true, sin_leer: 4 }))],
    ['null', conTokens(() => null)],
    ['monitor ilegible', 'no es json'],
  ]);
  for (const [caso, cuerpo] of casos) {
    const v = await montar(cuerpo);
    for (const [nombre, pantalla] of Object.entries(v)) {
      assert.equal(pantalla.texto, '', `${caso} · ${nombre}: sin texto`);
      assert.equal(pantalla.oculto, true, `${caso} · ${nombre}: oculto`);
    }
  }
});

test('la leyenda se retira cuando la lectura siguiente ya no la trae (de 2 archivos a 0)', async () => {
  const control = crearDocFalso();
  let cuerpo = conSinLeer(2);
  /** @type {(() => void)[]} */ const pendientes = [];
  const tokens = iniciarTokens({ doc: control.doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }), unaVez: (fn) => { pendientes.push(fn); return () => {}; } });
  await tokens.ciclo.espera();
  const el = /** @type {any} */ (control.elementos.get('tk-parcial'));
  assert.equal(el.textContent, 'cifra parcial · 2 archivos sin leer');
  cuerpo = conSinLeer(0);
  tokens.ciclo.visibilidad();
  pendientes.splice(0).forEach((fn) => fn());
  await tokens.ciclo.espera();
  if (el.textContent !== '') { pendientes.splice(0).forEach((fn) => fn()); await tokens.ciclo.espera(); }
  assert.equal(el.textContent, '');
  assert.equal(el.clases.has('oculto'), true);
});

test('index.html: el nodo de la leyenda parcial parte oculto y vacío, dentro del panel de tokens; home.html igual dentro de la tarjeta de tokens', () => {
  const panel = /<section class="panel tk-panel" id="tokens"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
  assert.match(panel, /<p class="tk-parcial oculto" id="tk-parcial"><\/p>/);
  const tarjeta = /<article class="hm-tarjeta hm-tokens"[\s\S]*?<\/article>/.exec(HTML_HOME)?.[0] ?? '';
  assert.match(tarjeta, /<p class="tk-parcial oculto" id="home-tk-parcial"><\/p>/);
});

test('index.html: la nota fija «La curva empieza al abrir la página.» está bajo la curva de «Ahora»', () => {
  assert.equal(HTML.split(NOTA_CURVA).length - 1, 1, 'aparece una sola vez');
  const panel = /<section class="panel tk-panel" id="tokens"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
  assert.match(panel, new RegExp(`</svg>\\s*<p class="tk-unidad" id="tk-curva-nota">${NOTA_CURVA}</p>`));
  const doc = crearDocFalso().elementos.get('tk-curva-nota');
  assert.ok(doc, 'el nodo existe con su id');
});

test('la nota de la curva no toca la leyenda de la fuente, que sigue diciendo «solo Claude Code de este Mac; no es el cupo del plan»', () => {
  const fuente = /<p class="tk-fuente" id="tk-fuente">([\s\S]*?)<\/p>/.exec(HTML)?.[1] ?? '';
  assert.ok(fuente.includes('solo Claude Code de este Mac; no es el cupo del plan'));
  assert.equal(fuente.includes(NOTA_CURVA), false);
});
