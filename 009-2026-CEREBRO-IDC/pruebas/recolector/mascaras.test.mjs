// cerebro-mascaras: «[dirección]», «[sesión]» y «[conector]» en texto y detalle de TODOS los eventos de la foto,
// y para_nombre canónico. Todo inventado. `enmascararTexto` se llama por el espacio de nombres para que, antes de
// existir, falle cada prueba por separado y no el import entero.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as direcciones from '../../recolector/direcciones.mjs';
import { eventosSesion, mezclarEventos, eventosCommit } from '../../recolector/derivar.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { unirEnviadoYRecibido } from '../../recolector/mensajes-sesion.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';

const mascara = (t) => direcciones.enmascararTexto(t);
const AHORA = Date.parse('2027-01-15T15:00:00Z');
const MIN = 60 * 1000;
const UUID = '12345678-1234-4123-8123-123456789abc';
const SHA12 = 'abcdef012345';
const SHA40 = 'abcdef0123456789abcdef0123456789abcdef01';
const RE_PROHIBIDO = /uds:|cc-socks|local_[0-9a-z_-]{6}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

test('mascara: un socket con o sin uds:, en cualquier caja, sale «[dirección]»', () => {
  assert.equal(mascara('a uds:/tmp/cc-socks/12345.sock b'), 'a [dirección] b');
  assert.equal(mascara('a /tmp/cc-socks/abc_1.sock b'), 'a [dirección] b');
  assert.equal(mascara('UDS:/TMP/CC-SOCKS/X54321.SOCK'), '[dirección]');
  assert.equal(mascara('{"to":"uds:/tmp/cc-socks/12345.sock"}'), '{"to":"[dirección]"}');
  assert.equal(mascara('xuds:/tmp/cc-socks/1.sock'), 'x[dirección]');
  assert.equal(mascara('"uds:/tmp/cc-socks/1.sock" y \'/tmp/cc-socks/2.sock\''), '"[dirección]" y \'[dirección]\'');
});

test('mascara: un socket que la lectura dejo cortado por el tope («uds:/tmp/cc-socks/…») tambien sale «[dirección]»', () => {
  assert.equal(mascara('fin uds:/tmp/cc-socks/…'), 'fin [dirección]');
  assert.equal(mascara('fin /tmp/cc-socks/123'), 'fin [dirección]');
  assert.equal(mascara('ok /tmp/cc-socks/1.sock y uds:/tmp/cc-socks/2.sock.'), 'ok [dirección] y [dirección].');
});

test('mascara: un id local_ de 6 o mas caracteres sale «[sesión]»; uno corto o suelto no se toca', () => {
  assert.equal(mascara('de local_abcdef a'), 'de [sesión] a');
  assert.equal(mascara('(local_abcdef)'), '([sesión])');
  assert.equal(mascara('LOCAL_inventado01 y Local_a-b_c9'), '[sesión] y [sesión]');
  assert.equal(mascara('el prefijo local_ solo'), 'el prefijo local_ solo');
  assert.equal(mascara('local_abcde corto'), 'local_abcde corto');
});

test('mascara: un UUID con guiones sale «[conector]»; el dominio, los sha y los hexadecimales sin guiones no se tocan', () => {
  assert.equal(mascara(`conector ${UUID} y ${UUID.toUpperCase()}`), 'conector [conector] y [conector]');
  const intacto = `org-inventada.example ${SHA12} ${SHA40} 123456781234412381231234567890ab`;
  assert.equal(mascara(intacto), intacto);
});

test('mascara: varios en un mismo texto, idempotente, y lo que no es texto pasa igual', () => {
  const t = `uds:/tmp/cc-socks/12345.sock local_abcdef ${UUID} /tmp/cc-socks/54321.sock`;
  assert.equal(mascara(t), '[dirección] [sesión] [conector] [dirección]');
  assert.equal(mascara(mascara(t)), mascara(t));
  assert.equal(mascara(''), '');
  assert.equal(mascara(null), null);
  assert.equal(mascara(undefined), undefined);
});

