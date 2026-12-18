// Modo abierto `--login no`: solo por argv, sin tocar el resto; sin la opción el login se exige en todo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { arrancar, leerOpciones } from '../../servidor/servidor.mjs';
import { INDICE, NOMBRES_ENCABEZADOS, TEXTO_SIN_LOGIN } from '../../servidor/constantes.mjs';
import { FOTO_BASE, abrirFlujo } from './ayuda-eventos.mjs';
import { NOMBRE_COOKIE, conServidor, crearArchivoAcceso, crearRaiz, encabezadosEsperados, pedir } from './ayuda.mjs';

const SERVIDOR = fileURLToPath(new URL('../../servidor/servidor.mjs', import.meta.url));
const CARPETA_SERVIDOR = new URL('../../servidor/', import.meta.url);
const ESPERA_MS = 10 * 1000;
const NAVEGACION = { Accept: 'text/html' };
const ARCHIVOS = {
  [INDICE]: '<h1>inicio</h1>',
  'foto.json': '{"x":1}',
  'app/principal.mjs': 'export const a = 1;',
  'esquema/validar.mjs': 'export const b = 2;',
};
const RUTAS_PROTEGIDAS = ['/', '/foto.json', '/eventos', '/app/principal.mjs', '/esquema/validar.mjs', '/no-existe.html'];

let cerrado;
let abierto;
before(async () => {
  cerrado = await conServidor(ARCHIVOS, { sinSesion: true });
  abierto = await conServidor(ARCHIVOS, { sinSesion: true, abierto: true });
});
after(async () => { await cerrado.cerrar(); await abierto.cerrar(); });

test('sin la opción, sin cookie: toda ruta da 401 y una navegación va a /login', async () => {
  for (const ruta of RUTAS_PROTEGIDAS) {
    const r = await pedir(cerrado.puerto, ruta, 'GET', { cookie: null });
    assert.equal(r.estado, 401, ruta);
    assert.equal(r.cuerpo, 'No autorizado', ruta);
    const nav = await pedir(cerrado.puerto, ruta, 'GET', { cookie: null, cabeceras: NAVEGACION });
    assert.equal(nav.estado, 303, ruta);
    assert.equal(nav.encabezados.location, '/login', ruta);
  }
});

test('abierto distinto de true (no, 1, "si", "true", null, undefined) no abre nada', async () => {
  for (const valor of ['no', 1, 'si', 'true', null, undefined, {}]) {
    const t = await conServidor(ARCHIVOS, { sinSesion: true, abierto: valor });
    try {
      assert.equal((await pedir(t.puerto, '/foto.json', 'GET', { cookie: null })).estado, 401, String(valor));
    } finally { await t.cerrar(); }
  }
});

test('abierto: 200 sin cookie en la página, la foto y los módulos, con los 6 encabezados, no-store y Vary', async () => {
  const esperados = encabezadosEsperados();
  for (const ruta of ['/', '/foto.json', '/app/principal.mjs', '/esquema/validar.mjs']) {
    const r = await pedir(abierto.puerto, ruta, 'GET', { cookie: null });
    assert.equal(r.estado, 200, ruta);
    for (const [nombre, valor] of Object.entries(esperados)) assert.equal(r.encabezados[nombre], valor, `${ruta} ${nombre}`);
    assert.equal(Object.keys(esperados).length, NOMBRES_ENCABEZADOS.length);
    assert.equal(r.encabezados['cache-control'], 'no-store', ruta);
    assert.equal(r.encabezados.vary, 'Cookie', ruta);
    assert.equal(r.encabezados['set-cookie'], undefined, ruta);
  }
});

test('abierto: HEAD, 404 y 405 siguen siendo los de siempre, con los mismos encabezados', async () => {
  const esperados = encabezadosEsperados();
  const head = await pedir(abierto.puerto, '/', 'HEAD', { cookie: null });
  assert.equal(head.estado, 200);
  assert.equal(head.cuerpo, '');
  const falta = await pedir(abierto.puerto, '/no-existe.html', 'GET', { cookie: null });
  assert.equal(falta.estado, 404);
  const post = await pedir(abierto.puerto, '/', 'POST', { cookie: null });
  assert.equal(post.estado, 405);
  assert.equal(post.encabezados.allow, 'GET, HEAD');
  for (const r of [head, falta, post]) {
    for (const [nombre, valor] of Object.entries(esperados)) assert.equal(r.encabezados[nombre], valor, `${r.estado} ${nombre}`);
    assert.equal(r.encabezados['cache-control'], 'no-store');
    assert.equal(r.encabezados.vary, 'Cookie');
  }
});

