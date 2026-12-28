// @ts-check
// ciclo.mjs con tiempo real: el SSE manda cuando está sano; si no, la lectura de foto.json cada minuto sigue de respaldo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarCiclo, INTERVALO_LECTURA_MS, INTERVALO_RELOJ_MS } from '../../sitio/app/ciclo.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);

class FuenteFalsa {
  /** @param {string} url */
  constructor(url) { this.url = url; this.cerrada = false; /** @type {Map<string, Function>} */ this.oyentes = new Map(); }
  /** @param {string} t @param {Function} f */
  addEventListener(t, f) { this.oyentes.set(t, f); }
  close() { this.cerrada = true; }
  /** @param {string} t @param {object} [e] */
  emitir(t, e = {}) { this.oyentes.get(t)?.({ data: '', lastEventId: '', ...e }); }
}

/** @param {{texto?: string, conFuente?: boolean}} [o] */
function montar({ texto = TEXTO, conFuente = true, irALogin = undefined } = {}) {
  const dom = crearDocFalso();
  const estado = { ahora: AHORA, roto: false, sinSesion: false };
  const tareas = /** @type {{fn: () => void, ms: number, activo: boolean}[]} */ ([]);
  const llamadas = /** @type {string[]} */ ([]);
  const fuentes = /** @type {FuenteFalsa[]} */ ([]);
  const ciclo = iniciarCiclo({
    doc: dom.doc,
    pedir: async (url) => { llamadas.push(url); return estado.sinSesion ? new Response('No autorizado', { status: 401 }) : new Response(estado.roto ? 'no es json' : texto); },
    irALogin,
    validar: validarFoto,
    ahora: () => estado.ahora,
    programar: (fn, ms) => { const t = { fn, ms, activo: true }; tareas.push(t); return () => { t.activo = false; }; },
    unaVez: () => () => {},
    ...(conFuente ? { crearFuente: (/** @type {string} */ u) => { const f = new FuenteFalsa(u); fuentes.push(f); return f; }, azar: () => 0.5 } : {}),
  });
  const tarea = (/** @type {number} */ ms) => tareas.find((t) => t.ms === ms);
  return { ...dom, estado, llamadas, fuentes, ciclo, tarea, fallar: () => { estado.roto = true; }, sinSesion: () => { estado.sinSesion = true; } };
}
const ceder = () => new Promise((ok) => { setImmediate(ok); });
/** @param {number} [n] */
const turnos = async (n = 5) => { for (let i = 0; i < n; i += 1) await ceder(); };
const t = (/** @type {any} */ m, /** @type {string} */ id) => m.elementos.get(id).textContent;

test('con crearFuente abre «eventos» una sola vez, y sin crearFuente no abre nada', async () => {
  const m = montar();
  await turnos();
  assert.deepEqual(m.fuentes.map((f) => f.url), ['eventos']);
  const sin = montar({ conFuente: false });
  await turnos();
  assert.equal(sin.fuentes.length, 0);
});

test('servidor sin SSE (404 de /eventos): la página sigue con la lectura cada minuto y el aspecto de siempre', async () => {
  const m = montar();
  m.fuentes[0].emitir('error');
  await turnos();
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  assert.equal(t(m, 'barra-estado'), 'EN VIVO · foto 10:20');
  assert.match(t(m, 'pie-1'), /^Solo lectura · se actualiza cada minuto/);
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.equal(m.llamadas.length, 2, 'la lectura del minuto se hace porque el SSE no está sano');
});

test('SSE sano (abierto y con latido): la lectura del minuto no pide foto.json', async () => {
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  const antes = m.llamadas.length;
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.equal(m.llamadas.length, antes);
});

test('SSE que se cae: la lectura del minuto vuelve a pedir foto.json (respaldo)', async () => {
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('ping', { data: '0' });
  m.fuentes[0].emitir('error');
  const antes = m.llamadas.length;
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.equal(m.llamadas.length, antes + 1);
});

