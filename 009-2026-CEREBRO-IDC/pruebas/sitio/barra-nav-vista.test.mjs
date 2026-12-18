// @ts-check
/** Vista de la barra de tableros: estructura accesible, aria-current solo en la pagina actual, todo texto con textContent. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { construirBarra, pintarVivo, reflejarInert, CLASES_BN } from '../../sitio/app/barra-nav-vista.mjs';
import { TABLEROS } from '../../sitio/app/tableros.mjs';
import { buscarSumideros } from './candado.mjs';
import { crearDocBarra } from './barra-doc.mjs';

const IDS = ['bn', 'bn-logo', 'bn-inicio', 'bn-operacion', 'bn-mapa', 'bn-vivo'];

/** @param {'inicio' | 'operacion' | 'mapa' | null} pagina */
function armar(pagina) {
  const d = crearDocBarra();
  const refs = construirBarra(d.doc, pagina);
  d.doc.body.appendChild(refs.barra);
  return { ...d, refs };
}

test('construirBarra: un <nav id="bn" aria-label="Tableros"> (no un segundo header) y no es region viva', () => {
  const { refs, doc } = armar('operacion');
  assert.equal(refs.barra.etiqueta, 'nav');
  assert.equal(refs.barra.getAttribute('id'), 'bn');
  assert.equal(refs.barra.getAttribute('aria-label'), 'Tableros');
  const todos = [refs.barra, ...refs.barra.descendientes()];
  assert.equal(todos.some((e) => e.etiqueta === 'header'), false);
  for (const e of todos) {
    assert.equal(e.getAttribute('aria-live'), null, 'sin aria-live');
    assert.equal(e.getAttribute('role'), null, 'sin roles que cambien la semantica');
  }
  assert.equal(doc.getElementById('bn'), refs.barra);
});

test('construirBarra: todos los ids del contrato existen una sola vez', () => {
  const { refs } = armar('mapa');
  const ids = [refs.barra, ...refs.barra.descendientes()].map((e) => e.getAttribute('id')).filter((i) => i !== null);
  assert.deepEqual([...ids].sort(), [...IDS].sort());
});

test('construirBarra: el logo es un enlace a ./ con el nombre accesible «Ir al inicio» y su dibujo esta oculto al lector', () => {
  const { refs } = armar('operacion');
  assert.equal(refs.logo.etiqueta, 'a');
  assert.equal(refs.logo.getAttribute('href'), './');
  assert.equal(refs.logo.getAttribute('aria-label'), 'Ir al inicio');
  const svg = refs.logo.descendientes().find((e) => e.etiqueta === 'svg');
  assert.ok(svg !== undefined, 'hay un svg dentro del logo');
  assert.equal(svg.getAttribute('aria-hidden'), 'true');
  assert.equal(svg.getAttribute('focusable'), 'false');
  const formas = svg.descendientes().map((e) => e.etiqueta);
  assert.ok(formas.filter((f) => f === 'circle').length >= 2, 'circulo y punto');
  assert.ok(formas.includes('path'), 'cruz');
});

test('construirBarra: tres enlaces con el href y el texto exactos de TABLEROS, en orden', () => {
  const { refs } = armar(null);
  assert.deepEqual(TABLEROS.map((t) => t.id), ['inicio', 'operacion', 'mapa']);
  const hrefs = TABLEROS.map((t) => refs.enlaces[t.id].getAttribute('href'));
  assert.deepEqual(hrefs, ['./', 'index.html', 'monitor.html']);
  const nombres = TABLEROS.map((t) => refs.enlaces[t.id].descendientes().find((e) => e.atributos.class === 'bn-texto')?.textContent);
  assert.deepEqual(nombres, ['Inicio', 'Control de operación', 'Mapa vivo']);
  for (const t of TABLEROS) assert.equal(refs.enlaces[t.id].getAttribute('id'), `bn-${t.id}`);
  const orden = refs.barra.descendientes().filter((e) => e.etiqueta === 'a').map((e) => e.getAttribute('id'));
  assert.deepEqual(orden, ['bn-logo', 'bn-inicio', 'bn-operacion', 'bn-mapa']);
});

test('construirBarra: aria-current="page" SOLO en el enlace de la pagina actual (y en ninguno si no se sabe cual es)', () => {
  for (const actual of /** @type {const} */ (['inicio', 'operacion', 'mapa'])) {
    const { refs } = armar(actual);
    for (const t of TABLEROS) assert.equal(refs.enlaces[t.id].getAttribute('aria-current'), t.id === actual ? 'page' : null, `${actual}/${t.id}`);
    assert.equal(refs.logo.getAttribute('aria-current'), null);
    const conCurrent = refs.barra.descendientes().filter((e) => e.getAttribute('aria-current') !== null);
    assert.equal(conCurrent.length, 1, actual);
  }
  const { refs } = armar(null);
  assert.equal(refs.barra.descendientes().filter((e) => e.getAttribute('aria-current') !== null).length, 0);
});

test('construirBarra: cada tablero lleva su tecla en una pastilla oculta al lector y la anuncia con aria-keyshortcuts', () => {
  const { refs } = armar('inicio');
  for (const t of TABLEROS) {
    const enlace = refs.enlaces[t.id];
    assert.equal(enlace.getAttribute('aria-keyshortcuts'), t.tecla);
    const pastilla = enlace.descendientes().find((e) => e.atributos.class === 'bn-tecla');
    assert.equal(pastilla?.textContent, t.tecla);
    assert.equal(pastilla?.getAttribute('aria-hidden'), 'true');
  }
});

