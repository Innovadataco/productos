// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarFoto, CODIGOS } from '../../sitio/esquema/validar.mjs';
import { TOPE_BYTES } from '../../sitio/app/foto.mjs';

/** Tope del contrato (ESPECIFICACION §6): F2 no lo exporta, así que se fija aquí. */
const MAX_BYTES = 65536;

const TEXTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const bytes = (/** @type {string} */ t) => new TextEncoder().encode(t).length;

test('la foto ficticia pasa y devuelve la foto leída', () => {
  const r = validarFoto(TEXTO);
  assert.deepEqual(r, { ok: true, foto: JSON.parse(TEXTO) });
});

test('el contrato lista los 12 códigos y el tope de 65 536 bytes', () => {
  assert.equal(CODIGOS.length, 12);
  assert.equal(new Set(CODIGOS).size, 12);
  assert.equal(MAX_BYTES, 65536);
});

test('exactamente 65 536 bytes pasa y 65 537 es TAMANO', () => {
  const justo = TEXTO + ' '.repeat(65536 - bytes(TEXTO));
  assert.equal(bytes(justo), 65536);
  assert.equal(validarFoto(justo).ok, true);
  assert.deepEqual(validarFoto(justo + ' '), { ok: false, codigo: 'TAMANO' });
});

test('un carácter fuera de ASCII es NO_ASCII (acento, emoji, dígitos de ancho completo)', () => {
  for (const raro of ['é', '😀', '１']) {
    assert.deepEqual(validarFoto(TEXTO.replace('NOMINAL', `NOMINAL${raro}`)), { ok: false, codigo: 'NO_ASCII' }, raro);
  }
});

test('JSON roto o vacío es JSON', () => {
  for (const malo of ['', '{', '{"esquema":', 'no es json', '{"a":1,}']) {
    assert.deepEqual(validarFoto(malo), { ok: false, codigo: 'JSON' }, malo);
  }
});

test('esquema cerebro-2 es ESQUEMA; un JSON que no es objeto es TIPO y un objeto vacío es CAMPO (validador real de F2)', () => {
  assert.deepEqual(validarFoto(TEXTO.replace('cerebro-1', 'cerebro-2')), { ok: false, codigo: 'ESQUEMA' });
  for (const malo of ['null', '[]', '5', '"cerebro-1"']) {
    assert.deepEqual(validarFoto(malo), { ok: false, codigo: 'TIPO' }, malo);
  }
  assert.deepEqual(validarFoto('{}'), { ok: false, codigo: 'CAMPO' });
});

test('nunca lanza, con lo que sea, y siempre responde con un código de la lista', () => {
  const entradas = [undefined, null, 0, 5, {}, [], () => 1, Symbol('x'), 10n, new Date(0), '\u0000', 'x'.repeat(70000)];
  for (const e of entradas) {
    /** @type {any} */
    let r;
    assert.doesNotThrow(() => { r = validarFoto(/** @type {any} */ (e)); });
    assert.equal(r.ok, false);
    assert.ok(CODIGOS.includes(r.codigo), String(r.codigo));
  }
});

test('el rechazo lleva solo ok y codigo: nunca el valor que lo causó', () => {
  const r = validarFoto(TEXTO.replace('cerebro-1', 'SECRETO-inventado'));
  assert.deepEqual(Object.keys(r).sort(), ['codigo', 'ok']);
  assert.equal(JSON.stringify(r).includes('SECRETO'), false);
});

test('el tope de la página (foto.mjs) es el tope con que el validador real corta: 65 536 pasa y 65 537 es TAMANO', () => {
  assert.equal(TOPE_BYTES, MAX_BYTES);
  const justo = TEXTO + ' '.repeat(TOPE_BYTES - bytes(TEXTO));
  assert.equal(validarFoto(justo).ok, true);
  assert.deepEqual(validarFoto(justo + ' '), { ok: false, codigo: 'TAMANO' });
});
