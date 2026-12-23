// El botón «Cerrar sesión» solo existe con login: con `--login no` el servidor sirve index.html sin él.
// Se prueba con el index.html real de la página, que es lo que se despliega.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quitarBotonSalir } from '../../servidor/boton-salir.mjs';
import { conServidor, pedir } from './ayuda.mjs';

const INDEX = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const FORMULARIO = '<form method="post" action="/logout"><button type="submit">Cerrar sesión</button></form>';
const HOME = `<h1>inicio ficticio</h1>\n${FORMULARIO}\n`;
const ARCHIVOS = { 'index.html': INDEX, 'home.html': HOME, 'foto.json': '{"x":1}', 'sub/index.html': HOME };

let conLogin;
let sinLogin;
before(async () => {
  conLogin = await conServidor(ARCHIVOS);
  sinLogin = await conServidor(ARCHIVOS, { sinSesion: true, abierto: true });
});
after(async () => { await conLogin.cerrar(); await sinLogin.cerrar(); });

test('control positivo: el index.html real trae el botón una sola vez', () => {
  assert.equal(INDEX.split(FORMULARIO).length - 1, 1);
});

test('con login: /index.html se sirve idéntico, con el botón «Cerrar sesión»', async () => {
  const r = await pedir(conLogin.puerto, '/index.html', 'GET', { cookie: conLogin.cookie });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo, INDEX);
  assert.ok(r.cuerpo.includes(FORMULARIO));
});

test('sin login: /index.html no trae el botón ni el formulario de /logout, y lo demás queda igual', async () => {
  const r = await pedir(sinLogin.puerto, '/index.html', 'GET', { cookie: null });
  assert.equal(r.estado, 200);
  assert.ok(!r.cuerpo.includes('action="/logout"'), 'sin formulario de /logout');
  assert.ok(!r.cuerpo.includes('Cerrar sesión'), 'sin el texto del botón');
  assert.equal(r.cuerpo, INDEX.replace(`\n${FORMULARIO}`, ''), 'solo se quita el formulario y su salto de línea');
  assert.ok(r.cuerpo.includes('<h1 class="valor" id="titulo-pagina"'), 'el título sigue');
});

test('sin login: Content-Length y HEAD cuadran con el cuerpo recortado', async () => {
  const get = await pedir(sinLogin.puerto, '/index.html', 'GET', { cookie: null });
  const head = await pedir(sinLogin.puerto, '/index.html', 'HEAD', { cookie: null });
  assert.equal(Number(get.encabezados['content-length']), Buffer.byteLength(get.cuerpo));
  assert.equal(head.encabezados['content-length'], get.encabezados['content-length']);
  assert.equal(head.cuerpo, '');
});

test('sin login: solo cambia index.html; otro archivo con el mismo formulario sale intacto', async () => {
  const r = await pedir(sinLogin.puerto, '/home.html', 'GET', { cookie: null });
  assert.equal(r.cuerpo, HOME);
  assert.equal((await pedir(sinLogin.puerto, '/foto.json', 'GET', { cookie: null })).cuerpo, '{"x":1}');
});

test('sin login: un index.html de otra carpeta sale intacto', async () => {
  const r = await pedir(sinLogin.puerto, '/sub/index.html', 'GET', { cookie: null });
  assert.equal(r.estado, 200);
  assert.equal(r.cuerpo, HOME);
});

test('sin login: /Index.html (el disco de macOS no distingue mayúsculas) también sale sin el botón', async () => {
  const r = await pedir(sinLogin.puerto, '/Index.html', 'GET', { cookie: null });
  // En un disco que distingue mayúsculas da 404 y no hay nada que quitar; en macOS sirve el mismo archivo.
  if (r.estado === 200) assert.ok(!r.cuerpo.includes('action="/logout"'));
  else assert.equal(r.estado, 404);
});

test('sin login: /logout sigue respondiendo igual que hoy (el servidor y el login no cambian)', async () => {
  const r = await pedir(sinLogin.puerto, '/logout', 'POST', { cookie: null });
  assert.equal(r.estado, 303);
  assert.equal(r.encabezados.location, '/login');
});

test('quitarBotonSalir: sin el formulario devuelve los mismos bytes; con él, lo quita una sola vez', () => {
  const ajeno = Buffer.from('<p>otra pagina</p>');
  assert.equal(quitarBotonSalir(ajeno), ajeno);
  const quitado = quitarBotonSalir(Buffer.from(INDEX));
  assert.ok(Buffer.isBuffer(quitado));
  assert.ok(quitado.length < Buffer.byteLength(INDEX));
  assert.equal(quitado.toString().includes('action="/logout"'), false);
});