test('construirBarra: todas las clases son de la lista cerrada con prefijo bn- y no choca con .barra, .punto ni #barra-estado', () => {
  const { refs } = armar('mapa');
  const usadas = new Set([refs.barra, ...refs.barra.descendientes()].flatMap((e) => (e.atributos.class ?? '').split(' ').filter((c) => c !== '')));
  assert.ok(usadas.size >= 8);
  for (const c of usadas) assert.ok(CLASES_BN.includes(c), c);
  for (const c of CLASES_BN) assert.match(c, /^bn(?:-[a-z]+)*$/, c);
  assert.equal([...usadas].some((c) => ['barra', 'punto', 'barra-estado'].includes(c)), false);
});

test('pintarVivo: escribe el texto con textContent y marca SIN DATOS con su clase; En vivo la quita', () => {
  const { refs, escrituras } = armar('inicio');
  pintarVivo(refs, { texto: 'En vivo · foto de 10:20' });
  assert.equal(refs.vivo.todoElTexto().trim(), 'En vivo · foto de 10:20');
  assert.ok(escrituras.includes('En vivo · foto de 10:20'));
  assert.equal(refs.vivo.atributos.class.includes('bn-sin-datos'), false);
  pintarVivo(refs, { texto: 'SIN DATOS' });
  assert.equal(refs.vivo.todoElTexto().trim(), 'SIN DATOS');
  assert.ok(refs.vivo.atributos.class.includes('bn-sin-datos'));
  pintarVivo(refs, { texto: 'En vivo · foto de 10:21' });
  assert.equal(refs.vivo.atributos.class.includes('bn-sin-datos'), false);
});

test('pintarVivo: un texto con HTML se pinta como texto (no hay innerHTML: el documento falso lo habria lanzado)', () => {
  const { refs } = armar('inicio');
  pintarVivo(refs, { texto: '<img src=x onerror=alert(1)>' });
  assert.equal(refs.vivo.todoElTexto().trim(), '<img src=x onerror=alert(1)>');
  assert.equal(refs.vivo.descendientes().some((e) => e.etiqueta === 'img'), false);
});

test('reflejarInert: si el fondo queda inert por un panel abierto la barra tambien; al cerrarse, deja de serlo', () => {
  const d = crearDocBarra({ ids: ['fondo'] });
  const refs = construirBarra(d.doc, 'operacion');
  const fondo = d.el('fondo');
  reflejarInert(fondo, refs.barra);
  assert.equal(refs.barra.getAttribute('inert'), null);
  fondo.setAttribute('inert', '');
  reflejarInert(fondo, refs.barra);
  assert.notEqual(refs.barra.getAttribute('inert'), null);
  fondo.removeAttribute('inert');
  reflejarInert(fondo, refs.barra);
  assert.equal(refs.barra.getAttribute('inert'), null);
});

test('reflejarInert (N2): el mismo fondo se refleja en TODOS los destinos (barra y salto): se ponen y se quitan juntos', () => {
  const d = crearDocBarra({ ids: ['fondo'] });
  const refs = construirBarra(d.doc, 'operacion');
  const salto = d.doc.createElement('a');
  const fondo = d.el('fondo');
  reflejarInert(fondo, refs.barra, salto);
  assert.deepEqual([refs.barra.getAttribute('inert'), salto.getAttribute('inert')], [null, null]);
  fondo.setAttribute('inert', '');
  reflejarInert(fondo, refs.barra, salto);
  assert.notEqual(refs.barra.getAttribute('inert'), null);
  assert.notEqual(salto.getAttribute('inert'), null);
  fondo.removeAttribute('inert');
  reflejarInert(fondo, refs.barra, salto);
  assert.deepEqual([refs.barra.getAttribute('inert'), salto.getAttribute('inert')], [null, null]);
});

test('reflejarInert (N2): un destino ausente (null, sin salto en la pagina) no impide reflejar los demás ni lanza', () => {
  const d = crearDocBarra({ ids: ['fondo'] });
  const refs = construirBarra(d.doc, 'operacion');
  const fondo = d.el('fondo');
  fondo.setAttribute('inert', '');
  assert.doesNotThrow(() => reflejarInert(fondo, null, refs.barra, /** @type {any} */ ({})));
  assert.notEqual(refs.barra.getAttribute('inert'), null);
  assert.doesNotThrow(() => reflejarInert(fondo));
});

test('reflejarInert: sin fondo o sin barra no lanza', () => {
  const { refs } = armar('inicio');
  assert.doesNotThrow(() => reflejarInert(null, refs.barra));
  assert.doesNotThrow(() => reflejarInert(/** @type {any} */ ({}), null));
});

test('el codigo de la vista no tiene ningun sumidero (innerHTML, estilos, red ajena...) ni escribe texto por otra via', () => {
  const fuente = readFileSync(new URL('../../sitio/app/barra-nav-vista.mjs', import.meta.url), 'utf8');
  assert.deepEqual(buscarSumideros('app/barra-nav-vista.mjs', fuente), []);
  assert.equal(/\.(?:innerText|nodeValue|data)\s*=[^=]/.test(fuente), false);
  assert.equal(/createTextNode|append\(\s*['"`]/.test(fuente), false);
  assert.match(fuente, /\.textContent = /);
});
