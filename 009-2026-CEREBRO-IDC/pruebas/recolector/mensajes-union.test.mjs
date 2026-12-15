// Union envio/recepcion: ventana segun roles (M1), clave() una sola vez por mensaje (M3) y desescapado seguro (B4).
// Todo inventado: ids, roles y textos no existen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unirEnviadoYRecibido, VENTANA_UNION_MS, VENTANA_UNION_SIN_ROL_MS } from '../../recolector/mensajes-sesion.mjs';

const MIN = 60 * 1000;
const BASE = Date.parse('2026-12-17T15:00:00Z');
const MENSAJES_GRANDES = 500;
const LARGO_CUERPO = 4000;
const sinRol = () => ({ rol: null });
const saliente = (sesion, ms, texto, extra = {}) => ({ sesion, entrante: false, ms, texto, ...extra });
const entrante = (sesion, ms, texto, extra = {}) => ({ sesion, entrante: true, ms, texto, deSesion: null, deNombre: null, ...extra });

test('M1: constantes de ventana: 15 min con rol y 60 s sin rol', () => {
  assert.equal(VENTANA_UNION_MS, 15 * MIN);
  assert.equal(VENTANA_UNION_SIN_ROL_MS, 60 * 1000);
});

test('M1: dos «ok» sin roles resueltos a 10 min de dos recepciones no se cruzan ni se unen', () => {
  const mensajes = [
    saliente('s-a', BASE, 'ok', { para: 'Nadie Uno' }), saliente('s-b', BASE + MIN, 'ok', { para: 'Nadie Dos' }),
    entrante('s-c', BASE + 10 * MIN, 'ok'), entrante('s-d', BASE + 11 * MIN, 'ok'),
  ];
  const eventos = unirEnviadoYRecibido(mensajes, sinRol);
  assert.equal(eventos.length, 4, 'cuatro flechas propias, ninguna unida');
  const salen = eventos.filter((e) => e.para_nombre !== null);
  assert.deepEqual(salen.map((e) => e.para_nombre).sort(), ['Nadie Dos', 'Nadie Uno']);
});

test('M1: sin roles, a 30 s si se unen (ventana antigua de 60 s)', () => {
  const eventos = unirEnviadoYRecibido([saliente('s-a', BASE, 'ok'), entrante('s-c', BASE + 30 * 1000, 'ok')], sinRol);
  assert.equal(eventos.length, 1);
});

test('M1: con rol de destino conocido y coincidente se unen a 4 min', () => {
  const resolver = (id) => ({ rol: id === 's-c' ? 'desarrollo_cerebro' : null });
  const eventos = unirEnviadoYRecibido([
    saliente('s-a', BASE, 'ok', { para: 'Desarrollo Cerebro' }), entrante('s-c', BASE + 4 * MIN, 'ok'),
  ], resolver);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].para, 'desarrollo_cerebro');
});

test('M1: con rol de origen conocido y coincidente se unen a 4 min; a 16 min no', () => {
  const resolver = (id) => ({ rol: id === 's-a' ? 'lider' : null });
  const par = (min) => unirEnviadoYRecibido([
    saliente('s-a', BASE, 'ok'), entrante('s-c', BASE + min * MIN, 'ok', { de: 'lider' }),
  ], resolver);
  assert.equal(par(4).length, 1);
  assert.equal(par(16).length, 2);
});

test('M3: normaliza una sola vez por mensaje y el resultado no cambia', () => {
  const cuerpo = (n) => `${'x'.repeat(LARGO_CUERPO - 8)}${String(n).padStart(8, '0')}`;
  const mensajes = Array.from({ length: MENSAJES_GRANDES }, (_, n) => [
    saliente(`s-${n}`, BASE + n * MIN, cuerpo(n), { para: 'Desarrollo Cerebro' }),
    entrante(`r-${n}`, BASE + n * MIN + 5 * 1000, cuerpo(n)),
  ]).flat();
  const resolver = (id) => ({ rol: id.startsWith('r-') ? 'desarrollo_cerebro' : null });
  let llamadas = 0;
  const contando = (t) => { llamadas += 1; return t.toLowerCase(); };
  const contado = unirEnviadoYRecibido(mensajes, resolver, contando);
  assert.ok(llamadas > 0 && llamadas <= mensajes.length, `llamadas ${llamadas} > ${mensajes.length}`);
  assert.deepEqual(contado, unirEnviadoYRecibido(mensajes, resolver));
  assert.equal(contado.length, MENSAJES_GRANDES);
});

const cuerpoDe = (texto) => unirEnviadoYRecibido([entrante('s-c', BASE, texto)], sinRol)[0].texto;

test('B4: sustitutos solitarios, controles y bidi quedan sin convertir', () => {
  for (const ent of ['&#xD800;', '&#55296;', '&#xDFFF;', '&#1;', '&#x1F;', '&#127;', '&#x85;', '&#x202E;', '&#x202A;', '&#x2066;', '&#x2069;']) {
    assert.equal(cuerpoDe(`a${ent}b`), `a${ent}b`, ent);
  }
});

test('B4: tab, salto de linea y caracteres normales si se convierten', () => {
  assert.equal(cuerpoDe('a&#9;b &#65; &#x1F600; &lt;'), 'a\tb A \u{1F600} <');
});
