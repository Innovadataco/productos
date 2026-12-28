// GET /eventos (SSE): sesión, formato, ids, deltas, avisos de línea fija y encabezados.
import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { aplicar, diferencia } from '../../sitio/esquema/delta.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { lineaAviso } from '../../servidor/canal.mjs';
import { ID_MAX } from '../../servidor/flujo.mjs';
import { NOMBRES_ENCABEZADOS } from '../../servidor/constantes.mjs';
import { FOTO_BASE, VIGILANTE_QUIETO, abrirFlujo, escribirFoto, fotoCon, fotoObjeto, hasta } from './ayuda-eventos.mjs';
import { conServidor, encabezadosEsperados, pedir } from './ayuda.mjs';

const ARCHIVOS = { 'index.html': '<h1>inicio</h1>', 'foto.json': FOTO_BASE };
const SECRETO = 'valor-secreto-inventado-zzz';
let avisos = [];
let t;
const abiertos = [];

async function servidor(opciones = {}) {
  avisos = [];
  const { canal = {}, archivos = ARCHIVOS, ...resto } = opciones;
  t = await conServidor(archivos, { vigilante: VIGILANTE_QUIETO, canal: { aviso: (c) => avisos.push(c), ...canal }, ...resto });
  return t;
}
const abrir = async (opciones) => { const f = await abrirFlujo(t.puerto, { cookie: t.cookie, ...opciones }); abiertos.push(f); return f; };
const ver = async (f, n) => { await f.esperarEventos(n); return f.eventos; };
const cambiar = async (texto) => { await escribirFoto(t, texto); await t.servidor.canal.revisar(); };

afterEach(async () => {
  mock.timers.reset();
  for (const f of abiertos.splice(0)) f.cerrar();
  if (t) await t.cerrar();
  t = null;
});
after(() => mock.reset());

test('sin sesión: /eventos da 401 (y 303 a /login si es navegación), con o sin cookie mala', async () => {
  await servidor();
  const sin = await abrirFlujo(t.puerto);
  assert.equal(sin.estado, 401);
  assert.equal(sin.cuerpo, 'No autorizado');
  const mala = await abrirFlujo(t.puerto, { cookie: '__Host-cerebro=!!!' });
  assert.equal(mala.estado, 401);
  const nav = await abrirFlujo(t.puerto, { cabeceras: { Accept: 'text/html' } });
  assert.equal(nav.estado, 303);
  assert.equal(nav.encabezados.location, '/login');
  assert.equal(t.servidor.canal.cuantos(), 0);
});

test('con sesión: 200 y el primer mensaje es la foto, con id 0 y el JSON en una línea', async () => {
  await servidor();
  const f = await abrir();
  assert.equal(f.estado, 200);
  const [primero] = await ver(f, 1);
  assert.equal(primero.evento, 'foto');
  assert.equal(primero.id, '0');
  assert.ok(!primero.data.includes('\n'));
  const r = validarFoto(primero.data);
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(primero.data), JSON.parse(FOTO_BASE));
  assert.equal(t.servidor.canal.cuantos(), 1);
});

test('encabezados exactos: los 6 de _headers, no-store, Vary, text/event-stream y SIN Content-Length ni Date', async () => {
  await servidor();
  const f = await abrir();
  const h = f.encabezados;
  const esperados = encabezadosEsperados();
  assert.equal(Object.keys(esperados).length, NOMBRES_ENCABEZADOS.length);
  for (const [nombre, valor] of Object.entries(esperados)) assert.equal(h[nombre], valor, nombre);
  assert.equal(h['cache-control'], 'no-store');
  assert.equal(h.vary, 'Cookie');
  assert.equal(h['content-type'], 'text/event-stream; charset=utf-8');
  assert.equal(h['content-length'], undefined);
  assert.equal(h.date, undefined);
  assert.equal(h['set-cookie'], undefined);
  assert.equal(h['transfer-encoding'], 'chunked');
});

test('un cambio llega como delta con id 1 y aplicar + validarFoto lo aceptan', async () => {
  await servidor();
  const f = await abrir();
  const [foto0] = await ver(f, 1);
  await cambiar(fotoCon(1));
  const [, delta] = await ver(f, 2);
  assert.equal(delta.evento, 'delta');
  assert.equal(delta.id, '1');
  assert.ok(!delta.data.includes('\n'));
  const aplicado = aplicar(JSON.parse(foto0.data), JSON.parse(delta.data));
  assert.equal(aplicado.ok, true);
  const validada = validarFoto(JSON.stringify(aplicado.foto));
  assert.equal(validada.ok, true);
  assert.equal(validada.foto.bandeja[0].fecha, 'cambio inventado 1');
  assert.deepEqual(aplicado.foto, JSON.parse(JSON.stringify(validarFoto(fotoCon(1)).foto)));
});

