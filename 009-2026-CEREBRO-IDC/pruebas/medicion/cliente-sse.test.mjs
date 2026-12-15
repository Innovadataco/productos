// Cliente SSE de la medicion (node:http, sin navegador): analiza el flujo aunque llegue partido, cuenta bytes y
// espera una marca. Contra un servidor de prueba en 127.0.0.1 con datos inventados; todo se cierra al terminar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { conectarSse, analizarFlujo } from '../../scripts/medicion/cliente-sse.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

/** Servidor SSE de prueba: `alConectar(res)` escribe lo que la prueba quiera. Devuelve su puerto y cierra con todo. */
async function conServidor(alConectar, fn, { estado = 200 } = {}) {
  const respuestas = new Set();
  const servidor = createServer((req, res) => {
    if (req.url !== '/eventos') { res.writeHead(404).end(); return; }
    res.writeHead(estado, { 'Content-Type': 'text/event-stream' });
    res.flushHeaders();
    respuestas.add(res);
    alConectar(res);
  });
  await new Promise((ok) => { servidor.listen(0, '127.0.0.1', ok); });
  try {
    await fn(servidor.address().port, respuestas);
  } finally {
    for (const r of respuestas) r.destroy();
    await new Promise((ok) => { servidor.close(ok); servidor.closeAllConnections(); });
  }
}
const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('analizarFlujo: separa eventos por linea en blanco, lee event/id/data y guarda el resto para el proximo trozo', () => {
  const a = analizarFlujo('', 'event: foto\nid: 1\ndata: {"a":1}\n\nevent: delta\nid: 2\ndata: {"b"');
  assert.deepEqual(a.eventos, [{ evento: 'foto', id: '1', data: '{"a":1}' }]);
  assert.equal(a.resto, 'event: delta\nid: 2\ndata: {"b"');
  const b = analizarFlujo(a.resto, ':2}\n\nevent: ping\ndata: 0\n\n');
  assert.deepEqual(b.eventos, [{ evento: 'delta', id: '2', data: '{"b":2}' }, { evento: 'ping', id: null, data: '0' }]);
  assert.equal(b.resto, '');
});

test('analizarFlujo: texto vacio, comentarios y lineas sin data no producen eventos', () => {
  assert.deepEqual(analizarFlujo('', '').eventos, []);
  assert.deepEqual(analizarFlujo('', ': comentario\n\n').eventos, []);
  assert.deepEqual(analizarFlujo('', 'event: x\n\n').eventos, []);
});

test('conectarSse: cuenta los bytes recibidos (cuerpo, sin los encabezados) y los eventos', async () => {
  const a = 'event: foto\nid: 0\ndata: {"x":1}\n\n';
  const b = 'event: ping\ndata: 0\n\n';
  await conServidor((res) => { res.write(a); res.write(b); }, async (puerto) => {
    const c = await conectarSse({ puerto });
    await dormir(200);
    assert.equal(c.bytes(), Buffer.byteLength(a) + Buffer.byteLength(b));
    assert.deepEqual(c.eventos().map((e) => e.evento), ['foto', 'ping']);
    c.cerrar();
  });
});

test('conectarSse: esperarMarca resuelve con la hora de llegada del evento que trae la marca, aunque llegue en dos trozos', async () => {
  await conServidor((res) => { res.write('event: foto\nid: 0\ndata: {}\n\n'); }, async (puerto, respuestas) => {
    const c = await conectarSse({ puerto });
    const antes = Date.now();
    const espera = c.esperarMarca('marca-inventada-7', 3 * SEGUNDO_MS);
    const [res] = [...respuestas];
    res.write('event: delta\nid: 1\ndata: {"accion":"marca-inv');
    await dormir(80);
    res.write('entada-7"}\n\n');
    const llegada = await espera;
    assert.ok(llegada >= antes + 70 && llegada < antes + 1.5 * SEGUNDO_MS, `llegada ${llegada - antes} ms despues`);
    c.cerrar();
  });
});

test('conectarSse: esperarMarca da null al agotarse el plazo, y no confunde una marca vieja con una nueva', async () => {
  await conServidor((res) => { res.write('event: foto\nid: 0\ndata: {"x":"marca-vieja"}\n\n'); }, async (puerto) => {
    const c = await conectarSse({ puerto });
    await dormir(100);
    assert.equal(await c.esperarMarca('marca-vieja', 200), null, 'una marca que llego antes de pedirla no cuenta');
    assert.equal(await c.esperarMarca('otra', 150), null);
    c.cerrar();
  });
});

test('conectarSse: un estado distinto de 200 rechaza con un mensaje fijo y no deja sockets abiertos', async () => {
  await conServidor((res) => { res.end(); }, async (puerto) => {
    await assert.rejects(conectarSse({ puerto }), /estado 503/);
  }, { estado: 503 });
});

test('conectarSse: sin servidor rechaza, y cerrar es idempotente', async () => {
  await assert.rejects(conectarSse({ puerto: 1, plazoMs: 500 }), /no conecto/);
  await conServidor(() => {}, async (puerto) => {
    const c = await conectarSse({ puerto });
    c.cerrar();
    c.cerrar();
    assert.equal(c.bytes(), 0);
  });
});
