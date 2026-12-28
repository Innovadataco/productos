// GET /eventos (SSE): topes, liberación, cliente lento, cierre de sesión, expiración, tiempos de Node y modo abierto.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { connect } from 'node:net';
import { setImmediate as siguiente } from 'node:timers/promises';
import { crearCanal } from '../../servidor/canal.mjs';
import { SESION, TOPE_CLIENTES_EVENTOS } from '../../servidor/constantes.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { FOTO_BASE, VIGILANTE_QUIETO, VALIDAR_SIN_ESQUEMA, abrirFlujo, escribirFoto, fotoCon, fotoGrande, hasta } from './ayuda-eventos.mjs';
import { conServidor, encabezadosEsperados, iniciarSesion, pedir } from './ayuda.mjs';

const ARCHIVOS = { 'index.html': 'x', 'foto.json': FOTO_BASE };
const MIB = 1024 * 1024;
const HORA_MS = 3600 * 1000;
const PLAZO_FALSO_MS = 80;
const TIEMPOS_CORTOS = Object.freeze({ requestTimeout: 200, headersTimeout: 150, socketTimeout: 300, keepAliveTimeout: 100, connectionsCheckingInterval: 50 });
let t;
const abiertos = [];
const sockets = [];

async function servidor({ archivos = ARCHIVOS, canal = {}, ...resto } = {}) {
  t = await conServidor(archivos, { vigilante: VIGILANTE_QUIETO, canal, ...resto });
  return t;
}
const abrir = async (opciones) => { const f = await abrirFlujo(t.puerto, { cookie: t.cookie, ...opciones }); abiertos.push(f); return f; };
const cambiar = async (texto) => { await escribirFoto(t, texto); await t.servidor.canal.revisar(); };
const vivos = () => process.getActiveResourcesInfo().filter((n) => n === 'Timeout' || n === 'FSEvent').length;

afterEach(async () => {
  for (const f of abiertos.splice(0)) f.cerrar();
  for (const s of sockets.splice(0)) s.destroy();
  if (t) await t.cerrar();
  t = null;
});

test('el 11.º cliente recibe 503 «No disponible»; al cerrarse uno, cabe otro', async () => {
  await servidor();
  assert.equal(TOPE_CLIENTES_EVENTOS, 10);
  const flujos = [];
  for (let i = 0; i < TOPE_CLIENTES_EVENTOS; i += 1) flujos.push(await abrir());
  assert.ok(flujos.every((f) => f.estado === 200));
  assert.equal(t.servidor.canal.cuantos(), 10);
  const once = await abrir();
  assert.equal(once.estado, 503);
  assert.equal(once.cuerpo, 'No disponible');
  assert.equal(once.encabezados['content-type'], 'text/plain; charset=utf-8');
  assert.equal(once.encabezados['cache-control'], 'no-store');
  assert.equal(t.servidor.canal.cuantos(), 10);
  flujos[0].cerrar();
  await hasta(() => t.servidor.canal.cuantos() === 9, 'baja a 9');
  assert.equal((await abrir()).estado, 200);
  assert.equal(t.servidor.canal.cuantos(), 10);
});

test('sin carrera: 25 conexiones simultáneas dan exactamente 10 flujos y 15 respuestas 503', async () => {
  await servidor();
  const todos = await Promise.all(Array.from({ length: 25 }, () => abrir()));
  assert.equal(todos.filter((f) => f.estado === 200).length, 10);
  assert.equal(todos.filter((f) => f.estado === 503).length, 15);
  assert.equal(t.servidor.canal.cuantos(), 10);
});

test('el tope y el ping se pueden inyectar en el canal', async () => {
  await servidor({ canal: { tope: 2 } });
  await abrir();
  await abrir();
  assert.equal((await abrir()).estado, 503);
});

test('al cerrar el servidor no queda ningún manejador vivo: ni ping, ni vigilante, ni plazos', async () => {
  const antes = vivos();
  await servidor({ vigilante: {} });
  const a = await abrir();
  const b = await abrir();
  await a.esperarEventos(1);
  await b.esperarEventos(1);
  assert.ok(vivos() > antes, 'la medida debe ver los manejadores del canal');
  assert.equal(t.servidor.canal.cuantos(), 2);
  const canal = t.servidor.canal;
  await t.cerrar();
  t = null;
  await siguiente();
  await hasta(() => a.cerrado() && b.cerrado(), 'clientes cortados');
  assert.equal(canal.cuantos(), 0);
  await hasta(() => vivos() === antes, `sin manejadores (antes ${antes}, ahora ${vivos()})`);
});

