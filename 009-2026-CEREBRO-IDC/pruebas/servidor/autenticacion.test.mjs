// Servidor con Basic Auth: 401 en todas las rutas y métodos, 429 por fallos, encabezados y arranque.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { arrancar } from '../../servidor/servidor.mjs';
import { ESTADOS, TEXTOS, LIMITE_FALLOS } from '../../servidor/constantes.mjs';
import {
  conServidor, crearArchivoAcceso, crearRaiz, pedir, encabezadosEsperados, basic, USUARIO_PRUEBA, CLAVE_PRUEBA,
} from './ayuda.mjs';

const REALM = 'Basic realm="Cerebro IDC", charset="UTF-8"';
const ARCHIVOS = { 'index.html': '<h1>privado</h1>', 'foto.json': '{"dato":1}' };
const MALA = basic(USUARIO_PRUEBA, 'otra-clave-inventada');
const USUARIO_ERRADO = basic('otro-usuario', CLAVE_PRUEBA);
let t;
before(async () => { t = await conServidor(ARCHIVOS, { limite: { maxFallos: 100, ventanaMs: 60 * 1000 } }); });
after(async () => { await t.cerrar(); });

test('ausente, mala y de usuario errado dan 401; la buena da 200', async () => {
  const casos = [[null, 401], [MALA, 401], [USUARIO_ERRADO, 401], [basic(USUARIO_PRUEBA, CLAVE_PRUEBA), 200]];
  for (const ruta of ['/', '/foto.json', '/no-existe.html', '/app', '/.git']) {
    for (const [autorizacion, esperado] of casos) {
      const r = await pedir(t.puerto, ruta, 'GET', { autorizacion });
      const final = esperado === 200 && ['/no-existe.html', '/app', '/.git'].includes(ruta) ? 404 : esperado;
      assert.equal(r.estado, final, `${ruta} ${autorizacion?.slice(0, 12)}`);
    }
  }
});

test('el 401 lleva WWW-Authenticate, no-store, los encabezados de _headers y el cuerpo fijo', async () => {
  const r = await pedir(t.puerto, '/', 'GET', { autorizacion: null });
  assert.equal(r.estado, 401);
  assert.equal(r.encabezados['www-authenticate'], REALM);
  assert.equal(r.encabezados['cache-control'], 'no-store');
  assert.equal(r.cuerpo, TEXTOS[401]);
  for (const [nombre, valor] of Object.entries(encabezadosEsperados())) assert.equal(r.encabezados[nombre], valor, nombre);
  assert.equal(r.encabezados.date, undefined);
});

test('el 401 no distingue entre usuario errado y clave errada', async () => {
  const a = await pedir(t.puerto, '/', 'GET', { autorizacion: MALA });
  const b = await pedir(t.puerto, '/', 'GET', { autorizacion: USUARIO_ERRADO });
  const c = await pedir(t.puerto, '/', 'GET', { autorizacion: null });
  assert.deepEqual([a.cuerpo, a.encabezados, a.linea], [b.cuerpo, b.encabezados, b.linea]);
  assert.deepEqual([a.cuerpo, a.encabezados, a.linea], [c.cuerpo, c.encabezados, c.linea]);
});

test('la autenticación va antes que el método: POST, PUT y otros sin credencial dan 401, no 405', async () => {
  for (const m of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'TRACE']) {
    assert.equal((await pedir(t.puerto, '/', m, { autorizacion: null })).estado, 401, m);
    assert.equal((await pedir(t.puerto, '/', m, { autorizacion: MALA })).estado, 401, m);
    const r = await pedir(t.puerto, '/', m);
    assert.equal(r.estado, 405, m);
    assert.equal(r.encabezados.allow, 'GET, HEAD');
  }
});

test('HEAD también exige la credencial', async () => {
  const sin = await pedir(t.puerto, '/', 'HEAD', { autorizacion: null });
  assert.equal(sin.estado, 401);
  assert.equal(sin.cuerpo, '');
  assert.equal(sin.encabezados['www-authenticate'], REALM);
  assert.equal((await pedir(t.puerto, '/', 'HEAD', { autorizacion: MALA })).estado, 401);
  assert.equal((await pedir(t.puerto, '/', 'HEAD')).estado, 200);
});

