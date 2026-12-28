// S3: lo que validarFoto decide antes de mirar la estructura: tipo de entrada, tamaño (1 MiB) y UTF-8.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto, CODIGOS } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, rellenarA } from './apoyo.mjs';

/** Anidamiento muy por encima de 8 niveles y por debajo del tope de bytes. */
const HOSTIL = 2 ** 15;

const rechaza = (texto, codigo) => assert.deepEqual(validarFoto(texto), { ok: false, codigo });

test('entrada: exporta los 11 códigos del contrato, congelados y sin SIN_IMPLEMENTAR', () => {
  assert.deepEqual([...CODIGOS], ['TAMANO', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO',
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

test('entrada: 1 MiB exacto pasa y 1 MiB + 1 byte -> TAMANO', () => {
  const mib = 1024 * 1024;
  const base = fotoTexto();
  const exacto = base + ' '.repeat(mib - Buffer.byteLength(base));
  assert.equal(validarFoto(exacto).ok, true);
  rechaza(`${exacto} `, 'TAMANO');
});

test('entrada: el tamaño se mide en bytes, no en caracteres', () => {
  const mib = 1024 * 1024;
  rechaza(`"${'é'.repeat(mib / 2)}"`, 'TAMANO');
  rechaza(`"${'😀'.repeat(mib / 4)}"`, 'TAMANO');
  rechaza(`"${'é'.repeat(mib / 2 - 2)}"`, 'TIPO');
});

test('entrada: TAMANO se revisa antes que JSON', () => {
  rechaza('x'.repeat(1024 * 1024 + 1), 'TAMANO');
});

test('entrada: el texto fuera de ASCII (tildes, emoji, ancho completo) es texto válido, no un rechazo', () => {
  const base = fotoTexto();
  assert.equal(validarFoto(base.replace('"10:15"', '"10:15" ')).ok, true);
  assert.equal(validarFoto(base.replace('Revisar el plan', 'Revisar ñandú １０ 😀')).ok, true);
  assert.equal(validarFoto(`\ufeff${base}`).ok, false);
});

test('entrada: texto vacío o mal formado -> JSON', () => {
  for (const t of ['', '   ', 'no es json', '{"a":', '{"a":1,}', 'NaN']) rechaza(t, 'JSON');
});

test('entrada: los escapes de JSON (incluido \\u) se decodifican y pasan (se prueba en la fecha, el texto que queda)', () => {
  const r = validarFoto(fotoTexto().replace('17-12 09:58', '17-12 09\\u003a58'));
  assert.equal(r.ok, true);
  assert.equal(r.foto.bandeja[0].fecha, '17-12 09:58');
  // un escape que decodifica a texto fuera del formato llega decodificado hasta el formato: FORMATO, no JSON
  assert.equal(validarFoto(fotoTexto().replace('17-12 09:58', 'Revisar \\u00e9 \\n \\" \\\\ el plan')).codigo, 'FORMATO');
});

test('entrada: clave duplicada en la foto -> DUPLICADA', () => {
  const dup = fotoTexto().replace('"commits_hoy": 12', '"commits_hoy": 12,\n "commits_hoy": 13');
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