test('derivar: SESION_MSG no lleva texto; SESION, INTEGRACION y COMMIT enmascaran texto y detalle', () => {
  const crudo = `a uds:/tmp/cc-socks/12345.sock b local_abcdef c ${UUID}`;
  const limpio = 'a [dirección] b [sesión] c [conector]';
  const [msg, ses, integ] = [
    eventosSesion({ mensajes: [{ ms: AHORA, de: 'lider', para: 'lider', para_nombre: 'x', texto: crudo, detalle: `${crudo}\nlinea ${crudo}` }] })[0],
    eventosSesion({ acciones: { lider: { ms: AHORA, texto: crudo } } })[0],
    eventosSesion({ llamadas: [{ ms: AHORA, de: 'lider', para: 'github', herramienta: 'gh', objetivo: crudo, detalle: crudo }] })[0],
  ];
  assert.deepEqual([msg.texto, msg.detalle], [null, null]);
  assert.equal(RE_PROHIBIDO.test(JSON.stringify(msg)), false);
  assert.equal(ses.texto, limpio);
  assert.equal(integ.objetivo === null || !RE_PROHIBIDO.test(integ.objetivo), true);
  assert.equal(integ.detalle, limpio);
  const commits = eventosCommit({
    commits: [{ repo: 'codigo', carpeta: '009-2026-CEREBRO-IDC', ms: AHORA - MIN, nuevo: true, asunto: crudo }, { repo: 'codigo', carpeta: '009-2026-CEREBRO-IDC', ms: AHORA - 2 * MIN, nuevo: true, asunto: crudo }],
    corteMs: null, ahoraMs: AHORA,
  });
  assert.equal(commits[0].texto, limpio);
  assert.equal(commits[0].detalle, `${limpio}\n${limpio}`);
});

test('derivar: la mascara va ANTES del tope: un id o un socket que cruza el tope no deja fragmento', () => {
  const conId = `${'x'.repeat(285)} local_abcdef123456 fin`;
  const conSocket = `${'y'.repeat(280)} uds:/tmp/cc-socks/12345.sock fin`;
  const largo = `${'z'.repeat(3990)} ${UUID} local_abcdef123456`;
  const eventos = eventosSesion({
    acciones: { lider: { ms: AHORA, texto: conId }, fabrica_cerebro: { ms: AHORA - MIN, texto: conSocket } },
    llamadas: [{ ms: AHORA - 2 * MIN, de: 'lider', para: 'github', herramienta: 'gh', objetivo: null, detalle: largo }],
  });
  for (const e of eventos) assert.doesNotMatch(JSON.stringify(e), RE_PROHIBIDO);
  assert.match(eventos[0].texto, /\[sesión\]/);
  assert.match(eventos[1].texto, /\[dirección\]/);
});

test('derivar: para_nombre sale canonico cuando para es un rol; sin rol queda el nombre o «Sin identificar»', () => {
  const [a, b, c, d] = eventosSesion({
    mensajes: [
      { ms: AHORA, de: 'lider', para: 'lider', para_nombre: 'Líder Fabrica [a1b2c3]', texto: 'a' },
      { ms: AHORA - MIN, de: 'lider', para: 'fabrica_cerebro', para_nombre: null, texto: 'b' },
      { ms: AHORA - 2 * MIN, de: 'lider', para: null, para_nombre: 'agente-sin-rol', texto: 'c' },
      { ms: AHORA - 3 * MIN, de: 'lider', para: null, para_nombre: '', texto: 'd' },
    ],
  });
  assert.equal(a.para_nombre, 'Líder de Fábrica');
  assert.equal(b.para_nombre, 'Fábrica Cerebro');
  assert.equal(c.para_nombre, 'agente-sin-rol');
  assert.equal(d.para_nombre, 'Sin identificar');
});