test('cliente lento (socket pausado, fotos de ~850 KB): se corta y lo encolado queda acotado', async () => {
  await servidor({ archivos: { 'foto.json': fotoGrande('a') }, canal: { validar: VALIDAR_SIN_ESQUEMA } }); // mecanismo: la foto real ya no llega a ~850 KB
  const respuestas = [];
  t.servidor.on('request', (req, res) => { if (req.url === '/eventos') respuestas.push(res); });
  const lento = connect({ port: t.puerto, host: '127.0.0.1' });
  sockets.push(lento);
  lento.write(`GET /eventos HTTP/1.1\r\nHost: x\r\nCookie: ${t.cookie}\r\n\r\n`);
  lento.pause();
  await hasta(() => t.servidor.canal.cuantos() === 1, 'cliente lento conectado');
  const sano = await abrir();
  await sano.esperarEventos(1);
  let maxEncolado = 0;
  let vueltas = 0;
  for (; vueltas < 60 && t.servidor.canal.cuantos() > 1; vueltas += 1) {
    await cambiar(fotoGrande(vueltas % 2 === 0 ? 'b' : 'c'));
    maxEncolado = Math.max(maxEncolado, ...respuestas.map((r) => r.writableLength));
  }
  assert.equal(t.servidor.canal.cuantos(), 1, `el lento no se cortó en ${vueltas} cambios`);
  assert.ok(maxEncolado <= 2 * MIB, `encolado ${maxEncolado} bytes`);
  await hasta(() => sano.eventos.length >= 2, 'el cliente sano sigue recibiendo');
  assert.equal(sano.cerrado(), false);
});

/** Respuesta falsa: guarda lo escrito, simula contrapresión y cuenta los cortes. */
function respuestaFalsa({ contrapresion }) {
  const r = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false, writableNeedDrain: false, escrituras: [], cortes: 0 });
  r.writeHead = () => {};
  r.write = (b) => { r.escrituras.push(b); r.writableNeedDrain = contrapresion; return !contrapresion; };
  r.end = () => { r.writableEnded = true; r.emit('close'); };
  r.destroy = () => { r.destroyed = true; r.cortes += 1; r.emit('close'); };
  return r;
}

/** Un canal con la foto ficticia cargada y un cliente falso conectado; `soltar` lo detiene. */
async function canalConCliente({ contrapresion, plazoVaciadoMs = PLAZO_FALSO_MS }) {
  let texto = FOTO_BASE;
  const canal = crearCanal({
    contexto: { encabezados: {} }, leer: async () => Buffer.from(texto), validar: validarFoto, sesiones: { existe: () => true },
    plazoVaciadoMs, pingMs: HORA_MS, aviso: () => {},
  });
  await canal.revisar();
  const res = respuestaFalsa({ contrapresion });
  canal.conectar({ socket: { setNoDelay() {} } }, res, 'valor-inventado');
  return { canal, res, poner: (nuevo) => { texto = nuevo; } };
}
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

test('si no llega «drain» en el plazo (80 ms inyectados), el cliente se corta solo', async () => {
  const { canal, res } = await canalConCliente({ contrapresion: true });
  try {
    assert.equal(res.cortes, 0);
    await pausa(PLAZO_FALSO_MS * 3);
    assert.equal(res.cortes, 1);
    assert.equal(canal.cuantos(), 0);
  } finally { canal.detener(); }
});

test('si «drain» llega a tiempo, el plazo se limpia y el cliente sigue', async () => {
  const { canal, res } = await canalConCliente({ contrapresion: true });
  try {
    res.writableNeedDrain = false;
    res.emit('drain');
    await pausa(PLAZO_FALSO_MS * 3);
    assert.equal(res.cortes, 0);
    assert.equal(canal.cuantos(), 1);
  } finally { canal.detener(); }
});

test('en el siguiente envío con contrapresión (delta o foto) se corta al instante y no se escribe más', async () => {
  const { canal, res, poner } = await canalConCliente({ contrapresion: true, plazoVaciadoMs: HORA_MS });
  try {
    assert.equal(res.escrituras.length, 1);
    poner(fotoCon(1));
    await canal.revisar();
    assert.equal(res.cortes, 1);
    assert.equal(res.escrituras.length, 1);
    assert.equal(canal.cuantos(), 0);
  } finally { canal.detener(); }
});

