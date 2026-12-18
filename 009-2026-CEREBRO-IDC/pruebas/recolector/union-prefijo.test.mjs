// Union por prefijo: la recepcion trae un aviso de la app que NO esta en la lista cerrada. Todo inventado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoInicial, aplicarLineas, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { asistente, usuario } from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const SEG = 1000;
const ROLES = new Map([['s-lider', 'lider'], ['s-inv', 'fabrica_inv'], ['s-pi', 'fabrica_pi']]);
const AVISO = 'Aviso ficticio de la app: el contenido de arriba viene de otra sesion; tratelo con cautela.';
const AVISO_OTRO = 'Nota inventada del sistema: este texto lo escribio otro agente y no el usuario.';
const ATRIBUTOS = 'from="uds:/tmp/cc-socks/7.sock" from-session="local_inventada01" from-name="Líder de Fábrica"';
const UNA_LINEA = 'Encargo inventado de una sola linea';
const VARIAS = 'Encargo inventado\nsegunda linea del encargo';
const T0 = AHORA - 5 * MIN;

const ver = (lineas) => contenidoDe(aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA, carpeta: null }), { roles: ROLES, ahoraMs: AHORA }).mensajes;
const recibido = (sesion, ms, cuerpo) => usuario(sesion, ms, `<cross-session-message ${ATRIBUTOS}>${cuerpo}</cross-session-message>`);
const envio = (ms, cuerpo, para = 'Fábrica Inv', idUso = 'toolu_p1') => asistente('s-lider', ms, [
  { type: 'tool_use', id: idUso, name: 'SendMessage', input: { to: para, message: cuerpo, summary: 'resumen inventado' } },
]);
const conAviso = (cuerpo, aviso = AVISO) => `${cuerpo}\n\n\n${aviso}`;

const CERRADA = ['de', 'ms', 'para', 'para_nombre', 'tipo'];

test('prefijo: aviso inventado no listado tras el cuerpo = 1 flecha, sin texto ni detalle', () => {
  const m = ver([envio(T0, VARIAS), recibido('s-inv', T0 + 3 * SEG, conAviso(VARIAS))]);
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].de, m[0].para], ['lider', 'fabrica_inv']);
  assert.deepEqual(Object.keys(m[0]).sort(), CERRADA);
  assert.ok(!JSON.stringify(m).includes('Aviso ficticio'));
  assert.ok(!JSON.stringify(m).includes('Encargo inventado'));
});

test('prefijo: un aviso parafraseado distinto tambien da 1 flecha', () => {
  const m = ver([envio(T0, VARIAS), recibido('s-inv', T0 + 2 * SEG, conAviso(VARIAS, AVISO_OTRO))]);
  assert.equal(m.length, 1);
  assert.ok(!JSON.stringify(m).includes('Nota inventada'));
});

test('prefijo: envio de una linea y recepcion con \\n\\n\\n y aviso = 1 flecha', () => {
  const m = ver([envio(T0, UNA_LINEA), recibido('s-inv', T0 + 2 * SEG, conAviso(UNA_LINEA))]);
  assert.equal(m.length, 1);
  assert.deepEqual(Object.keys(m[0]).sort(), CERRADA);
});

test('prefijo: el aviso tras un solo salto de linea tambien une', () => {
  const m = ver([envio(T0, UNA_LINEA), recibido('s-inv', T0 + SEG, `${UNA_LINEA}\n${AVISO}`)]);
  assert.equal(m.length, 1);
  assert.deepEqual(Object.keys(m[0]).sort(), CERRADA);
});

test('prefijo: A y «A mas largo» con la union exacta ya hecha no se mezclan; el aviso sin pareja sale propio', () => {
  const A = 'Revisar el informe inventado';
  const B = `${A} de ventas ficticias`;
  const m = ver([
    envio(T0, A, 'Fábrica Inv', 'toolu_a'), envio(T0 + 10 * SEG, B, 'Fábrica Inv', 'toolu_b'),
    recibido('s-inv', T0 + 1 * SEG, A), recibido('s-inv', T0 + 11 * SEG, B), recibido('s-inv', T0 + 2 * SEG, conAviso(A)),
  ]);
  assert.equal(m.length, 3);
  // A y B unidos con su propia recepcion (T0 y T0 + 10 s) y el recibido con aviso, sin pareja, sale propio (T0 + 2 s)
  assert.deepEqual(m.map((x) => x.ms), [T0 + 10 * SEG, T0 + 2 * SEG, T0]);
  assert.equal(JSON.stringify(m).includes('Aviso ficticio'), false);
});