test('la misma foto reescrita con otro formato no cuenta ni se emite; el siguiente cambio real lleva id 1', async () => {
  await servidor();
  const f = await abrir();
  await ver(f, 1);
  await cambiar(JSON.stringify(fotoObjeto(), null, 4));
  await cambiar(`${FOTO_BASE}\n\n`);
  await cambiar(fotoCon(1));
  const eventos = await ver(f, 2);
  assert.equal(eventos.length, 2);
  assert.equal(eventos[1].id, '1');
  assert.deepEqual(avisos, []);
});

test('una foto inválida no se empuja, no sube el id, avisa una vez con código cerrado y sin el valor', async () => {
  await servidor();
  const f = await abrir();
  await ver(f, 1);
  await cambiar(`{"esquema": "${SECRETO}"`);
  await cambiar(`{"esquema": "${SECRETO}", "x": 1`);
  assert.equal(f.eventos.length, 1);
  assert.deepEqual(avisos, ['JSON']);
  const rota = fotoObjeto();
  rota.cabecera.estado_general = SECRETO;
  await cambiar(JSON.stringify(rota));
  assert.deepEqual(avisos, ['JSON', 'LISTA']);
  for (const codigo of avisos) assert.ok(!lineaAviso(codigo).includes(SECRETO));
  assert.equal(f.eventos.length, 1);
  await cambiar(fotoCon(1));
  const eventos = await ver(f, 2);
  assert.equal(eventos[1].id, '1');
  assert.equal(eventos[1].evento, 'delta');
});

test('lineaAviso: una sola línea fija con el código; fuera de la lista cerrada sale DESCONOCIDO', () => {
  assert.equal(lineaAviso('JSON'), 'aviso: foto no válida (JSON)\n');
  assert.equal(lineaAviso('AUSENTE'), 'aviso: foto no válida (AUSENTE)\n');
  for (const raro of [SECRETO, 'a\nb', undefined, null, 7, '']) assert.equal(lineaAviso(raro), 'aviso: foto no válida (DESCONOCIDO)\n');
});

test('foto ausente, ilegible o enlace: se conserva la última válida y el aviso es AUSENTE', async () => {
  await servidor();
  const f = await abrir();
  await ver(f, 1);
  await rm(`${t.raiz}/foto.json`);
  await t.servidor.canal.revisar();
  await t.servidor.canal.revisar();
  assert.deepEqual(avisos, ['AUSENTE']);
  assert.equal(f.eventos.length, 1);
  const otro = await abrir();
  const [vigente] = await ver(otro, 1);
  assert.equal(vigente.evento, 'foto');
  assert.equal(vigente.id, '0');
});

const ROLES = ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro'];
const ESTADOS_ROL = ['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA'];