test('abierto: GET /login redirige a / y no pone Set-Cookie', async () => {
  const r = await pedir(abierto.puerto, '/login', 'GET', { cookie: null });
  assert.equal(r.estado, 303);
  assert.equal(r.encabezados.location, '/');
  assert.equal(r.encabezados['set-cookie'], undefined);
  const nav = await pedir(abierto.puerto, '/login', 'GET', { cookie: null, cabeceras: NAVEGACION });
  assert.equal(nav.estado, 303);
  assert.equal(nav.encabezados.location, '/');
});

test('abierto: POST /logout funciona sin sesión y no rompe el servidor', async () => {
  const r = await pedir(abierto.puerto, '/logout', 'POST', { cookie: null });
  assert.equal(r.estado, 303);
  assert.equal(r.encabezados.location, '/login');
  assert.equal((await pedir(abierto.puerto, '/', 'GET', { cookie: null })).estado, 200);
  const sinOrigen = await pedir(abierto.puerto, '/logout', 'POST', { cookie: null, origen: null });
  assert.equal(sinOrigen.estado, 403);
});

test('abierto: una cookie ajena o mal formada no cambia nada', async () => {
  const r = await pedir(abierto.puerto, '/foto.json', 'GET', { cookie: `${NOMBRE_COOKIE}=!!!` });
  assert.equal(r.estado, 200);
  assert.equal(r.encabezados['set-cookie'], undefined);
});

test('abierto sigue exigiendo --acceso cargado: sin archivo de acceso válido no arranca', async () => {
  const t = await crearRaiz(ARCHIVOS);
  try {
    await assert.rejects(arrancar({ raiz: t.raiz, puerto: 0, acceso: `${t.base}/no-existe`, abierto: true }));
    const acceso = await crearArchivoAcceso(t.base, { modo: 0o644 });
    await assert.rejects(arrancar({ raiz: t.raiz, puerto: 0, acceso, abierto: true }));
  } finally { await t.borrar(); }
});

test('abierto: /eventos da 200 text/event-stream sin cookie y con los mismos 5 encabezados; sin la opción, 401 o 303', async () => {
  const archivos = { ...ARCHIVOS, 'foto.json': await readFile(new URL('../fixtures/foto.ficticio.json', import.meta.url), 'utf8') };
  const conFoto = await conServidor(archivos, { sinSesion: true, abierto: true });
  const sinOpcion = await conServidor(archivos, { sinSesion: true });
  try {
    const flujo = await abrirFlujo(conFoto.puerto);
    assert.equal(flujo.estado, 200);
    assert.equal(flujo.encabezados['content-type'], 'text/event-stream; charset=utf-8');
    assert.equal(flujo.encabezados['cache-control'], 'no-store');
    assert.equal(flujo.encabezados.vary, 'Cookie');
    assert.equal(flujo.encabezados['set-cookie'], undefined);
    for (const [nombre, valor] of Object.entries(encabezadosEsperados())) assert.equal(flujo.encabezados[nombre], valor, nombre);
    await flujo.esperarEventos(1);
    assert.equal(flujo.eventos[0].evento, 'foto');
    flujo.cerrar();
    assert.equal((await abrirFlujo(sinOpcion.puerto)).estado, 401);
    assert.equal((await abrirFlujo(sinOpcion.puerto, { cabeceras: NAVEGACION })).estado, 303);
  } finally {
    await conFoto.cerrar();
    await sinOpcion.cerrar();
  }
});

const BASE = ['--raiz', '/r', '--puerto', '5090', '--acceso', '/a'];
const con = (...extra) => [...BASE, ...extra];

test('leerOpciones: sin --login el login se exige (abierto false)', () => {
  const o = leerOpciones(BASE);
  assert.deepEqual(o, { raiz: '/r', puerto: 5090, acceso: '/a', abierto: false });
});

test('leerOpciones: --login no abre y --login si no, en cualquier orden', () => {
  assert.equal(leerOpciones(con('--login', 'no')).abierto, true);
  assert.equal(leerOpciones(con('--login', 'si')).abierto, false);
  const antes = leerOpciones(['--login', 'no', ...BASE]);
  const medio = leerOpciones(['--puerto', '5090', '--login', 'no', '--raiz', '/r', '--acceso', '/a']);
  for (const o of [antes, medio]) assert.deepEqual(o, { raiz: '/r', puerto: 5090, acceso: '/a', abierto: true });
  assert.equal(leerOpciones(['--acceso', '/a', '--login', 'si', '--puerto', '5090', '--raiz', '/r']).abierto, false);
});

