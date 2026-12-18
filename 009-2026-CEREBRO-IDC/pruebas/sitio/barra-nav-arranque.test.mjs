// @ts-check
/** Arranque de la barra: inserta la barra, guarda el ultimo tablero, navega con las teclas y mantiene «En vivo» (G2: index.html no pide la foto). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarBarra } from '../../sitio/app/barra-nav.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { CLAVE_ULTIMO } from '../../sitio/app/ultimo-tablero.mjs';
import { SIN_DATOS_MS } from '../../sitio/app/barra.mjs';
import { PLAZO_LECTURA_MS } from '../../sitio/app/monitor-ciclo.mjs';
import { leerGenerada, MS_MINUTO } from '../../sitio/app/hora.mjs';
import { crearDocBarra, tecla } from './barra-doc.mjs';

const TEXTO_FOTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const GENERADA = JSON.parse(TEXTO_FOTO).generada;
const EPOCA = /** @type {any} */ (leerGenerada(GENERADA)).epocaMs;

/**
 * @param {{ids: string[], respuestas?: Array<() => any>, ahoraMs?: number}} p
 */
function montar({ ids, respuestas = [], ahoraMs = EPOCA }) {
  const d = crearDocBarra({ ids });
  const e = {
    ahoraMs, navegados: /** @type {string[]} */ ([]), pedidas: /** @type {[string, any][]} */ ([]), guardado: /** @type {[string, string][]} */ ([]),
    tics: /** @type {{fn: () => void, ms: number, vivo: boolean}[]} */ ([]), plazos: /** @type {{fn: () => void, ms: number, vivo: boolean}[]} */ ([]), observadores: /** @type {{el: any, fn: () => void, opciones: any, vivo: boolean}[]} */ ([]), cola: [...respuestas],
  };
  const almacen = { getItem: () => null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { e.guardado.push([k, v]); } };
  const barra = iniciarBarra({
    doc: d.doc,
    pedir: async (/** @type {string} */ url, /** @type {any} */ opciones) => { e.pedidas.push([url, opciones]); const r = e.cola.shift(); return (r ?? (() => new Response(TEXTO_FOTO)))(); },
    validar: validarFoto,
    ahora: () => e.ahoraMs,
    cada: (fn, ms) => { const t = { fn, ms, vivo: true }; e.tics.push(t); return () => { t.vivo = false; }; },
    unaVez: (fn, ms) => { const t = { fn, ms, vivo: true }; e.plazos.push(t); return () => { t.vivo = false; }; },
    navegar: (href) => { e.navegados.push(href); },
    observar: (el, fn, opciones) => { const o = { el, fn, opciones, vivo: true }; e.observadores.push(o); return () => { o.vivo = false; }; },
    almacen: () => almacen,
  });
  return { ...d, e, barra };
}

/** Deja que corran las promesas pendientes. */
const quietud = () => new Promise((r) => setImmediate(r));

test('la barra se inserta como PRIMER hijo de body, con la pagina actual marcada', () => {
  const { doc, barra } = montar({ ids: ['titulo-pagina', 'barra-estado'] });
  assert.equal(doc.body.firstChild, barra.refs.barra);
  assert.equal(barra.refs.enlaces.operacion.getAttribute('aria-current'), 'page');
  assert.equal(barra.refs.enlaces.mapa.getAttribute('aria-current'), null);
});

test('ultimo tablero: operacion y mapa se guardan con cerebro.ultimo; inicio y paginas desconocidas no', () => {
  assert.deepEqual(montar({ ids: ['titulo-pagina', 'barra-estado'] }).e.guardado, [[CLAVE_ULTIMO, 'operacion']]);
  assert.deepEqual(montar({ ids: ['mv-titulo'] }).e.guardado, [[CLAVE_ULTIMO, 'mapa']]);
  assert.deepEqual(montar({ ids: ['home-saludo'] }).e.guardado, []);
  assert.deepEqual(montar({ ids: ['otra'] }).e.guardado, []);
});

test('G3: un solo keydown, en la barra (no en el documento): con el foco en la barra, 1 en el Home va a index.html, 2 al Mapa, 0 en el Mapa al Home; la tecla de la pagina actual no recarga', () => {
  const home = montar({ ids: ['home-saludo'] });
  assert.equal(home.oyentes.keydown, undefined, 'el documento no escucha teclas');
  assert.equal(home.barra.refs.barra.oyentes.keydown.length, 1);
  home.barra.refs.barra.disparar('keydown', tecla('1'));
  home.barra.refs.barra.disparar('keydown', tecla('2'));
  home.barra.refs.barra.disparar('keydown', tecla('0'));
  assert.deepEqual(home.e.navegados, ['index.html', 'monitor.html']);
  const mapa = montar({ ids: ['mv-titulo'] });
  mapa.barra.refs.barra.disparar('keydown', tecla('0'));
  mapa.barra.refs.barra.disparar('keydown', tecla('2'));
  assert.deepEqual(mapa.e.navegados, ['./']);
});