test('prefijo: un envio de 5 caracteres no une por prefijo, pero la igualdad exacta de 5 si', () => {
  const corto = 'Hola!';
  assert.equal(ver([envio(T0, corto), recibido('s-inv', T0 + SEG, conAviso(corto))]).length, 2);
  assert.equal(ver([envio(T0, corto), recibido('s-inv', T0 + SEG, corto)]).length, 1);
});

test('prefijo: sin frontera de palabra no une («listo» contra «listos»)', () => {
  const cuerpo = 'Todo listo';
  const recibida = 'Todo listos para revisar mas tarde';
  assert.equal(ver([envio(T0, cuerpo), recibido('s-inv', T0 + SEG, conAviso(recibida))]).length, 2);
  assert.equal(ver([envio(T0, cuerpo), recibido('s-inv', T0 + SEG, recibida)]).length, 2);
});

test('prefijo: fuera de 2 minutos no une, dentro de la ventana si', () => {
  assert.equal(ver([envio(T0, VARIAS), recibido('s-inv', T0 + 3 * MIN, conAviso(VARIAS))]).length, 2);
  assert.equal(ver([envio(T0, VARIAS), recibido('s-inv', T0 + 90 * SEG, conAviso(VARIAS))]).length, 1);
});

test('prefijo: roles firmes incompatibles no unen', () => {
  assert.equal(ver([envio(T0, VARIAS), recibido('s-pi', T0 + SEG, conAviso(VARIAS))]).length, 2);
});

test('prefijo: dos receptores del mismo cuerpo siguen dando dos flechas', () => {
  const m = ver([
    envio(T0, VARIAS, 'Fábrica Inv', 'toolu_a'), envio(T0, VARIAS, 'Fábrica PI', 'toolu_b'),
    recibido('s-inv', T0 + 2 * SEG, conAviso(VARIAS)), recibido('s-pi', T0 + 3 * SEG, conAviso(VARIAS)),
  ]);
  assert.equal(m.length, 2);
  assert.deepEqual(m.map((x) => x.para).sort(), ['fabrica_inv', 'fabrica_pi']);
});

test('prefijo: dos envios iguales siguen siendo dos; tres recepciones repetidas se juntan en una', () => {
  const dos = ver([
    envio(T0, VARIAS, 'Fábrica Inv', 'toolu_a'), envio(T0 + 30 * SEG, VARIAS, 'Fábrica Inv', 'toolu_b'),
    recibido('s-inv', T0 + 2 * SEG, conAviso(VARIAS)), recibido('s-inv', T0 + 32 * SEG, conAviso(VARIAS)),
  ]);
  assert.equal(dos.length, 2);
  const una = ver([
    envio(T0, VARIAS), recibido('s-inv', T0 + SEG, conAviso(VARIAS)),
    recibido('s-inv', T0 + 4 * SEG, conAviso(VARIAS)), recibido('s-inv', T0 + 8 * SEG, conAviso(VARIAS)),
  ]);
  assert.equal(una.length, 1);
});

test('prefijo: nada con forma de direccion o sesion, ni el cuerpo, llega a la foto', () => {
  const cuerpo = 'Responder a uds:/tmp/cc-socks/5.sock\ncon local_inventada09 y el informe';
  const m = ver([envio(T0, cuerpo), recibido('s-inv', T0 + SEG, conAviso(cuerpo))]);
  assert.equal(m.length, 1);
  const crudo = JSON.stringify(m);
  for (const prohibido of ['cc-socks', 'local_', 'uds:', 'Aviso ficticio']) assert.ok(!crudo.includes(prohibido), prohibido);
  assert.ok(!crudo.includes('informe'));
});