test('mensajes-sesion: el para_nombre de un enviado a un rol es el canonico y el evento no lleva el cuerpo', () => {
  const resolver = () => ({ rol: 'lider' });
  const [e] = unirEnviadoYRecibido([
    { ms: AHORA, entrante: false, sesion: 's', para: 'Líder Fabrica [a1b2c3]', texto: `${'q'.repeat(290)} local_abcdef123456 fin`, resumen: null },
  ], resolver);
  assert.equal(e.para, 'lider');
  assert.equal(e.para_nombre, 'Líder de Fábrica');
  assert.equal(Object.hasOwn(e, 'texto') || Object.hasOwn(e, 'detalle'), false);
  assert.equal(JSON.stringify(e).includes('qqqq'), false);
});

test('foto: texto y detalle de cualquier evento (tambien los ya armados) NO salen: ni crudos ni enmascarados', () => {
  const crudo = `ver uds:/tmp/cc-socks/12345.sock local_abcdef ${UUID} ${SHA12} ${SHA40} org-inventada.example`;
  const eventos = mezclarEventos({
    bandeja: [{ tipo: 'BANDEJA_ITEM', ms: AHORA, de: 'lider', para: 'ceo_idc', texto: crudo, detalle: crudo }],
    sesiones: [{ tipo: 'SESION', ms: AHORA - MIN, de: 'lider', texto: `${'w'.repeat(290)} local_abcdef123456`, detalle: `${'v'.repeat(3990)} ${UUID}` }],
    ahoraMs: AHORA,
  });
  const foto = armarFoto({ ...entradaFicticia(), ahoraMs: AHORA, eventos });
  const [uno, dos] = foto.eventos;
  assert.deepEqual([uno.texto, uno.detalle, dos.texto, dos.detalle], [null, null, null, null]);
  const salida = serializar(foto).valor.toString('utf8');
  assert.doesNotMatch(salida, RE_PROHIBIDO);
  for (const trozo of [SHA12, SHA40, 'org-inventada', 'wwww', 'vvvv', 'dirección', 'sesión']) assert.equal(salida.includes(trozo), false, trozo);
  // la mascara sigue viva donde el texto se guarda (derivadores y monitor): se prueba en las pruebas de enmascarar de este archivo
});

// ---------- fragmentos que deja el tope de la lectura: solo al FINAL del texto ----------

test('mascara-final: local_ con 1 a 5 caracteres validos al final sale «[sesión]», con y sin la marca de corte', () => {
  assert.equal(mascara('fin local_a'), 'fin [sesión]');
  assert.equal(mascara('fin local_abcde'), 'fin [sesión]');
  assert.equal(mascara('fin LOCAL_a-_9'), 'fin [sesión]');
  assert.equal(mascara('fin local_ab…'), 'fin [sesión]…');
  assert.equal(mascara('fin local_abcde…'), 'fin [sesión]…');
});

test('mascara-final: un prefijo de UUID (8 hex y guion, y luego hex o guiones) al final sale «[conector]», con y sin la marca de corte', () => {
  assert.equal(mascara('fin 12345678-'), 'fin [conector]');
  assert.equal(mascara('fin 12345678-1234-41'), 'fin [conector]');
  assert.equal(mascara('fin 12345678-1234-4123-8123-1234'), 'fin [conector]');
  assert.equal(mascara('fin 12345678-…'), 'fin [conector]…');
  assert.equal(mascara('fin 12345678-1234-41…'), 'fin [conector]…');
  assert.equal(mascara('fin ABCDEF01-12'), 'fin [conector]');
});

test('mascara-final: en medio del texto, o sin ser fragmento, no cambia nada', () => {
  for (const intacto of [
    'local_ab y mas', 'local_abcde. otra', 'fin local_', 'fin local_…', '12345678-1234 y mas', '12345678- y mas',
    'fin 12345678', 'fin 1234567-', `fin ${SHA12}`, `fin ${SHA40}`, 'fin org-inventada.example', 'fin abcdef0123456789-',
  ]) assert.equal(mascara(intacto), intacto, intacto);
});