test('G3: las teclas 0, 1 y 2 que llegan al documento (foco fuera de la barra) no navegan', () => {
  const m = montar({ ids: ['home-saludo'] });
  for (const k of ['0', '1', '2']) m.doc.disparar('keydown', tecla(k));
  assert.deepEqual(m.e.navegados, []);
});

test('las teclas con modificador, en un input, con otra tecla o con un panel abierto no navegan', () => {
  const m = montar({ ids: ['home-saludo', 'fondo'] });
  const nav = m.barra.refs.barra;
  nav.disparar('keydown', tecla('1', { ctrlKey: true }));
  nav.disparar('keydown', tecla('1', { target: Object.assign(m.doc.createElement('input'), {}) }));
  nav.disparar('keydown', tecla('Escape'));
  nav.disparar('keydown', tecla('3'));
  m.el('fondo').setAttribute('inert', '');
  nav.disparar('keydown', tecla('1'));
  m.el('fondo').removeAttribute('inert');
  assert.deepEqual(m.e.navegados, []);
  nav.disparar('keydown', tecla('1'));
  assert.deepEqual(m.e.navegados, ['index.html']);
});

test('Home y Mapa leen foto.json al arrancar (sin redirigir a login) y luego cada 60 s; muestran «En vivo · foto de HH:MM»', async () => {
  const m = montar({ ids: ['mv-titulo'] });
  await quietud();
  assert.equal(m.e.pedidas.length, 1);
  assert.equal(m.e.pedidas[0][0], 'foto.json');
  assert.equal(m.e.pedidas[0][1].redirect, 'error');
  assert.equal(m.e.pedidas[0][1].cache, 'no-store');
  assert.match(m.el('bn-vivo').todoElTexto(), /En vivo · foto de \d\d:\d\d/);
  assert.equal(m.e.tics.length, 1);
  assert.equal(m.e.tics[0].ms, MS_MINUTO);
  m.e.tics[0].fn();
  await quietud();
  assert.equal(m.e.pedidas.length, 2);
});