/** Una foto mínima (sin eventos ni bandeja) y otra con TODOS los roles cambiados: su delta pesa más que ella. */
function parDeFotos() {
  const a = fotoObjeto();
  a.eventos = [];
  a.bandeja = [];
  a.cabecera.bandeja_abiertos = 0;
  const b = structuredClone(a);
  for (const [i, rol] of ROLES.entries()) {
    const nodo = b.nodos[rol];
    Object.assign(nodo, { estado: ESTADOS_ROL[(ESTADOS_ROL.indexOf(nodo.estado) + 1) % 4], ultima_hora: `11:1${i}`, rol_deducido: !nodo.rol_deducido });
  }
  // ya no hay `ultima_texto` que engorde el delta: tambien cambian las integraciones, produccion y la cabecera (el delta sigue pesando mas que la foto)
  for (const n of ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram']) Object.assign(b.nodos[n], { estado: b.nodos[n].estado === 'USADA' ? 'SIN_USO' : 'USADA', ultima_hora: '11:11' });
  Object.assign(b.nodos.github, { commits_hoy: 1 });
  Object.assign(b.nodos.produccion, { arriba: 0, estado: 'CAIDO' });
  Object.assign(b.cabecera, { estado_general: 'FALLA', odin_ultima_sync: '11:00' });
  b.generada = '2026-12-17T11:30-05:00';
  return { a: JSON.stringify(a), b: JSON.stringify(b) };
}

test('un delta tan grande como la foto se manda como foto con el id siguiente', async () => {
  const { a, b } = parDeFotos();
  await servidor({ archivos: { 'foto.json': a } });
  const f = await abrir();
  await ver(f, 1);
  const completa = JSON.stringify(validarFoto(b).foto);
  assert.ok(Buffer.byteLength(JSON.stringify(diferencia(validarFoto(a).foto, validarFoto(b).foto))) >= Buffer.byteLength(completa), 'precondición: delta ≥ foto');
  await cambiar(b);
  const eventos = await ver(f, 2);
  assert.equal(eventos[1].evento, 'foto');
  assert.equal(eventos[1].id, '1');
  assert.deepEqual(JSON.parse(eventos[1].data), JSON.parse(completa));
});

test('conexión nueva tras varios cambios: recibe foto con el id vigente y Last-Event-ID se ignora', async () => {
  await servidor();
  await cambiar(fotoCon(1));
  await cambiar(fotoCon(2));
  for (const cabeceras of [{}, { 'Last-Event-ID': '0' }, { 'Last-Event-ID': '2' }, { 'Last-Event-ID': '999' }, { 'Last-Event-ID': 'basura' }]) {
    const f = await abrir({ cabeceras });
    const [primero] = await ver(f, 1);
    assert.equal(primero.evento, 'foto', JSON.stringify(cabeceras));
    assert.equal(primero.id, '2', JSON.stringify(cabeceras));
    assert.equal(JSON.parse(primero.data).bandeja[0].fecha, 'cambio inventado 2');
  }
});

test('el id vuelve a 0 al llegar a 10^15 − 1 y manda foto a todos los clientes', async () => {
  await servidor({ canal: { idInicial: ID_MAX - 1 } });
  const a = await abrir();
  const b = await abrir();
  assert.equal((await ver(a, 1))[0].id, String(ID_MAX - 1));
  await ver(b, 1);
  await cambiar(fotoCon(1));
  assert.deepEqual([(await ver(a, 2))[1].id, (await ver(a, 2))[1].evento], [String(ID_MAX), 'delta']);
  await cambiar(fotoCon(2));
  for (const f of [a, b]) {
    const ultimo = (await ver(f, f === a ? 3 : 2)).at(-1);
    assert.equal(ultimo.evento, 'foto');
    assert.equal(ultimo.id, '0');
  }
});

test('ping a los 15 s (mock.timers): sin id, nada antes de tiempo, y el flujo sigue abierto', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  await servidor();
  const f = await abrir();
  await ver(f, 1);
  mock.timers.tick(14999);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(f.eventos.length, 1);
  mock.timers.tick(1);
  const [, ping] = await ver(f, 2);
  assert.deepEqual(ping, { evento: 'ping', id: null, data: '0' });
  mock.timers.tick(15000);
  assert.equal((await ver(f, 3))[2].evento, 'ping');
  assert.equal(f.cerrado(), false);
});

test('HEAD y POST a /eventos dan 405 con Allow: GET y los 5 encabezados', async () => {
  await servidor();
  const esperados = encabezadosEsperados();
  for (const metodo of ['HEAD', 'POST', 'PUT', 'DELETE']) {
    const r = await pedir(t.puerto, '/eventos', metodo);
    assert.equal(r.estado, 405, metodo);
    assert.equal(r.encabezados.allow, 'GET', metodo);
    assert.equal(r.encabezados['cache-control'], 'no-store', metodo);
    for (const [nombre, valor] of Object.entries(esperados)) assert.equal(r.encabezados[nombre], valor, `${metodo} ${nombre}`);
  }
  assert.equal(t.servidor.canal.cuantos(), 0);
});

test('sin foto válida al conectar: 503 «No disponible» y nada queda abierto', async () => {
  const sin = { 'index.html': 'x' };
  avisos = [];
  t = await conServidor(sin, { vigilante: VIGILANTE_QUIETO, canal: { aviso: (c) => avisos.push(c) } });
  const f = await abrirFlujo(t.puerto, { cookie: t.cookie });
  assert.equal(f.estado, 503);
  assert.equal(f.cuerpo, 'No disponible');
  assert.equal(f.encabezados['cache-control'], 'no-store');
  assert.equal(t.servidor.canal.cuantos(), 0);
  await escribirFoto(t, FOTO_BASE);
  await t.servidor.canal.revisar();
  const ya = await abrir();
  assert.equal((await ver(ya, 1))[0].evento, 'foto');
});

test('una foto inválida desde el arranque (sin ninguna válida antes) también da 503', async () => {
  avisos = [];
  t = await conServidor({ 'foto.json': `{"x":"${SECRETO}"}` }, { vigilante: VIGILANTE_QUIETO, canal: { aviso: (c) => avisos.push(c) } });
  const f = await abrirFlujo(t.puerto, { cookie: t.cookie });
  assert.equal(f.estado, 503);
  assert.ok(avisos.length === 1 && avisos[0] !== undefined && !String(avisos[0]).includes(SECRETO));
});

test('con el vigilante de verdad: una entrega atómica llega sola como delta', async () => {
  avisos = [];
  t = await conServidor(ARCHIVOS, { canal: { aviso: (c) => avisos.push(c) } });
  const f = await abrir();
  await ver(f, 1);
  await escribirFoto(t, fotoCon(7));
  await hasta(() => f.eventos.length >= 2, 'delta por el vigilante', 3 * 1000);
  assert.equal(f.eventos[1].evento, 'delta');
});
