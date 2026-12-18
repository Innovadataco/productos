// Endurecimiento (B-4 keep-alive y B-6 HSTS): tiempos explícitos, tope por conexión, SSE vivo y HSTS en toda respuesta.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { readFileSync } from 'node:fs';
import { INDICE, MAX_PETICIONES_POR_CONEXION, NOMBRES_ENCABEZADOS, PING_MS, TIEMPOS } from '../../servidor/constantes.mjs';
import { analizarEncabezados } from '../../servidor/encabezados.mjs';
import { FOTO_BASE, VIGILANTE_QUIETO, abrirFlujo, hasta } from './ayuda-eventos.mjs';
import { conServidor, pedir, pedirCrudo, RUTA_HEADERS } from './ayuda.mjs';

const SEGUNDO_MS = 1000;
const DIAS_ANIO = 365;
const SEGUNDOS_DIA = 24 * 60 * 60;
const HSTS = `max-age=${DIAS_ANIO * SEGUNDOS_DIA}; includeSubDomains`;
const KEEP_CORTO_MS = 150;
const TIEMPOS_CORTOS = Object.freeze({ requestTimeout: 2 * SEGUNDO_MS, headersTimeout: 1 * SEGUNDO_MS, keepAliveTimeout: KEEP_CORTO_MS, socketTimeout: 5 * SEGUNDO_MS, connectionsCheckingInterval: 50 });
const ARCHIVOS = { [INDICE]: 'x', 'foto.json': FOTO_BASE };
let t;
const abiertos = [];

afterEach(async () => {
  for (const f of abiertos.splice(0)) f.cerrar();
  if (t) await t.cerrar();
  t = null;
});

const cierraAntesDe = (socket, ms) => new Promise((resolver) => {
  const reloj = setTimeout(() => resolver(false), ms);
  socket.on('close', () => { clearTimeout(reloj); resolver(true); });
  socket.on('error', () => {});
  socket.resume();
});

test('B-4a. producción: keepAliveTimeout explícito de 5 s, menor que headersTimeout y éste menor que requestTimeout', () => {
  assert.equal(TIEMPOS.keepAliveTimeout, 5 * SEGUNDO_MS);
  assert.ok(TIEMPOS.headersTimeout > TIEMPOS.keepAliveTimeout);
  assert.ok(TIEMPOS.requestTimeout >= TIEMPOS.headersTimeout);
  assert.equal(MAX_PETICIONES_POR_CONEXION, 100);
});

test('B-4b. el servidor arranca con esos valores y el tope de peticiones por conexión', async () => {
  t = await conServidor(ARCHIVOS);
  assert.equal(t.servidor.keepAliveTimeout, TIEMPOS.keepAliveTimeout);
  assert.equal(t.servidor.headersTimeout, TIEMPOS.headersTimeout);
  assert.equal(t.servidor.maxRequestsPerSocket, MAX_PETICIONES_POR_CONEXION);
});

test('B-4c. una conexión keep-alive inactiva se cierra pasado keepAliveTimeout', async () => {
  t = await conServidor(ARCHIVOS, { tiempos: TIEMPOS_CORTOS });
  const socket = connect({ port: t.puerto, host: '127.0.0.1' });
  const cierre = cierraAntesDe(socket, 5 * SEGUNDO_MS);
  socket.write(`GET / HTTP/1.1\r\nHost: x\r\nCookie: ${t.cookie}\r\n\r\n`);
  assert.equal(await cierre, true);
});

test('B-4d. con el tope de peticiones por conexión, la última lleva Connection: close y la conexión se cierra', async () => {
  t = await conServidor(ARCHIVOS, { maxPeticionesPorConexion: 2, tiempos: TIEMPOS_CORTOS });
  const trozos = [];
  const socket = connect({ port: t.puerto, host: '127.0.0.1' });
  socket.on('data', (d) => trozos.push(d));
  const cierre = cierraAntesDe(socket, 5 * SEGUNDO_MS);
  const una = `GET / HTTP/1.1\r\nHost: x\r\nCookie: ${t.cookie}\r\n\r\n`;
  socket.write(una);
  await hasta(() => Buffer.concat(trozos).toString().includes('\r\n\r\nx'), 'primera respuesta');
  socket.write(una);
  assert.equal(await cierre, true);
  const texto = Buffer.concat(trozos).toString();
  assert.equal(texto.match(/HTTP\/1\.1 200/g).length, 2);
  assert.match(texto.split('HTTP/1.1 200')[2], /connection: close/i);
  assert.doesNotMatch(texto.split('HTTP/1.1 200')[1], /connection: close/i);
});

test('B-4e. el flujo SSE sigue vivo pasado keepAliveTimeout y recibe el ping', async () => {
  t = await conServidor(ARCHIVOS, { tiempos: TIEMPOS_CORTOS, vigilante: VIGILANTE_QUIETO, canal: { pingMs: 3 * KEEP_CORTO_MS }, maxPeticionesPorConexion: 1 });
  const f = await abrirFlujo(t.puerto, { cookie: t.cookie });
  abiertos.push(f);
  await hasta(() => f.eventos.some((e) => e.evento === 'ping'), 'ping tras keepAliveTimeout', 3 * SEGUNDO_MS);
  assert.equal(t.servidor.canal.cuantos(), 1);
  assert.ok(PING_MS > TIEMPOS.keepAliveTimeout, 'el ping real (15 s) es mayor que keep-alive: solo vale porque el SSE no está inactivo');
});

test('B-6a. sitio/_headers trae HSTS exacto, sin preload, y lo lee el analizador', () => {
  assert.ok(NOMBRES_ENCABEZADOS.includes('Strict-Transport-Security'));
  const leidos = analizarEncabezados(readFileSync(RUTA_HEADERS, 'utf8'));
  assert.equal(leidos['Strict-Transport-Security'], HSTS);
  assert.ok(!/preload/i.test(leidos['Strict-Transport-Security']));
});

test('B-6b. HSTS en 200, 303, 401, 404, 405, 400 y 431', async () => {
  t = await conServidor(ARCHIVOS);
  const sin = { cookie: null };
  const respuestas = [
    await pedir(t.puerto, '/'),
    await pedir(t.puerto, '/', 'GET', { ...sin, cabeceras: { Accept: 'text/html' } }),
    await pedir(t.puerto, '/', 'GET', sin),
    await pedir(t.puerto, '/login', 'GET', sin),
    await pedir(t.puerto, '/no-existe.html'),
    await pedir(t.puerto, '/', 'PUT'),
    await pedirCrudo(t.puerto, 'GET /\u0001 HTTP/1.1\r\nHost: x\r\n\r\n'),
    await pedirCrudo(t.puerto, `GET / HTTP/1.1\r\nHost: x\r\nX-R: ${'a'.repeat(2 ** 15)}\r\n\r\n`),
  ];
  assert.deepEqual(respuestas.map((r) => r.estado), [200, 303, 401, 200, 404, 405, 400, 431]);
  for (const r of respuestas) assert.equal(r.encabezados['strict-transport-security'], HSTS, String(r.estado));
});

test('B-6c. HSTS en el flujo SSE', async () => {
  t = await conServidor(ARCHIVOS, { vigilante: VIGILANTE_QUIETO });
  const f = await abrirFlujo(t.puerto, { cookie: t.cookie });
  abiertos.push(f);
  assert.equal(f.encabezados['strict-transport-security'], HSTS);
});
