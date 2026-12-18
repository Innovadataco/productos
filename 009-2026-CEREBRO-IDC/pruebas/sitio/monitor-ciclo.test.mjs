// @ts-check
/** Sondeo de `monitor.json` cada 5 s: pausa del navegador, movimiento reducido, pestaña oculta y fallos sin romper lo último. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crearCicloMonitor, INTERVALO_MS, PLAZO_LECTURA_MS } from '../../sitio/app/monitor-ciclo.mjs';

const PLAZO = 7;
const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

/**
 * Entorno falso: temporizadores manuales y respuestas en cola.
 * @param {{oculto?: boolean}} [o]
 */
function entorno({ oculto = false } = {}) {
  const e = {
    pedidas: /** @type {{url: string, opciones: any}[]} */ ([]),
    respuestas: /** @type {(() => any)[]} */ ([]),
    temporizadores: /** @type {{ms: number, fn: () => void, vivo: boolean}[]} */ ([]),
    recibidos: /** @type {any[]} */ ([]),
    errores: /** @type {string[]} */ ([]),
    pausas: /** @type {boolean[]} */ ([]),
    oculto,
  };
  const ciclo = crearCicloMonitor({
    pedir: async (url, opciones) => { e.pedidas.push({ url, opciones }); const f = e.respuestas.shift(); if (f === undefined) throw new Error('sin respuesta'); return f(); },
    unaVez: (fn, ms) => { const t = { ms, fn, vivo: true }; e.temporizadores.push(t); return () => { t.vivo = false; }; },
    oculto: () => e.oculto,
    plazoMs: PLAZO,
    alMonitor: (nuevo, previo) => e.recibidos.push({ nuevo, previo }),
    alError: (motivo) => e.errores.push(motivo),
    alPausa: (p) => e.pausas.push(p),
  });
  /** Dispara el único temporizador vivo y espera a que termine la lectura. */
  const tic = async () => { const t = e.temporizadores.filter((x) => x.vivo); assert.equal(t.length, 1, 'un solo temporizador vivo'); t[0].vivo = false; t[0].fn(); await ciclo.espera(); };
  return { e, ciclo, tic };
}
const ok = (/** @type {string} */ cuerpo = TEXTO, /** @type {string | null} */ largo = null) => () => ({ ok: true, status: 200, headers: { get: (/** @type {string} */ k) => (k.toLowerCase() === 'content-length' ? largo : null) }, text: async () => cuerpo });
const falla = (/** @type {number} */ status) => () => ({ ok: false, status, text: async () => '' });

test('el intervalo es de 5 s y sale de la constante, no de un número suelto', () => {
  assert.equal(INTERVALO_MS, 5 * 1000);
});

test('iniciar lee monitor.json sin caché, mismo origen, y programa la siguiente lectura a 5 s', async () => {
  const { e, ciclo } = entorno();
  e.respuestas.push(ok());
  ciclo.iniciar();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 1);
  assert.equal(e.pedidas[0].url, 'monitor.json');
  assert.equal(e.pedidas[0].opciones.cache, 'no-store');
  assert.equal(e.pedidas[0].opciones.credentials, 'same-origin');
  assert.equal(e.pedidas[0].opciones.redirect, 'error', 'B-4: una redireccion (p. ej. a /login) no se sigue: cuenta como fallo');
  assert.equal(e.recibidos.length, 1);
  assert.equal(e.recibidos[0].previo, null);
  assert.equal(e.temporizadores.filter((t) => t.vivo).length, 1);
  assert.equal(e.temporizadores.at(-1)?.ms, INTERVALO_MS);
});

test('cada lectura nueva entrega la anterior para comparar los cambios', async () => {
  const { e, ciclo, tic } = entorno();
  e.respuestas.push(ok(), ok());
  ciclo.iniciar();
  await ciclo.espera();
  await tic();
  assert.equal(e.recibidos.length, 2);
  assert.equal(e.recibidos[1].previo, e.recibidos[0].nuevo);
});

test('si falla (red, 500, JSON roto, esquema), avisa, conserva lo último y sigue sondeando', async () => {
  const { e, ciclo, tic } = entorno();
  e.respuestas.push(ok(), () => { throw new Error('red'); }, falla(500), ok('{no'), ok('{"esquema":"otro","proyectos":[]}'), ok());
  ciclo.iniciar();
  await ciclo.espera();
  for (let i = 0; i < 4; i += 1) await tic();
  assert.equal(e.errores.length, 4);
  assert.equal(e.recibidos.length, 1, 'ninguna lectura mala llegó a pintarse');
  await tic();
  assert.equal(e.recibidos.length, 2);
  assert.equal(e.recibidos[1].previo, e.recibidos[0].nuevo, 'el previo sigue siendo la última lectura buena');
  assert.equal(e.errores.length, 4, 'la lectura buena no suma errores');
});