test('si la foto no se puede leer o la sesion cayo (401), dice SIN DATOS y NO redirige', async () => {
  const m = montar({ ids: ['home-saludo'], respuestas: [() => new Response('no', { status: 401 })] });
  await quietud();
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
  assert.deepEqual(m.e.navegados, [], 'un 401 no lleva a login');
  const n = montar({ ids: ['mv-titulo'], respuestas: [() => { throw new Error('red'); }] });
  await quietud();
  assert.equal(n.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
  const o = montar({ ids: ['mv-titulo'], respuestas: [() => new Response('{"no":"foto"}')] });
  await quietud();
  assert.equal(o.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
});

test('con la ultima foto buena, a SIN_DATOS_MS sigue en vivo y un milisegundo despues es SIN DATOS aunque la lectura falle', async () => {
  const m = montar({ ids: ['mv-titulo'], respuestas: [() => new Response(TEXTO_FOTO), () => new Response('x', { status: 500 }), () => new Response('x', { status: 500 })] });
  await quietud();
  m.e.ahoraMs = EPOCA + SIN_DATOS_MS;
  m.e.tics[0].fn();
  await quietud();
  assert.match(m.el('bn-vivo').todoElTexto(), /En vivo/);
  m.e.ahoraMs = EPOCA + SIN_DATOS_MS + 1;
  m.e.tics[0].fn();
  await quietud();
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
});

const NUNCA = () => new Promise(() => {});

test('M-1: una lectura de foto.json que nunca responde lleva un plazo de 10 s (se aborta su signal) y no deja la barra congelada', async () => {
  const m = montar({ ids: ['mv-titulo'], respuestas: [() => new Response(TEXTO_FOTO), NUNCA] });
  await quietud();
  assert.ok(m.e.pedidas[0][1].signal instanceof AbortSignal, 'la lectura lleva signal');
  assert.deepEqual(m.e.plazos.filter((t) => t.vivo).map((t) => t.ms), [], 'la lectura buena ya cancelo su plazo');
  m.e.tics[0].fn();
  await quietud();
  const colgada = m.e.pedidas[1][1].signal;
  assert.equal(colgada.aborted, false);
  const plazo = m.e.plazos.filter((t) => t.vivo);
  assert.deepEqual(plazo.map((t) => t.ms), [PLAZO_LECTURA_MS]);
  plazo[0].fn();
  await quietud();
  assert.equal(colgada.aborted, true, 'vencido el plazo se aborta la peticion');
  m.e.tics[0].fn();
  await quietud();
  assert.equal(m.e.pedidas.length, 3, 'liberada la lectura colgada, el siguiente tick vuelve a leer');
});

test('M-1: con una lectura colgada, cada tick repinta la edad: a SIN_DATOS_MS sigue En vivo y despues dice SIN DATOS', async () => {
  const m = montar({ ids: ['home-saludo'], respuestas: [() => new Response(TEXTO_FOTO), NUNCA] });
  await quietud();
  m.e.ahoraMs = EPOCA + MS_MINUTO;
  m.e.tics[0].fn();
  await quietud();
  assert.match(m.el('bn-vivo').todoElTexto(), /En vivo/);
  m.e.ahoraMs = EPOCA + SIN_DATOS_MS + 1;
  m.e.tics[0].fn();
  await quietud();
  assert.equal(m.e.pedidas.length, 2, 'no se lanzo otra lectura mientras la colgada sigue en curso');
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
});

test('B-2: con la pestaña oculta la barra no lee foto.json; al volver a verse lee al instante', async () => {
  const m = montar({ ids: ['mv-titulo'] });
  await quietud();
  assert.equal(m.e.pedidas.length, 1);
  m.doc.hidden = true;
  m.e.tics[0].fn();
  m.e.tics[0].fn();
  await quietud();
  assert.equal(m.e.pedidas.length, 1, 'oculta: ninguna lectura');
  m.doc.hidden = false;
  m.doc.disparar('visibilitychange', {});
  await quietud();
  assert.equal(m.e.pedidas.length, 2, 'visible de nuevo: lee');
});

test('B-2: si la pestaña nace oculta no lee; al verse, lee', async () => {
  const d = crearDocBarra({ ids: ['home-saludo'] });
  d.doc.hidden = true;
  const pedidas = /** @type {string[]} */ ([]);
  iniciarBarra({ doc: d.doc, pedir: async (/** @type {string} */ u) => { pedidas.push(u); return new Response(TEXTO_FOTO); }, validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: () => () => {}, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  await quietud();
  assert.deepEqual(pedidas, []);
  d.doc.hidden = false;
  d.doc.disparar('visibilitychange', {});
  await quietud();
  assert.deepEqual(pedidas, ['foto.json']);
});

test('M2: la barra se inserta DESPUES del enlace «Saltar al contenido» cuando es el primer hijo de body', () => {
  const d = crearDocBarra({ ids: ['home-saludo'] });
  const salto = d.doc.createElement('a');
  salto.setAttribute('class', 'saltar');
  salto.setAttribute('href', '#principal');
  d.doc.body.insertBefore(salto, d.doc.body.firstChild);
  const barra = iniciarBarra({ doc: d.doc, pedir: async () => new Response(TEXTO_FOTO), validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: () => () => {}, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  assert.equal(d.doc.body.hijos[0], salto, 'el salto sigue primero');
  assert.equal(d.doc.body.hijos[1], barra.refs.barra, 'la barra va justo despues');
});

test('G2: en index.html la barra NO pide nada; copia el estado de #barra-estado con un observador de solo lectura', async () => {
  const m = montar({ ids: ['titulo-pagina', 'barra-estado', 'fondo'] });
  await quietud();
  assert.equal(m.e.pedidas.length, 0, 'ni foto.json ni nada');
  assert.equal(m.e.tics.length, 0, 'sin temporizador de lectura');
  const obs = m.e.observadores.find((o) => o.el === m.el('barra-estado'));
  assert.ok(obs !== undefined);
  assert.deepEqual({ ...obs.opciones }, { childList: true, characterData: true, subtree: true });
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), '', 'vacio hasta que la pagina pinte');
  m.el('barra-estado').textContent = 'EN VIVO · foto 10:20';
  obs.fn();
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), 'En vivo · foto de 10:20');
  m.el('barra-estado').textContent = 'SIN DATOS DESDE 10:20';
  obs.fn();
  assert.equal(m.el('bn-vivo').todoElTexto().trim(), 'SIN DATOS');
  assert.equal(m.el('barra-estado').textContent, 'SIN DATOS DESDE 10:20', 'no escribe en la pagina');
});

test('G2: si #barra-estado ya trae texto al arrancar, se copia de entrada', () => {
  const d = crearDocBarra({ ids: ['titulo-pagina', 'barra-estado'] });
  d.el('barra-estado').textContent = 'RECONECTANDO · foto 08:45';
  iniciarBarra({ doc: d.doc, pedir: async () => { throw new Error('no debe pedir'); }, validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: () => () => {}, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  assert.equal(d.el('bn-vivo').todoElTexto().trim(), 'Reconectando · foto de 08:45', 'B9: la consola reconectando no se muestra como En vivo');
});

test('con un panel abierto la barra queda inert (se observa el atributo inert de #fondo y de #mv-fondo); al cerrar vuelve', () => {
  for (const [pagina, fondo] of [['titulo-pagina', 'fondo'], ['mv-titulo', 'mv-fondo']]) {
    const m = montar({ ids: [pagina, fondo, 'barra-estado'] });
    const obs = m.e.observadores.find((o) => o.el === m.el(fondo));
    assert.ok(obs !== undefined, fondo);
    assert.deepEqual({ ...obs.opciones }, { attributes: true, attributeFilter: ['inert'] });
    assert.equal(m.el('bn').getAttribute('inert'), null);
    m.el(fondo).setAttribute('inert', '');
    obs.fn();
    assert.notEqual(m.el('bn').getAttribute('inert'), null, fondo);
    m.el(fondo).removeAttribute('inert');
    obs.fn();
    assert.equal(m.el('bn').getAttribute('inert'), null, fondo);
  }
});

/** Documento con el salto como primer hijo de body (como en las tres paginas). @param {string[]} ids */
function montarConSalto(ids) {
  const d = crearDocBarra({ ids });
  const salto = d.doc.createElement('a');
  salto.setAttribute('class', 'saltar');
  salto.setAttribute('href', '#principal');
  d.doc.body.insertBefore(salto, d.doc.body.firstChild);
  const observadores = /** @type {{el: any, fn: () => void}[]} */ ([]);
  iniciarBarra({ doc: d.doc, pedir: async () => new Response(TEXTO_FOTO), validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: (el, fn) => { observadores.push({ el, fn }); return () => {}; }, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  return { ...d, salto, observadores };
}

test('N2: con un panel abierto el enlace «Saltar al contenido» tambien queda inert (igual que la barra); al cerrar se libera', () => {
  for (const [pagina, fondo] of [['titulo-pagina', 'fondo'], ['mv-titulo', 'mv-fondo']]) {
    const m = montarConSalto([pagina, fondo, 'barra-estado']);
    const obs = m.observadores.find((o) => o.el === m.el(fondo));
    assert.ok(obs !== undefined, fondo);
    assert.equal(m.salto.getAttribute('inert'), null, `${fondo}: libre al arrancar`);
    m.el(fondo).setAttribute('inert', '');
    obs.fn();
    assert.notEqual(m.salto.getAttribute('inert'), null, `${fondo}: el salto queda inert`);
    assert.notEqual(m.el('bn').getAttribute('inert'), null, `${fondo}: y la barra tambien`);
    m.el(fondo).removeAttribute('inert');
    obs.fn();
    assert.equal(m.salto.getAttribute('inert'), null, `${fondo}: el salto se libera`);
    assert.equal(m.el('bn').getAttribute('inert'), null, `${fondo}: y la barra tambien`);
  }
});

test('N2: si la pagina arranca con el panel ya abierto, el salto nace inert; una pagina sin salto (o con el salto fuera de body) no lanza', () => {
  const d = crearDocBarra({ ids: ['titulo-pagina', 'fondo', 'barra-estado'] });
  d.el('fondo').setAttribute('inert', '');
  const salto = d.doc.createElement('a');
  salto.setAttribute('href', '#principal');
  d.doc.body.insertBefore(salto, d.doc.body.firstChild);
  iniciarBarra({ doc: d.doc, pedir: async () => new Response(TEXTO_FOTO), validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: () => () => {}, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  assert.notEqual(salto.getAttribute('inert'), null);
  assert.doesNotThrow(() => montar({ ids: ['titulo-pagina', 'fondo', 'barra-estado'] }));
  const anidado = crearDocBarra({ ids: ['mv-titulo', 'mv-fondo'] });
  const envoltorio = anidado.el('mv-titulo');
  const enHijo = anidado.doc.createElement('a');
  enHijo.setAttribute('href', '#principal');
  envoltorio.appendChild(enHijo);
  anidado.el('mv-fondo').setAttribute('inert', '');
  iniciarBarra({ doc: anidado.doc, pedir: async () => new Response(TEXTO_FOTO), validar: validarFoto, ahora: () => EPOCA, cada: () => () => {}, unaVez: () => () => {}, navegar: () => {}, observar: () => () => {}, almacen: () => ({ getItem: () => null, setItem: () => {} }) });
  assert.equal(enHijo.getAttribute('inert'), null, 'solo el salto hijo de body se refleja (misma regla que la posicion de la barra)');
});

test('detener: cancela el temporizador y los observadores', async () => {
  const m = montar({ ids: ['mv-titulo', 'mv-fondo'] });
  await quietud();
  m.barra.detener();
  assert.equal(m.e.tics.every((t) => !t.vivo), true);
  assert.equal(m.e.observadores.every((o) => !o.vivo), true);
});

test('importar el modulo fuera de un navegador no arranca nada ni lanza', async () => {
  const modulo = await import('../../sitio/app/barra-nav.mjs');
  assert.equal(typeof modulo.iniciarBarra, 'function');
});