test('un cliente con contrapresión tampoco recibe el ping: se corta', async () => {
  let tic;
  const canal = crearCanal({
    contexto: { encabezados: {} }, leer: async () => Buffer.from(FOTO_BASE), validar: validarFoto, sesiones: { existe: () => true },
    programar: (f) => { tic = f; return setInterval(() => {}, HORA_MS); }, plazoVaciadoMs: HORA_MS, aviso: () => {},
  });
  try {
    await canal.revisar();
    const res = respuestaFalsa({ contrapresion: true });
    canal.conectar({ socket: { setNoDelay() {} } }, res, 'valor-inventado');
    tic();
    assert.equal(res.cortes, 1);
    assert.equal(canal.cuantos(), 0);
  } finally { canal.detener(); }
});

test('detener corta a todos, limpia sus plazos y es idempotente', async () => {
  const { canal, res } = await canalConCliente({ contrapresion: true, plazoVaciadoMs: HORA_MS });
  canal.detener();
  canal.detener();
  assert.equal(res.writableEnded, true);
  assert.equal(canal.cuantos(), 0);
  const otra = respuestaFalsa({ contrapresion: false });
  canal.conectar({ socket: { setNoDelay() {} } }, otra, 'v');
  assert.equal(otra.escrituras.length, 0, 'detenido: no acepta clientes');
});

test('logout corta al instante los flujos de esa sesión (con ping de 15 s) y no toca a los de otra', async () => {
  await servidor();
  const cookieA = t.cookie;
  const cookieB = await iniciarSesion(t.puerto);
  const a1 = await abrir({ cookie: cookieA });
  const a2 = await abrir({ cookie: cookieA });
  const b = await abrir({ cookie: cookieB });
  await Promise.all([a1.esperarEventos(1), a2.esperarEventos(1), b.esperarEventos(1)]);
  const salida = await pedir(t.puerto, '/logout', 'POST', { cookie: cookieA });
  assert.equal(salida.estado, 303);
  await a1.esperarCierre(500);
  await a2.esperarCierre(500);
  assert.equal(b.cerrado(), false);
  assert.equal(t.servidor.canal.cuantos(), 1);
  assert.equal((await abrirFlujo(t.puerto, { cookie: cookieA })).estado, 401);
});

test('expiración de la sesión: el flujo se corta en el siguiente ping', async () => {
  let ahora = 1_800_000_000_000;
  await servidor({ reloj: () => ahora, canal: { pingMs: 100 } });
  const f = await abrir();
  await f.esperarEventos(3);
  assert.equal(f.cerrado(), false);
  ahora += SESION.vigenciaMs + 1;
  await f.esperarCierre(1500);
  assert.equal(t.servidor.canal.cuantos(), 0);
});

test('el flujo sobrevive a los tiempos de Node (requestTimeout, headersTimeout, socket) con tiempos cortos y ping de 100 ms', async () => {
  await servidor({ tiempos: TIEMPOS_CORTOS, canal: { pingMs: 100 } });
  const f = await abrir();
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(f.cerrado(), false);
  assert.ok(f.eventos.length >= 8, `solo ${f.eventos.length} eventos`);
  assert.ok(f.eventos.slice(1).every((e) => e.evento === 'ping'));
  await cambiar(fotoCon(1));
  await hasta(() => f.eventos.at(-1).evento === 'delta', 'un delta tras 1 s de flujo');
});

test('control de la prueba anterior: con los mismos tiempos cortos y SIN ping, el socket sí corta el flujo', async () => {
  await servidor({ tiempos: TIEMPOS_CORTOS, canal: { pingMs: HORA_MS } });
  const f = await abrir();
  await f.esperarCierre(3 * 1000);
  assert.equal(t.servidor.canal.cuantos(), 0);
});

test('modo abierto: /eventos da 200 sin cookie, con los 5 encabezados, y el ping no revalida sesión', async () => {
  await servidor({ abierto: true, sinSesion: true, canal: { pingMs: 100 } });
  const f = await abrirFlujo(t.puerto);
  abiertos.push(f);
  assert.equal(f.estado, 200);
  for (const [nombre, valor] of Object.entries(encabezadosEsperados())) assert.equal(f.encabezados[nombre], valor, nombre);
  assert.equal(f.encabezados['cache-control'], 'no-store');
  assert.equal(f.encabezados['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(f.encabezados['set-cookie'], undefined);
  await f.esperarEventos(4);
  assert.equal(f.eventos[0].evento, 'foto');
  assert.ok(f.eventos.slice(1, 4).every((e) => e.evento === 'ping'));
  const salida = await pedir(t.puerto, '/logout', 'POST', { cookie: null });
  assert.equal(salida.estado, 303);
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(f.cerrado(), false);
  assert.equal(t.servidor.canal.cuantos(), 1);
});
