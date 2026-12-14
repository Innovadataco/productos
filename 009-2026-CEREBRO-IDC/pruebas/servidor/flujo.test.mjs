// Flujo de eventos (SSE): formato exacto de los mensajes, id, contrapresión, encabezados y constantes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { PING, escribir, mensajeDelta, mensajeFoto } from '../../servidor/flujo.mjs';
import { armarEncabezados, armarEncabezadosFlujo } from '../../servidor/respuesta.mjs';
import {
  ESTADOS, PING_MS, PLAZO_VACIADO_MS, REVISION_FOTO_MS, RUTA_EVENTOS, TEXTOS, TIPO_EVENTOS, TOPE_CLIENTES_EVENTOS,
} from '../../servidor/constantes.mjs';

const ID_VALIDO = /^(0|[1-9][0-9]{0,14})$/;
const MAX_ID = 10 ** 15 - 1;
const JSON_INVENTADO = '{"campo":"valor inventado","n":[1,2,3]}';
const texto = (buffer) => buffer.toString('utf8');

test('mensajeFoto: event foto, id y una sola línea data terminada en línea en blanco', () => {
  const m = mensajeFoto(0, JSON_INVENTADO);
  assert.ok(Buffer.isBuffer(m));
  assert.equal(texto(m), `event: foto\nid: 0\ndata: ${JSON_INVENTADO}\n\n`);
});

test('mensajeDelta: igual pero con event delta', () => {
  assert.equal(texto(mensajeDelta(7, '{"pon":[],"quita":[]}')), 'event: delta\nid: 7\ndata: {"pon":[],"quita":[]}\n\n');
});

test('PING: event ping, data 0 y sin id', () => {
  assert.ok(Buffer.isBuffer(PING));
  assert.equal(texto(PING), 'event: ping\ndata: 0\n\n');
  assert.ok(!texto(PING).includes('id:'));
});

test('el id vale 0 o un entero de hasta 15 dígitos sin ceros a la izquierda', () => {
  for (const id of [0, 1, 9, 10, 123456789, MAX_ID]) {
    const m = texto(mensajeFoto(id, JSON_INVENTADO));
    const linea = m.split('\n').find((l) => l.startsWith('id: '));
    assert.match(linea.slice(4), ID_VALIDO, String(id));
    assert.equal(linea, `id: ${id}`);
  }
});

test('un id fuera de la expresión no se emite (lanza un error fijo sin el valor)', () => {
  for (const id of [-1, 1.5, NaN, Infinity, 10 ** 15, 2 ** 53, '1', '', null, undefined, {}, [], 1n]) {
    for (const armar of [mensajeFoto, mensajeDelta]) {
      assert.throws(() => armar(id, JSON_INVENTADO), (e) => e instanceof Error && e.message === 'id inválido', String(id));
    }
  }
});

test('el JSON con \\n o \\r ESCAPADOS sigue en una sola línea data', () => {
  const json = JSON.stringify({ a: 'uno\ndos\rtres\r\ncuatro', b: 'u+2028 ' });
  assert.ok(json.includes('\\n') && json.includes('\\r') && !/[\r\n]/.test(json));
  const m = texto(mensajeFoto(3, json));
  const lineas = m.split('\n');
  assert.deepEqual(lineas, ['event: foto', 'id: 3', `data: ${json}`, '', '']);
  assert.ok(!m.includes('\r'));
});

test('un JSON con salto de línea REAL no se emite: no puede inyectar eventos', () => {
  for (const json of ['{"a":\n1}', '{"a":1}\r\n\r\nevent: ping', '{"a":1}\n\n', '\r', '\n']) {
    for (const armar of [mensajeFoto, mensajeDelta]) {
      assert.throws(() => armar(1, json), (e) => e.message === 'json inválido', JSON.stringify(json));
    }
  }
  for (const json of ['', undefined, null, 5, {}, Buffer.from('{}')]) {
    assert.throws(() => mensajeFoto(1, json), (e) => e.message === 'json inválido', String(json));
  }
});

test('el JSON con acentos y emojis se emite en UTF-8 y el largo está en bytes', () => {
  const json = JSON.stringify({ nota: 'ñandú 🧠 inventado' });
  const m = mensajeDelta(2, json);
  assert.equal(texto(m), `event: delta\nid: 2\ndata: ${json}\n\n`);
  assert.equal(m.length, Buffer.byteLength(`event: delta\nid: 2\ndata: ${json}\n\n`));
});

