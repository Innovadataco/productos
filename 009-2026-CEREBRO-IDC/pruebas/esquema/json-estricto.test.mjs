// S2: el analizador JSON estricto (claves duplicadas, solo ASCII, sin escapes, 8 niveles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analizar, PROFUNDIDAD_MAX } from '../../sitio/esquema/json-estricto.mjs';
import { fotoTexto, aValor } from './apoyo.mjs';

/** Anidamiento muy por encima de 8 niveles y por debajo del tope de bytes. */
const HOSTIL = 2 ** 15;

const codigo = (texto) => {
  const r = analizar(texto);
  assert.equal(r.ok, false, `debía fallar: ${JSON.stringify(texto).slice(0, 60)}`);
  return r.codigo;
};

test('analizar: 12 textos válidos dan lo mismo que JSON.parse', () => {
  const validos = ['{}', '[]', '"x"', '""', '0', '-0', '1.5e3', '-12E-2', 'true', 'false', 'null',
    ' \t\r\n{ "a" : [ 1 , 2.50 , { "b" : null } ] , "c" : "d e" } \n', fotoTexto(),
    '{"":0}', '[[],{}]'];
  assert.ok(validos.length >= 12);
  for (const t of validos) {
    const r = analizar(t);
    assert.equal(r.ok, true, t.slice(0, 40));
    assert.deepEqual(aValor(r.nodo), JSON.parse(t), t.slice(0, 40));
  }
});

test('analizar: el número conserva su lexema exacto', () => {
  for (const lexema of ['3.0', '1e1', '-0', '10', '1E+2']) {
    assert.deepEqual(analizar(lexema), { ok: true, nodo: { tipo: 'numero', lexema } });
  }
});

test('analizar: clave duplicada en raíz, anidada y dentro de un arreglo -> DUPLICADA', () => {
  const duplicadas = ['{"a":1,"a":1}', '{"a":1,"a":2}', '{"a":1,"b":2,"a":3}',
    '{"x":{"a":1,"a":2}}', '[{"a":1,"a":2}]', '{"__proto__":1,"__proto__":2}', '{"a":1,"a":x}'];
  for (const t of duplicadas) assert.equal(codigo(t), 'DUPLICADA', t);
});

test('analizar: la misma clave en dos objetos o dos niveles no es duplicada', () => {
  for (const t of ['{"a":1,"b":{"a":2}}', '[{"a":1},{"a":2}]', '{"a":{"a":{"a":1}}}']) {
    assert.equal(analizar(t).ok, true, t);
  }
});

test('analizar: gana el primer error del texto (DUPLICADA antes que JSON y al revés)', () => {
  assert.equal(codigo('{"a":1,"a":1'), 'DUPLICADA');
  assert.equal(codigo('{"a":x,"a":1}'), 'JSON');
  assert.equal(codigo('{"a":1,"a":2,"b":３}'), 'DUPLICADA');
  assert.equal(codigo('[x,"１"]'), 'JSON');
});

test('analizar: carácter fuera de ASCII, crudo, en clave, valor o fuera de cadenas -> NO_ASCII', () => {
  for (const t of ['"１"', '{"１":1}', '{"a":"é"}', '["　"]', '[" "]', '["﻿"]', '[１]',
    '["\ud800"]', '{"a":1} ', '{"a":"CAÍDO"}']) {
    assert.equal(codigo(t), 'NO_ASCII', JSON.stringify(t));
  }
});

test('analizar: \\uXXXX que decodifica fuera de ASCII -> NO_ASCII, en clave y en valor', () => {
  for (const t of ['"\\uff11"', '{"\\uff11":1}', '{"a":"\\u00e9"}', '"\\u00E9"', '"\\ud83d\\ude00"',
    '"\\u0080"']) {
    assert.equal(codigo(t), 'NO_ASCII', t);
  }
});

test('analizar: cualquier escape que decodifica a ASCII -> JSON, en clave y en valor', () => {
  const escapes = ['\\u0041', '\\u0000', '\\u007f', '\\n', '\\"', '\\\\', '\\/', '\\t', '\\b', '\\x'];
  for (const e of escapes) {
    assert.equal(codigo(`"${e}"`), 'JSON', e);
    assert.equal(codigo(`{"${e}":1}`), 'JSON', e);
    assert.equal(codigo(`{"a":"x${e}y"}`), 'JSON', e);
  }
  for (const t of ['"\\u12"', '"\\uzzzz"', '"\\u12g4"', '"\\']) assert.equal(codigo(t), 'JSON', t);
});

test('analizar: sintaxis inválida -> JSON', () => {
  const malos = ['', '   ', 'NaN', 'Infinity', '-Infinity', '[1,]', '{"a":1,}', '[,1]', "{'a':1}", "['a']",
    '{a:1}', '/*x*/1', '// x\n1', '07', '-07', '+1', '.5', '1.', '1.e2', '0x1', '1e', '1e+', '-', '--1',
    '1 2', '{} {}', '{}x', '[1', '{"a":1', '{"a"', '{"a":', '{"a" 1}', '{"a":}', '[1 2]',
    '{"a":1 "b":2}', 'tru', 'truee', 'nul', 'fals', 'True', '"abc', '"a\tb"', '"a\nb"', '"a\u0001b"',
    '{"a":1}}', ']', '}', ':', ','];
  for (const t of malos) assert.equal(codigo(t), 'JSON', JSON.stringify(t));
});

test('analizar: la profundidad 8 pasa y la 9 -> JSON; un anidamiento muy hostil no desborda la pila', () => {
  assert.equal(PROFUNDIDAD_MAX, 8);
  assert.equal(analizar('['.repeat(8) + ']'.repeat(8)).ok, true);
  assert.equal(codigo('['.repeat(9) + ']'.repeat(9)), 'JSON');
  assert.equal(codigo('{"a":'.repeat(9) + '1' + '}'.repeat(9)), 'JSON');
  assert.equal(codigo('['.repeat(HOSTIL)), 'JSON');
  assert.equal(codigo('{"a":'.repeat(HOSTIL)), 'JSON');
});

test('analizar: __proto__ es una clave más y no toca el prototipo', () => {
  const r = analizar('{"__proto__":{"x":1}}');
  assert.equal(r.ok, true);
  assert.deepEqual(r.nodo.pares.map(([k]) => k), ['__proto__']);
  assert.equal(({}).x, undefined);
  assert.equal(Object.getPrototypeOf(aValor(r.nodo)), Object.prototype);
  assert.equal(Object.hasOwn(aValor(r.nodo), '__proto__'), true);
});

test('analizar: no lanza con entradas raras y devuelve resultados congelados', () => {
  for (const t of ['\u0000', '￾', '"', '\\', '{"a":[1,{"b":[}]}']) {
    const r = analizar(t);
    assert.equal(r.ok, false);
    assert.ok(Object.isFrozen(r));
  }
  assert.ok(Object.isFrozen(analizar('{"a":[1]}')));
});