test('leerOpciones rechaza lo que no es exactamente la forma cerrada', () => {
  const malos = {
    'con "="': [...BASE, '--login=no'],
    'repetida': con('--login', 'no', '--login', 'si'),
    'valor desconocido': con('--login', 'x'),
    'valor en mayúscula': con('--login', 'NO'),
    'valor vacío': con('--login', ''),
    'valor con forma de opción': con('--login', '--raiz'),
    'sin valor': con('--login'),
    'sin --acceso': ['--raiz', '/r', '--puerto', '5090', '--login', 'no'],
    'sin --raiz': ['--puerto', '5090', '--acceso', '/a', '--login', 'no'],
    'sin --puerto': ['--raiz', '/r', '--acceso', '/a', '--login', 'no'],
    'noveno argumento': con('--login', 'no', 'x'),
    'otra opción': con('--extra', 'x'),
    'repite una obligatoria en lugar de --login': ['--raiz', '/r', '--puerto', '5090', '--acceso', '/a', '--raiz', '/r'],
    'solo --login': ['--login', 'no'],
    'vacío': [],
    'siete argumentos': con('--login'),
  };
  for (const [nombre, argv] of Object.entries(malos)) assert.equal(leerOpciones(argv), null, nombre);
});

test('leerOpciones sigue validando el puerto con --login', () => {
  for (const p of ['0', '1023', '65536', '-1', 'abc', '']) {
    assert.equal(leerOpciones(['--raiz', '/r', '--puerto', p, '--acceso', '/a', '--login', 'no']), null, p);
  }
});

test('ningún servidor/*.mjs lee process.env: el modo abierto solo viene de argv', () => {
  const archivos = readdirSync(CARPETA_SERVIDOR).filter((n) => n.endsWith('.mjs'));
  assert.ok(archivos.length >= 13);
  for (const nombre of archivos) {
    const texto = readFileSync(new URL(nombre, CARPETA_SERVIDOR), 'utf8');
    assert.ok(!texto.includes('process.env'), nombre);
    assert.ok(!/\benv\s*[:}]|\bprocess\s*\[/.test(texto), nombre);
  }
});

function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = createServer();
    s.on('error', rechazar);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolver(port)); });
  });
}

/** Lanza el servidor como hijo con `extra` en argv y `entorno` añadido; espera «escuchando» y se detiene por su PID. */
async function lanzar(t, puerto, extra, entorno = {}) {
  const acceso = await crearArchivoAcceso(t.base);
  const args = [SERVIDOR, '--raiz', t.raiz, '--puerto', String(puerto), '--acceso', acceso, ...extra];
  const hijo = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...entorno } });
  const salida = { stdout: '', stderr: '' };
  hijo.stdout.on('data', (d) => { salida.stdout += d; });
  hijo.stderr.on('data', (d) => { salida.stderr += d; });
  const cerrar = new Promise((r) => hijo.on('close', (codigo) => r(codigo)));
  const inicio = Date.now();
  while (!salida.stdout.includes('escuchando') && Date.now() - inicio < ESPERA_MS) await new Promise((r) => setTimeout(r, 20));
  return { salida, detener: () => { hijo.kill('SIGTERM'); return cerrar; } };
}

test('TEXTO_SIN_LOGIN es la línea fija acordada, sin datos', () => {
  assert.equal(TEXTO_SIN_LOGIN, 'aviso: servidor sin login (modo temporal autorizado)');
});

test('hijo con --login no: imprime exactamente el aviso y luego «escuchando», y sirve sin cookie', async () => {
  const t = await crearRaiz({ ...ARCHIVOS, 'foto.json': FOTO_BASE });
  const puerto = await puertoLibre();
  const s = await lanzar(t, puerto, ['--login', 'no']);
  try {
    assert.equal(s.salida.stdout, `${TEXTO_SIN_LOGIN}\nescuchando en 127.0.0.1:${puerto}\n`);
    assert.equal((await pedir(puerto, '/foto.json', 'GET', { cookie: null })).estado, 200);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(s.salida.stderr, '');
    assert.equal(s.salida.stdout.split('\n').filter((l) => l.includes('aviso')).length, 1);
  } finally {
    assert.equal(await s.detener(), 0);
    await t.borrar();
  }
});

test('hijo con --login si, o sin la opción, ni avisa ni abre; variables de entorno no lo abren', async () => {
  const t = await crearRaiz(ARCHIVOS);
  try {
    for (const [extra, entorno] of [
      [[], {}],
      [['--login', 'si'], {}],
      [[], { LOGIN: 'no', CEREBRO_LOGIN: 'no', CEREBRO_SIN_LOGIN: '1', SIN_LOGIN: '1', ABIERTO: 'true' }],
    ]) {
      const puerto = await puertoLibre();
      const s = await lanzar(t, puerto, extra, entorno);
      try {
        assert.equal(s.salida.stdout, `escuchando en 127.0.0.1:${puerto}\n`, JSON.stringify(extra));
        assert.equal((await pedir(puerto, '/foto.json', 'GET', { cookie: null })).estado, 401, JSON.stringify(extra));
      } finally { assert.equal(await s.detener(), 0); }
    }
  } finally { await t.borrar(); }
});
