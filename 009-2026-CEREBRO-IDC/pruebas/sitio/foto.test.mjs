// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerFoto } from '../../sitio/app/foto.mjs';

/** Tope de la foto serializada (ESPECIFICACION §4, 64 KB). */
const TOPE = 1024 * 1024;

/**
 * Respuesta real de la plataforma, con el cuerpo como bytes.
 * @param {{status?: number, cuerpo?: string | ReadableStream | null, headers?: Record<string, string>, redirected?: boolean}} [o]
 */
function respuesta({ status = 200, cuerpo = '{"esquema":"cerebro-2"}', headers = {}, redirected = false } = {}) {
  const r = new Response(cuerpo, { status, headers });
  return redirected ? Object.defineProperty(r, 'redirected', { value: true }) : r;
}

/** Tope de turnos que se espera un efecto (sin medir tiempo). */
const TURNOS_MAXIMOS = 200;
/** Cede turnos al bucle de eventos hasta que se cumpla la condición o se agoten los turnos. @param {() => boolean} listo */
async function cederHasta(listo) {
  for (let i = 0; i < TURNOS_MAXIMOS && !listo(); i += 1) await new Promise((ok) => { setImmediate(ok); });
}

/** Cuerpo que revienta a la mitad. */
const cuerpoRoto = () => new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode('{"es')); },
  pull(c) { c.error(new Error('cuerpo cortado')); },
});

/**
 * Flujo que nunca termina (con un corte duro para no colgar la corrida si nadie lo cancela).
 * @returns {{flujo: ReadableStream, estado: {cancelado: boolean, trozos: number}}}
 */
function flujoInfinito() {
  const estado = { cancelado: false, trozos: 0 };
  const trozo = new Uint8Array(TOPE / 8).fill(32);
  const flujo = new ReadableStream({
    pull(c) { estado.trozos += 1; if (estado.trozos > TOPE) c.close(); else c.enqueue(trozo); },
    cancel() { estado.cancelado = true; },
  });
  return { flujo, estado };
}

/**
 * Pide falso que registra sus llamadas.
 * @param {() => unknown} hacer
 */
function pedirFalso(hacer) {
  /** @type {any[][]} */
  const llamadas = [];
  const pedir = async (/** @type {any[]} */ ...args) => { llamadas.push(args); return hacer(); };
  return { pedir, llamadas };
}

/** Validador falso que registra sus llamadas. @param {(t: any) => unknown} hacer */
function validarFalso(hacer) {
  /** @type {any[]} */
  const llamadas = [];
  const validar = (/** @type {any} */ t) => { llamadas.push(t); return hacer(t); };
  return { validar, llamadas };
}

const bueno = (/** @type {string} */ t) => ({ ok: true, foto: { texto: t } });

test('pide foto.json relativo, una vez, con no-store, same-origin y redirect error', async () => {
  const p = pedirFalso(() => respuesta());
  const v = validarFalso(bueno);
  await leerFoto({ pedir: p.pedir, validar: v.validar });
  assert.equal(p.llamadas.length, 1);
  assert.equal(p.llamadas[0][0], 'foto.json');
  assert.deepEqual(p.llamadas[0][1], { cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
});

test('foto buena: valida el texto exacto y devuelve la foto del validador', async () => {
  const p = pedirFalso(() => respuesta({ cuerpo: 'TEXTO-EXACTO' }));
  const v = validarFalso(bueno);
  const r = await leerFoto({ pedir: p.pedir, validar: v.validar });
  assert.deepEqual(v.llamadas, ['TEXTO-EXACTO']);
  assert.deepEqual(r, { ok: true, foto: { texto: 'TEXTO-EXACTO' } });
  assert.ok(Object.isFrozen(r));
});

test('404 y 500: ok false y ni siquiera se valida', async () => {
  for (const status of [404, 500, 301, 403]) {
    const v = validarFalso(bueno);
    const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ status })).pedir, validar: v.validar });
    assert.deepEqual(r, { ok: false }, String(status));
    assert.equal(v.llamadas.length, 0, String(status));
  }
});

test('respuesta que vino de una redirección: ok false', async () => {
  const v = validarFalso(bueno);
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ redirected: true })).pedir, validar: v.validar });
  assert.deepEqual(r, { ok: false });
  assert.equal(v.llamadas.length, 0);
});

test('red caída (pedir rechaza o lanza): ok false sin lanzar', async () => {
  const rechaza = async () => { throw new TypeError('Failed to fetch'); };
  const lanza = () => { throw new Error('síncrono'); };
  for (const pedir of [rechaza, lanza]) {
    const r = await leerFoto({ pedir, validar: bueno });
    assert.deepEqual(r, { ok: false });
  }
});