test('event: foto se pinta: barra EN VIVO y pie «en tiempo real»', async () => {
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  assert.equal(t(m, 'barra-estado'), 'EN VIVO · foto 10:20');
  assert.match(t(m, 'pie-1'), /^Solo lectura · en tiempo real · última foto 17-12 10:20/);
});

test('privacidad: un texto con etiquetas llegado por SSE no se pinta (ni literal ni como elemento)', async () => {
  const f = JSON.parse(TEXTO);
  f.eventos[0].texto = '<img src=x onerror=alert(1)>';
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: JSON.stringify(f), lastEventId: '1' });
  const todo = [...m.elementos.values()].flatMap((e) => [e.textContent, ...(e.hijos ?? []).flatMap((h) => [h.textContent, ...(h.hijos ?? []).map((x) => x.textContent)])]).join('\n');
  assert.equal(todo.includes('onerror'), false);
  assert.equal(m.elementos.get('filas').hijos[0].hijos[0].hijos[3].textContent, '');
});

test('foto de SSE inválida: no se pinta, la página sigue con lo que tenía y la conexión se reconecta', async () => {
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: '{"esquema":"cerebro-9"}', lastEventId: '1' });
  assert.equal(m.fuentes[0].cerrada, true);
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
});

test('con el SSE abierto: sin latido por 46 s la barra pasa a RECONECTANDO (ámbar) y con la foto de más de 3 min, a SIN DATOS', async () => {
  const m = montar();
  await turnos();
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('ping', { data: '0' });
  m.estado.ahora += 46_000;
  m.tarea(INTERVALO_RELOJ_MS)?.fn();
  assert.equal(t(m, 'barra-estado'), 'RECONECTANDO · foto 10:20');
  assert.deepEqual([...m.elementos.get('barra-estado').clases], ['c-ambar']);
  m.estado.ahora += 3 * 60 * 1000;
  m.tarea(INTERVALO_RELOJ_MS)?.fn();
  assert.equal(t(m, 'barra-estado'), 'SIN DATOS DESDE 10:20');
  assert.deepEqual([...m.doc.body.clases], ['estado-vieja']);
});

test('detener cierra el SSE y cancela las tareas', async () => {
  const m = montar();
  await turnos();
  m.ciclo.detener();
  assert.equal(m.fuentes[0].cerrada, true);
  assert.equal(m.tarea(INTERVALO_LECTURA_MS)?.activo, false);
});

test('lectura que falla con el tiempo real activo: el aviso dice «Se reintenta sola.»', async () => {
  const m = montar({ texto: 'no es json' });
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  m.fuentes[0].emitir('error');
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.equal(t(m, 'aviso-error'), 'No se pudo leer la foto. Se reintenta sola.');
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
});

test('tras una lectura fallida el reloj no resucita la foto vieja: sigue estado-error hasta que llegue una foto buena', async () => {
  const m = montar();
  await turnos();
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
  m.fallar();
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  m.tarea(INTERVALO_RELOJ_MS)?.fn();
  m.tarea(INTERVALO_RELOJ_MS)?.fn();
  assert.deepEqual([...m.doc.body.clases], ['estado-error']);
  m.fuentes[0].emitir('open');
  m.fuentes[0].emitir('foto', { data: TEXTO, lastEventId: '1' });
  assert.deepEqual([...m.doc.body.clases], ['estado-viva']);
});

test('SSE caído y la lectura de los 60 s recibe 401: llama a irALogin y no pinta «No se pudo leer la foto»', async () => {
  let destinos = 0;
  const m = montar({ irALogin: () => { destinos += 1; } });
  await turnos();
  m.fuentes[0].emitir('error');
  const clases = [...m.doc.body.clases];
  m.sinSesion();
  m.tarea(INTERVALO_LECTURA_MS)?.fn();
  await turnos();
  assert.equal(destinos, 1);
  assert.deepEqual([...m.doc.body.clases], clases, 'la página no pasa a estado-error');
  assert.equal(m.elementos.get('aviso-error').textContent, '');
});