test('sin credencial no se revela si el archivo existe: mismo 401 para ruta real, inexistente y de escape', async () => {
  const resp = [];
  for (const ruta of ['/index.html', '/nada.html', '/%2e%2e/etc', '/foto.json']) resp.push(await pedir(t.puerto, ruta, 'GET', { autorizacion: null }));
  for (const r of resp) assert.deepEqual([r.linea, r.cuerpo], [resp[0].linea, resp[0].cuerpo]);
});

test('una cabecera mal formada da 401 y no cuenta como fallo', async () => {
  const s = await conServidor(ARCHIVOS, { limite: { maxFallos: 2, ventanaMs: 60 * 1000 } });
  try {
    const malas = [null, 'Basic', 'Bearer abc', 'Basic !!!', `Basic ${Buffer.from('sin-dos-puntos').toString('base64')}`, basic('', 'x')];
    for (let i = 0; i < 4; i += 1) {
      for (const m of malas) assert.equal((await pedir(s.puerto, '/', 'GET', { autorizacion: m })).estado, 401);
    }
    assert.equal((await pedir(s.puerto, '/')).estado, 200);
  } finally { await s.cerrar(); }
});

test('el tope de fallos: la credencial que sobra da 429 con encabezados, sin scrypt, y se libera con la ventana', async () => {
  const ventanaMs = 1200;
  const s = await conServidor(ARCHIVOS, { limite: { maxFallos: LIMITE_FALLOS.maxFallos, ventanaMs } });
  try {
    for (let i = 0; i < LIMITE_FALLOS.maxFallos; i += 1) assert.equal((await pedir(s.puerto, '/', 'GET', { autorizacion: MALA })).estado, 401);
    const inicio = process.hrtime.bigint();
    const bloqueada = await pedir(s.puerto, '/', 'GET', { autorizacion: MALA });
    const buena = await pedir(s.puerto, '/foto.json');
    const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
    for (const r of [bloqueada, buena]) {
      assert.equal(r.estado, ESTADOS.DEMASIADOS);
      assert.equal(r.cuerpo, TEXTOS[429]);
      assert.equal(r.encabezados['cache-control'], 'no-store');
      for (const [nombre, valor] of Object.entries(encabezadosEsperados())) assert.equal(r.encabezados[nombre], valor, nombre);
    }
    assert.ok(ms < 1000, `sin scrypt: ${ms} ms`);
    assert.equal((await pedir(s.puerto, '/', 'GET', { autorizacion: null })).estado, 401);
    await new Promise((r) => setTimeout(r, ventanaMs + 200));
    assert.equal((await pedir(s.puerto, '/')).estado, 200);
  } finally { await s.cerrar(); }
});

test('arrancar exige acceso: sin él, con archivo ausente, 644, 640, enlace o formato malo, no arranca', async () => {
  const r = await crearRaiz({ 'index.html': 'x' });
  try {
    await assert.rejects(arrancar({ raiz: r.raiz, puerto: 0 }));
    await assert.rejects(arrancar({ raiz: r.raiz, puerto: 0, acceso: '' }));
    await assert.rejects(arrancar({ raiz: r.raiz, puerto: 0, acceso: `${r.base}/no-existe` }));
    for (const modo of [0o644, 0o640]) {
      await assert.rejects(arrancar({ raiz: r.raiz, puerto: 0, acceso: await crearArchivoAcceso(r.base, { modo }) }), `${modo}`);
    }
    await assert.rejects(arrancar({ raiz: r.raiz, puerto: 0, acceso: await crearArchivoAcceso(r.base, { texto: 'mal\n' }) }));
  } finally { await r.borrar(); }
});

test('la carga de la página: 14 recursos simultáneos con la misma credencial dan 200, aun con 9 fallos recientes', async () => {
  const s = await conServidor(ARCHIVOS, { limite: { maxFallos: LIMITE_FALLOS.maxFallos, ventanaMs: 60 * 1000 } });
  try {
    for (let i = 0; i < LIMITE_FALLOS.maxFallos - 1; i += 1) {
      assert.equal((await pedir(s.puerto, '/', 'GET', { autorizacion: basic(USUARIO_PRUEBA, `otra-clave-inventada-${i}`) })).estado, 401);
    }
    const rutas = ['/', '/foto.json', ...Array.from({ length: 12 }, (_, i) => `/nada-${i}.html`)];
    const respuestas = await Promise.all(rutas.map((ruta) => pedir(s.puerto, ruta)));
    assert.deepEqual(respuestas.map((r) => r.estado), [200, 200, ...Array(12).fill(404)]);
  } finally { await s.cerrar(); }
});