test('cuerpo que no se puede leer, o ausente: ok false', async () => {
  const v = validarFalso(bueno);
  assert.deepEqual(await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: cuerpoRoto() })).pedir, validar: v.validar }), { ok: false });
  assert.deepEqual(await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: null })).pedir, validar: v.validar }), { ok: false });
  assert.equal(v.llamadas.length, 0);
});

test('el validador dice ok false: ok false, sin el código ni el valor', async () => {
  const v = validarFalso(() => ({ ok: false, codigo: 'ESQUEMA', valor: 'SECRETO' }));
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta()).pedir, validar: v.validar });
  assert.deepEqual(r, { ok: false });
  assert.equal(JSON.stringify(r).includes('ESQUEMA'), false);
});

test('el validador lanza: ok false sin lanzar', async () => {
  const v = validarFalso(() => { throw new Error('explotó'); });
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta()).pedir, validar: v.validar });
  assert.deepEqual(r, { ok: false });
});

test('el validador devuelve basura: ok false', async () => {
  for (const basura of [undefined, null, 'ok', 1, {}, { ok: true }, { ok: 'sí', foto: {} }, { ok: true, foto: null }, { ok: true, foto: 'texto' }, { ok: true, foto: [] }]) {
    const v = validarFalso(() => basura);
    const r = await leerFoto({ pedir: pedirFalso(() => respuesta()).pedir, validar: v.validar });
    assert.deepEqual(r, { ok: false }, JSON.stringify(basura));
  }
});

test('sin dependencias válidas: ok false sin lanzar', async () => {
  assert.deepEqual(await leerFoto(/** @type {any} */ ({})), { ok: false });
  assert.deepEqual(await leerFoto(/** @type {any} */ (undefined)), { ok: false });
  assert.deepEqual(await leerFoto(/** @type {any} */ ({ pedir: 1, validar: 2 })), { ok: false });
});

test('dos lecturas seguidas son independientes (sin estado compartido)', async () => {
  const cuerpos = ['uno', 'dos'];
  const p = pedirFalso(() => respuesta({ cuerpo: cuerpos.shift() }));
  const v = validarFalso(bueno);
  const a = await leerFoto({ pedir: p.pedir, validar: v.validar });
  const b = await leerFoto({ pedir: p.pedir, validar: v.validar });
  assert.deepEqual([a.ok && a.foto, b.ok && b.foto], [{ texto: 'uno' }, { texto: 'dos' }]);
});

/** @param {number} n @returns {string} */
const espacios = (n) => ' '.repeat(n);

test('tope: exactamente 1 MiB se valida; un byte más es ok false y no llega al validador', async () => {
  const v = validarFalso(bueno);
  const justo = await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: espacios(TOPE) })).pedir, validar: v.validar });
  assert.equal(justo.ok, true);
  assert.equal(v.llamadas[0].length, TOPE);
  const v2 = validarFalso(bueno);
  const pasado = await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: espacios(TOPE + 1) })).pedir, validar: v2.validar });
  assert.deepEqual(pasado, { ok: false });
  assert.equal(v2.llamadas.length, 0);
});

test('tope: un flujo que nunca termina se corta al pasar el tope y se cancela el lector', { timeout: 5000 }, async () => {
  const { flujo, estado } = flujoInfinito();
  const v = validarFalso(bueno);
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: flujo })).pedir, validar: v.validar });
  assert.deepEqual(r, { ok: false });
  assert.equal(v.llamadas.length, 0);
  assert.equal(estado.cancelado, true);
  assert.ok(estado.trozos < 100, `se leyeron ${estado.trozos} trozos`);
});

test('tope: Content-Length mayor que el tope corta antes de leer el cuerpo', async () => {
  let leido = false;
  const r0 = respuesta({ headers: { 'content-length': String(TOPE + 1) } });
  const falsa = { ok: true, status: 200, redirected: false, headers: r0.headers, body: { getReader: () => { leido = true; return r0.body?.getReader(); }, cancel: async () => undefined }, text: () => { leido = true; return r0.text(); } };
  const v = validarFalso(bueno);
  const r = await leerFoto({ pedir: async () => falsa, validar: v.validar });
  assert.deepEqual(r, { ok: false });
  assert.equal(leido, false);
  assert.equal(v.llamadas.length, 0);
});

test('tope: un Content-Length mentiroso (corto) no evita el corte por bytes leídos', async () => {
  const { flujo, estado } = flujoInfinito();
  const v = validarFalso(bueno);
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: flujo, headers: { 'content-length': '10' } })).pedir, validar: v.validar });
  assert.deepEqual(r, { ok: false });
  assert.equal(estado.cancelado, true);
});