test('pausar detiene el sondeo; reanudar lee al instante y vuelve a programar; el estado se avisa', async () => {
  const { e, ciclo } = entorno();
  e.respuestas.push(ok(), ok());
  ciclo.iniciar();
  await ciclo.espera();
  ciclo.pausar();
  assert.equal(ciclo.pausada(), true);
  assert.equal(e.temporizadores.filter((t) => t.vivo).length, 0);
  ciclo.reanudar();
  await ciclo.espera();
  assert.equal(ciclo.pausada(), false);
  assert.equal(e.pedidas.length, 2);
  assert.equal(e.temporizadores.filter((t) => t.vivo).length, 1);
  assert.deepEqual(e.pausas, [true, false]);
});

test('pestaña oculta: no se pide, pero el temporizador sigue; al volver a verse lee al instante', async () => {
  const { e, ciclo, tic } = entorno();
  e.respuestas.push(ok(), ok());
  ciclo.iniciar();
  await ciclo.espera();
  e.oculto = true;
  await tic();
  await tic();
  assert.equal(e.pedidas.length, 1, 'oculta: sin peticiones');
  e.oculto = false;
  ciclo.visibilidad();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 2);
});

test('al volver a verse en pausa no lee; detener cancela todo; una lectura en vuelo no se duplica', async () => {
  const { e, ciclo } = entorno();
  e.respuestas.push(ok());
  ciclo.iniciar();
  await ciclo.espera();
  ciclo.pausar();
  ciclo.visibilidad();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 1);
  e.respuestas.push(ok());
  const a = ciclo.leer();
  const b = ciclo.leer();
  await Promise.all([a, b]);
  assert.equal(e.pedidas.length, 2, 'dos leer() seguidos hacen una sola petición');
  ciclo.detener();
  assert.equal(e.temporizadores.filter((t) => t.vivo).length, 0);
});

test('el plazo de lectura es de 10 s, con nombre', () => {
  assert.equal(PLAZO_LECTURA_MS, 10 * 1000);
});

test('un fetch que nunca termina vence a su plazo: avisa, conserva lo último, aborta la petición y vuelve a programar', async () => {
  const { e, ciclo, tic } = entorno();
  e.respuestas.push(ok(), () => new Promise(() => {}));
  ciclo.iniciar();
  await ciclo.espera();
  e.temporizadores.at(-1).vivo = false;
  e.temporizadores.at(-1).fn();
  const colgada = ciclo.espera();
  const plazo = e.temporizadores.filter((t) => t.vivo && t.ms === PLAZO);
  assert.equal(plazo.length, 1, 'la lectura colgada tiene su plazo');
  assert.ok(e.pedidas.at(-1)?.opciones.signal instanceof AbortSignal);
  plazo[0].fn();
  await colgada;
  assert.equal(e.pedidas.at(-1)?.opciones.signal.aborted, true);
  assert.equal(e.errores.length, 1);
  assert.match(e.errores[0], /plazo/);
  assert.equal(e.recibidos.length, 1, 'lo último se conserva');
  assert.equal(e.temporizadores.filter((t) => t.vivo && t.ms === INTERVALO_MS).length, 1, 'vuelve a programar');
  e.respuestas.push(ok());
  await tic();
  assert.equal(e.recibidos.length, 2);
});

test('Reanudar y volver a ver la pestaña reactivan aunque haya una lectura colgada', async () => {
  const { e, ciclo } = entorno();
  e.respuestas.push(() => new Promise(() => {}), ok());
  ciclo.iniciar();
  ciclo.pausar();
  ciclo.reanudar();
  await ciclo.espera();
  assert.equal(e.pedidas.length, 2, 'la lectura colgada no bloquea la nueva');
  assert.equal(e.recibidos.length, 1);
  assert.equal(e.errores.length, 0, 'la lectura cancelada por la pausa no cuenta como error');
  assert.equal(e.temporizadores.filter((t) => t.vivo && t.ms === INTERVALO_MS).length, 1);
});

test('una respuesta que declara más de 256 KiB se rechaza ANTES de leer el cuerpo; el texto demasiado grande también', async () => {
  const { e, ciclo, tic } = entorno();
  let leido = false;
  e.respuestas.push(() => ({ ok: true, status: 200, headers: { get: () => String(256 * 2 ** 10 + 1) }, text: async () => { leido = true; return TEXTO; } }), ok(`{"esquema":"monitor-2","proyectos":[],"x":"${'a'.repeat(256 * 2 ** 10)}"}`));
  ciclo.iniciar();
  await ciclo.espera();
  assert.equal(leido, false);
  await tic();
  assert.equal(e.errores.length, 2);
  assert.equal(e.recibidos.length, 0);
});

test('ultimo() es la última lectura buena (un solo dueño del dato)', async () => {
  const { e, ciclo } = entorno();
  assert.equal(ciclo.ultimo(), null);
  e.respuestas.push(ok());
  ciclo.iniciar();
  await ciclo.espera();
  assert.equal(ciclo.ultimo(), e.recibidos[0].nuevo);
});