test('escribir: devuelve lo que devuelve res.write (false con contrapresión) y escribe el búfer tal cual', () => {
  const recibidos = [];
  const res = (retorno) => ({ write: (b) => { recibidos.push(b); return retorno; }, destroyed: false, writableEnded: false });
  const buf = mensajeFoto(1, JSON_INVENTADO);
  assert.equal(escribir(res(true), buf), true);
  assert.equal(escribir(res(false), buf), false);
  assert.deepEqual(recibidos, [buf, buf]);
});

test('escribir con un flujo real: false cuando se llena el búfer de escritura, true si no', async () => {
  const lento = new Writable({ highWaterMark: 16, write(_trozo, _cod, listo) { setImmediate(listo); } });
  assert.equal(escribir(lento, Buffer.from('x')), true);
  assert.equal(escribir(lento, Buffer.alloc(64, 0x78)), false);
  await new Promise((r) => lento.once('drain', r));
  assert.equal(escribir(lento, Buffer.from('x')), true);
});

test('escribir sobre una respuesta destruida o terminada devuelve false y no escribe', () => {
  let escrituras = 0;
  const write = () => { escrituras += 1; return true; };
  assert.equal(escribir({ write, destroyed: true, writableEnded: false }, PING), false);
  assert.equal(escribir({ write, destroyed: false, writableEnded: true }, PING), false);
  assert.equal(escrituras, 0);
});

const CONTEXTO = Object.freeze({ encabezados: Object.freeze({ 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex' }) });

test('armarEncabezadosFlujo: los de _headers, no-store, Vary, event-stream utf-8 y NINGÚN Content-Length', () => {
  const h = armarEncabezadosFlujo(CONTEXTO);
  assert.deepEqual(h, {
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex',
    'Cache-Control': 'no-store',
    Vary: 'Cookie',
    'Content-Type': 'text/event-stream; charset=utf-8',
  });
  assert.ok(!Object.keys(h).some((n) => n.toLowerCase() === 'content-length'));
  assert.equal(h['Content-Type'], TIPO_EVENTOS);
});

test('armarEncabezadosFlujo no modifica el contexto y devuelve un objeto nuevo cada vez', () => {
  const antes = JSON.stringify(CONTEXTO);
  const a = armarEncabezadosFlujo(CONTEXTO);
  const b = armarEncabezadosFlujo(CONTEXTO);
  assert.notEqual(a, b);
  a.Extra = 'x';
  assert.equal(b.Extra, undefined);
  assert.equal(JSON.stringify(CONTEXTO), antes);
});

test('armarEncabezados conserva su forma con la base común: largo, tipo y extra que pisa', () => {
  const h = armarEncabezados(CONTEXTO, { tipo: 'text/plain; charset=utf-8', largo: 12, extra: { Allow: 'GET', 'Cache-Control': 'otro' } });
  assert.deepEqual(h, {
    'X-Frame-Options': 'DENY',
    'X-Robots-Tag': 'noindex',
    'Cache-Control': 'otro',
    Vary: 'Cookie',
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': '12',
    Allow: 'GET',
  });
  const sinExtra = armarEncabezados(CONTEXTO, { tipo: 'text/html; charset=utf-8', largo: 0 });
  assert.equal(sinExtra['Cache-Control'], 'no-store');
  assert.equal(sinExtra['Content-Length'], '0');
});

test('constantes del flujo con sus valores exactos', () => {
  assert.equal(PING_MS, 15000);
  assert.equal(TOPE_CLIENTES_EVENTOS, 10);
  assert.equal(REVISION_FOTO_MS, 1000);
  assert.equal(PLAZO_VACIADO_MS, 15000);
  assert.equal(RUTA_EVENTOS, '/eventos');
  assert.equal(TIPO_EVENTOS, 'text/event-stream; charset=utf-8');
  assert.equal(ESTADOS.NO_DISPONIBLE, 503);
  assert.equal(TEXTOS[503], 'No disponible');
  assert.equal(TEXTOS[ESTADOS.NO_DISPONIBLE], 'No disponible');
});