test('un cuerpo con UTF-8 inválido es ok false', async () => {
  const malo = new ReadableStream({ start(c) { c.enqueue(new Uint8Array([0xff, 0xfe])); c.close(); } });
  const v = validarFalso(bueno);
  assert.deepEqual(await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: malo })).pedir, validar: v.validar }), { ok: false });
  assert.equal(v.llamadas.length, 0);
});

test('señal: si se pasa, va en las opciones de pedir junto a las tres de siempre', async () => {
  const ctl = new AbortController();
  const p = pedirFalso(() => respuesta());
  await leerFoto({ pedir: p.pedir, validar: bueno, signal: ctl.signal });
  assert.deepEqual(p.llamadas[0][1], { cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: ctl.signal });
});

test('señal: abortar mientras pedir está colgado da ok false y no valida', async () => {
  const ctl = new AbortController();
  const v = validarFalso(bueno);
  const lectura = leerFoto({ pedir: () => new Promise(() => {}), validar: v.validar, signal: ctl.signal });
  ctl.abort();
  assert.deepEqual(await lectura, { ok: false });
  assert.equal(v.llamadas.length, 0);
});

test('señal: abortar a mitad del cuerpo da ok false, cancela el lector y no valida', { timeout: 5000 }, async () => {
  const ctl = new AbortController();
  let cancelado = false;
  let leido = false;
  const flujo = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"es')); }, pull() { leido = true; }, cancel() { cancelado = true; } });
  const v = validarFalso(bueno);
  const lectura = leerFoto({ pedir: async () => respuesta({ cuerpo: flujo }), validar: v.validar, signal: ctl.signal });
  await cederHasta(() => leido);
  ctl.abort();
  assert.deepEqual(await lectura, { ok: false });
  await cederHasta(() => cancelado);
  assert.equal(cancelado, true);
  assert.equal(v.llamadas.length, 0);
});

test('señal: ya abortada antes de empezar no pide nada', async () => {
  const ctl = new AbortController();
  ctl.abort();
  const p = pedirFalso(() => respuesta());
  assert.deepEqual(await leerFoto({ pedir: p.pedir, validar: bueno, signal: ctl.signal }), { ok: false });
  assert.equal(p.llamadas.length, 0);
});

test('señal: sin abortar, la lectura sigue siendo normal', async () => {
  const ctl = new AbortController();
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta()).pedir, validar: bueno, signal: ctl.signal });
  assert.equal(r.ok, true);
});

test('señal ya abortada al llegar la respuesta: cancela el cuerpo, da ok false y no valida', async () => {
  const ctl = new AbortController();
  let cancelado = false;
  const flujo = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"esquema":"cerebro-2"}')); }, cancel() { cancelado = true; } });
  const v = validarFalso(bueno);
  const pedir = async () => { ctl.abort(); return respuesta({ cuerpo: flujo }); };
  assert.deepEqual(await leerFoto({ pedir, validar: v.validar, signal: ctl.signal }), { ok: false });
  await cederHasta(() => cancelado);
  assert.equal(cancelado, true);
  assert.equal(v.llamadas.length, 0);
});

test('el cuerpo se decodifica como UTF-8 real: tildes, eñes, comillas y emojis llegan intactos al validador', async () => {
  const texto = '{"a":"ñandú «comillas» é 😀 <b>"}';
  const v = validarFalso(bueno);
  await leerFoto({ pedir: pedirFalso(() => respuesta({ cuerpo: texto })).pedir, validar: v.validar });
  assert.equal(v.llamadas[0], texto);
});

test('401 de la foto: llama a irALogin una vez y devuelve sesión caída, sin pasar por el validador', async () => {
  const v = validarFalso(bueno);
  let destinos = 0;
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ status: 401, cuerpo: 'No autorizado' })).pedir, validar: v.validar, irALogin: () => { destinos += 1; } });
  assert.equal(destinos, 1);
  assert.deepEqual(r, { ok: false, sesionCaida: true });
  assert.equal(v.llamadas.length, 0);
});

test('otros fallos (500, 403, 404) no llaman a irALogin y siguen siendo {ok: false} sin sesionCaida', async () => {
  for (const status of [500, 403, 404, 429]) {
    let destinos = 0;
    const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ status })).pedir, validar: validarFalso(bueno).validar, irALogin: () => { destinos += 1; } });
    assert.equal(destinos, 0, String(status));
    assert.deepEqual(r, { ok: false }, String(status));
  }
});

test('401 sin irALogin inyectado no lanza y no hace nada', async () => {
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ status: 401 })).pedir, validar: validarFalso(bueno).validar });
  assert.equal(r.ok, false);
});

test('un irALogin que lanza no rompe la lectura', async () => {
  const r = await leerFoto({ pedir: pedirFalso(() => respuesta({ status: 401 })).pedir, validar: validarFalso(bueno).validar, irALogin: () => { throw new Error('x'); } });
  assert.equal(r.ok, false);
});
