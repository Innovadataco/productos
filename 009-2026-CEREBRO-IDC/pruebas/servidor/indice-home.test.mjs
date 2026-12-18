// El índice del servidor es el Home: `/` sirve home.html; index.html y monitor.html siguen por su ruta.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { segmentosSeguros } from '../../servidor/ruta.mjs';
import { INDICE } from '../../servidor/constantes.mjs';
import { CLAVE_PRUEBA, USUARIO_PRUEBA, conServidor, cuerpoLogin, cookieDe, pedir } from './ayuda.mjs';

const HOME = '<h1>home de prueba</h1>';
const CONTROL = '<h1>control de prueba</h1>';
const MAPA = '<h1>mapa de prueba</h1>';
const ARCHIVOS = { 'home.html': HOME, 'index.html': CONTROL, 'monitor.html': MAPA, 'foto.json': '{}' };

let t;
before(async () => { t = await conServidor(ARCHIVOS); });
after(async () => { await t.cerrar(); });

test('INDICE es home.html y la raíz se traduce a ese segmento', () => {
  assert.equal(INDICE, 'home.html');
  assert.deepEqual(segmentosSeguros('/'), ['home.html']);
  assert.deepEqual(segmentosSeguros('/?x=1'), ['home.html']);
});

test('GET / y HEAD / devuelven los bytes de home.html', async () => {
  const g = await pedir(t.puerto, '/');
  assert.equal(g.estado, 200);
  assert.equal(g.cuerpo, HOME);
  const h = await pedir(t.puerto, '/', 'HEAD');
  assert.equal(h.estado, 200);
  assert.equal(h.cuerpo, '');
  assert.equal(h.encabezados['content-length'], String(Buffer.byteLength(HOME)));
  assert.equal(h.encabezados['content-type'], 'text/html; charset=utf-8');
});

test('/index.html y /monitor.html responden por su ruta, con su propio contenido', async () => {
  const c = await pedir(t.puerto, '/index.html');
  assert.equal(c.estado, 200);
  assert.equal(c.cuerpo, CONTROL);
  const m = await pedir(t.puerto, '/monitor.html');
  assert.equal(m.estado, 200);
  assert.equal(m.cuerpo, MAPA);
  assert.equal((await pedir(t.puerto, '/home.html')).cuerpo, HOME);
});

test('sin home.html, / da 404 y /index.html sigue dando 200', async () => {
  const s = await conServidor({ 'index.html': CONTROL, 'foto.json': '{}' });
  try {
    assert.equal((await pedir(s.puerto, '/')).estado, 404);
    assert.equal((await pedir(s.puerto, '/', 'HEAD')).estado, 404);
    const c = await pedir(s.puerto, '/index.html');
    assert.equal(c.estado, 200);
    assert.equal(c.cuerpo, CONTROL);
  } finally { await s.cerrar(); }
});

test('POST /login entra con 303 a / y GET / con esa cookie da el Home; sin cookie no', async () => {
  const s = await conServidor(ARCHIVOS, { sinSesion: true });
  try {
    const r = await pedir(s.puerto, '/login', 'POST', { cookie: null, cuerpo: cuerpoLogin(USUARIO_PRUEBA, CLAVE_PRUEBA) });
    assert.equal(r.estado, 303);
    assert.equal(r.encabezados.location, '/');
    const cookie = cookieDe(r);
    assert.ok(cookie);
    const con = await pedir(s.puerto, '/', 'GET', { cookie });
    assert.equal(con.estado, 200);
    assert.equal(con.cuerpo, HOME);
    assert.notEqual((await pedir(s.puerto, '/', 'GET', { cookie: null })).estado, 200);
  } finally { await s.cerrar(); }
});

test('en modo abierto (--login no) / da el Home sin cookie', async () => {
  const s = await conServidor(ARCHIVOS, { sinSesion: true, abierto: true });
  try {
    const r = await pedir(s.puerto, '/', 'GET', { cookie: null });
    assert.equal(r.estado, 200);
    assert.equal(r.cuerpo, HOME);
    assert.equal((await pedir(s.puerto, '/index.html', 'GET', { cookie: null })).cuerpo, CONTROL);
  } finally { await s.cerrar(); }
});

test('el traversal sigue cerrado: no hay escape ni por la raíz ni por el índice', async () => {
  const rutas = ['/..', '/home.html/..', '//home.html', '/%2e%2e/home.html', '/home.html%00', '/./', '///'];
  for (const ruta of rutas) assert.equal((await pedir(t.puerto, ruta)).estado, 404, ruta);
  for (const crudo of ['', 'home.html', '*', '/..', '/a//b']) assert.equal(segmentosSeguros(crudo), null, crudo);
});
