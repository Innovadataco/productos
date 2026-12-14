// S3: lo que validarFoto decide antes de mirar la estructura: tipo de entrada, tamaño y ASCII.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto, CODIGOS } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, rellenarA } from './apoyo.mjs';

/** Anidamiento muy por encima de 8 niveles y por debajo del tope de bytes. */
const HOSTIL = 2 ** 15;

const rechaza = (texto, codigo) => assert.deepEqual(validarFoto(texto), { ok: false, codigo });

test('entrada: exporta los 12 códigos del contrato, congelados y sin SIN_IMPLEMENTAR', () => {
  assert.deepEqual([...CODIGOS], ['TAMANO', 'NO_ASCII', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO',
    'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION', 'COHERENCIA']);
  assert.ok(Object.isFrozen(CODIGOS));
});

test('entrada: lo que no es texto -> JSON y nunca lanza', () => {
  const trampa = { toString() { throw new Error('no debe llamarse'); }, length: 1 };
  for (const x of [undefined, null, 5, true, {}, [], trampa, new String('{}'), Symbol('s'),
    () => 1, new Uint8Array([123, 125]), 10n]) {
    rechaza(x, 'JSON');
  }
});

test('entrada: 65 536 bytes exactos pasan y 65 537 -> TAMANO', () => {
  assert.equal(validarFoto(rellenarA(fotoTexto(), 65536)).ok, true);
  rechaza(rellenarA(fotoTexto(), 65537), 'TAMANO');
});

test('entrada: el tamaño se mide en bytes, no en caracteres', () => {
  rechaza(`"${'é'.repeat(33000)}"`, 'TAMANO');
  rechaza(`"${'😀'.repeat(20000)}"`, 'TAMANO');
  rechaza(`"${'é'.repeat(32768)}"`, 'TAMANO');
  rechaza(`"${'é'.repeat(32767)}"`, 'NO_ASCII');
});

test('entrada: TAMANO se revisa antes que JSON y que NO_ASCII', () => {
  rechaza('x'.repeat(70000), 'TAMANO');
  rechaza(`１${' '.repeat(65536)}`, 'TAMANO');
});

test('entrada: carácter fuera de ASCII en cualquier lugar -> NO_ASCII', () => {
  const base = fotoTexto();
  rechaza(base.replace('"10:15"', '"１０:１５"'), 'NO_ASCII');
  rechaza(base.replace('"10:15"', '"10 15"'), 'NO_ASCII');
  rechaza(`﻿${base}`, 'NO_ASCII');
  rechaza(base.replace('"SANO"', '"SANO" '), 'NO_ASCII');
  rechaza(base.replace('"SANO"', '"CAÍDO"'), 'NO_ASCII');
  rechaza(base.replace('"SANO"', '"\ud800"'), 'NO_ASCII');
  rechaza(base.replace('"esquema"', '"esquemá"'), 'NO_ASCII');
});

test('entrada: NO_ASCII crudo gana a un error de sintaxis posterior', () => {
  rechaza('{"a":１,', 'NO_ASCII');
  rechaza('{{ １', 'NO_ASCII');
});

test('entrada: texto vacío o mal formado -> JSON', () => {
  for (const t of ['', '   ', 'no es json', '{"a":', '{"a":1,}', 'NaN']) rechaza(t, 'JSON');
});

test('entrada: escapes fuera de ASCII -> NO_ASCII; escapes ASCII -> JSON', () => {
  rechaza(fotoTexto().replace('"10:15"', '"\\uff11\\uff10:15"'), 'NO_ASCII');
  rechaza(fotoTexto().replace('"10:15"', '"\\u0031\\u0030:15"'), 'JSON');
  rechaza(fotoTexto().replace('"10:15"', '"10\\n15"'), 'JSON');
});

test('entrada: clave duplicada en la foto -> DUPLICADA', () => {
  const dup = fotoTexto().replace('"lider": {"estado": "TRABAJANDO"}',
    '"lider": {"estado": "TRABAJANDO", "estado": "ACTIVO"}');
  assert.notEqual(dup, fotoTexto());
  rechaza(dup, 'DUPLICADA');
});

test('entrada: nivel de anidamiento 9 -> JSON', () => {
  rechaza('['.repeat(9) + ']'.repeat(9), 'JSON');
  rechaza('['.repeat(HOSTIL), 'JSON');
});

test('entrada: el rechazo es un objeto congelado de una sola clave de código', () => {
  const r = validarFoto(5);
  assert.ok(Object.isFrozen(r));
  assert.deepEqual(Object.keys(r), ['ok', 'codigo']);
});
