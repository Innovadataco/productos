// @ts-check
/**
 * monitor-6, «esquema distinto» solo cuando de verdad lo es. `leerMonitor` y la pagina del Mapa vivo:
 *  - un cuerpo que no es un objeto (null, arreglo, numero, texto) o un objeto SIN el campo `esquema` ({}) NO es «otro esquema»: es una lectura que no sirve
 *    y recibe el motivo generico (el mismo del JSON roto) y el aviso generico de lectura fallida;
 *  - «esquema distinto» (y su aviso propio) solo cuando `esquema` EXISTE y es un valor distinto de MONITOR_VERSION (otro texto, un numero, null);
 *  - en los dos casos los datos del cuerpo no se pintan y la pagina se recupera sola en la siguiente lectura valida.
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarMonitor, AVISO_LECTURA, AVISO_ESQUEMA } from '../../sitio/app/monitor-app.mjs';
import { leerMonitor, MOTIVO_ESQUEMA_DISTINTO } from '../../sitio/app/monitor-modelo.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MARCA_NUEVA = 'Marca del monitor valido que sigue';
const MOTIVO_JSON_ROTO = (() => { const r = leerMonitor('{"esquema": "monitor-6", '); assert.equal(r.ok, false); return r.ok ? '' : r.motivo; })();

/** Cuerpos que no son «otro esquema»: sin objeto o sin `esquema`. */
const NO_ES_UN_ESQUEMA = ['null', '[]', '{}', '5', '"x"', 'true', '[{"esquema":"monitor-5"}]', '{"proyectos":[]}', '{"generado":"2026-12-30T10:00:00Z","proyectos":[]}'];
/** Cuerpos con `esquema` presente y distinto de monitor-6. */
const OTRO_ESQUEMA = ['{"esquema":"monitor-5"}', '{"esquema":7}', '{"esquema":null}', '{"esquema":""}', '{"esquema":"Monitor-6"}', '{"esquema":["monitor-6"]}', '{"esquema":{"v":"monitor-6"}}'];

const cuerpoValido = (/** @type {string} */ titulo) => { const o = JSON.parse(TEXTO); o.proyectos[4].titulo = titulo; return JSON.stringify(o); };

test('leerMonitor: null, [], {}, 5 y "x" (y otras formas sin objeto o sin `esquema`) dan el motivo generico del JSON roto, NO «esquema distinto»', () => {
  for (const cuerpo of NO_ES_UN_ESQUEMA) {
    const r = leerMonitor(cuerpo);
    assert.equal(r.ok, false, cuerpo);
    assert.notEqual(r.ok ? '' : r.motivo, MOTIVO_ESQUEMA_DISTINTO, `${cuerpo} no es otro esquema`);
    assert.equal(r.ok ? '' : r.motivo, MOTIVO_JSON_ROTO, `${cuerpo}: el motivo es el generico de lectura`);
  }
});

test('leerMonitor: {esquema:"monitor-5"}, {esquema:7} y todo `esquema` presente y distinto de monitor-6 dan «esquema distinto»', () => {
  for (const cuerpo of OTRO_ESQUEMA) assert.deepEqual(leerMonitor(cuerpo), { ok: false, motivo: MOTIVO_ESQUEMA_DISTINTO }, cuerpo);
  assert.equal(MOTIVO_ESQUEMA_DISTINTO, 'esquema distinto');
});

test('leerMonitor: lo que no cambia: monitor-6 sin proyectos es «faltan los proyectos», y vacio, tope y no-JSON conservan su motivo', () => {
  assert.deepEqual(leerMonitor('{"esquema":"monitor-6"}'), { ok: false, motivo: 'faltan los proyectos' });
  assert.deepEqual(leerMonitor(''), { ok: false, motivo: 'vacío' });
  assert.deepEqual(leerMonitor(undefined), { ok: false, motivo: 'vacío' });
  assert.equal(leerMonitor(TEXTO).ok, true);
});

/** @param {string} primero */
function montar(primero) {
  const d = crearDocMonitor();
  const e = { cuerpo: primero };
  const { ciclo } = iniciarMonitor({
    doc: d.doc,
    pedir: async () => { const cuerpo = e.cuerpo; return { ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }; },
    unaVez: () => () => {},
  });
  return { d, e, ciclo };
}
/** @param {any} c @param {string} cuerpo */
async function leerOtra(c, cuerpo) { c.e.cuerpo = cuerpo; await c.ciclo.leer(); await c.ciclo.espera(); }
const aviso = (/** @type {any} */ d) => d.el('mv-aviso');
const visible = (/** @type {any} */ d) => !aviso(d).classes.has('oculto');

test('pagina: un cuerpo que no es objeto o no trae `esquema` muestra el aviso GENERICO de lectura (no «Esquema distinto») y se recupera sola', async () => {
  for (const cuerpo of NO_ES_UN_ESQUEMA) {
    const c = montar(cuerpoValido('Titulo antes del cuerpo raro'));
    await c.ciclo.espera();
    await leerOtra(c, cuerpo);
    assert.equal(visible(c.d), true, `aviso con ${cuerpo}`);
    assert.equal(aviso(c.d).textContent, AVISO_LECTURA, `${cuerpo}: aviso generico`);
    assert.doesNotMatch(aviso(c.d).textContent, /esquema distinto/i);
    assert.equal(aviso(c.d).classes.has('mv-error'), true);
    await leerOtra(c, cuerpoValido(MARCA_NUEVA));
    assert.equal(visible(c.d), false, `se recupera tras ${cuerpo}`);
    assert.match(c.d.el('mv-filas').todoElTexto(), new RegExp(MARCA_NUEVA));
  }
});

test('pagina: {esquema:"monitor-5"}, {esquema:7} y los demas con `esquema` distinto muestran «Esquema distinto» y se recuperan solas', async () => {
  for (const cuerpo of OTRO_ESQUEMA) {
    const c = montar(cuerpoValido('Titulo antes del otro esquema'));
    await c.ciclo.espera();
    await leerOtra(c, cuerpo);
    assert.equal(visible(c.d), true, `aviso con ${cuerpo}`);
    assert.equal(aviso(c.d).textContent, AVISO_ESQUEMA, `${cuerpo}: aviso de esquema distinto`);
    assert.match(aviso(c.d).textContent, /esquema distinto/i);
    await leerOtra(c, cuerpoValido(MARCA_NUEVA));
    assert.equal(visible(c.d), false, `se recupera tras ${cuerpo}`);
    assert.match(c.d.el('mv-filas').todoElTexto(), new RegExp(MARCA_NUEVA));
  }
});

test('pagina: abrir con un cuerpo sin `esquema` ({}) avisa generico, sin datos ni «Cargando», y el aviso cambia solo al llegar otro esquema y luego un monitor-6 valido', async () => {
  const c = montar('{}');
  await c.ciclo.espera();
  assert.equal(aviso(c.d).textContent, AVISO_LECTURA);
  assert.equal(c.d.el('mv-filas').hijos.length, 0);
  await leerOtra(c, '{"esquema":"monitor-5"}');
  assert.equal(aviso(c.d).textContent, AVISO_ESQUEMA, 'del generico al de esquema distinto');
  await leerOtra(c, '[]');
  assert.equal(aviso(c.d).textContent, AVISO_LECTURA, 'y de vuelta al generico: el aviso no se queda pegado');
  await leerOtra(c, cuerpoValido(MARCA_NUEVA));
  assert.equal(visible(c.d), false);
  assert.equal(c.d.el('mv-filas').hijos.length, 5);
});
