// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarFoto, CODIGOS } from '../../sitio/esquema/validar.mjs';
import { TOPE_BYTES } from '../../sitio/app/foto.mjs';

/** Tope del contrato (ESPECIFICACION v0.19 §4): 1 MiB. F2 no lo exporta, así que se fija aquí. */
const MAX_BYTES = 1024 * 1024;

const TEXTO = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const bytes = (/** @type {string} */ t) => new TextEncoder().encode(t).length;

test('la foto ficticia pasa y devuelve la foto leída', () => {
  const r = validarFoto(TEXTO);
  assert.deepEqual(r, { ok: true, foto: JSON.parse(TEXTO) });
});

test('el contrato lista los 11 códigos y el tope de 1 MiB', () => {
  assert.equal(CODIGOS.length, 11);
  assert.equal(new Set(CODIGOS).size, 11);
  assert.equal(CODIGOS.includes('NO_ASCII'), false);
  assert.equal(MAX_BYTES, 1048576);
});

test('exactamente 1 MiB pasa y 1 MiB + 1 es TAMANO', () => {
  const justo = TEXTO + ' '.repeat(MAX_BYTES - bytes(TEXTO));
  assert.equal(bytes(justo), MAX_BYTES);
  assert.equal(validarFoto(justo).ok, true);
  assert.deepEqual(validarFoto(justo + ' '), { ok: false, codigo: 'TAMANO' });
});

test('privacidad: el texto de sesión no viaja: el cuerpo con acento, emoji, etiquetas, comillas y saltos no pasa y el null sí', () => {
  const raro = 'ñ é 😀 <script>x</script> "comillas" \\n';
  const f = JSON.parse(TEXTO);
  assert.equal(f.bandeja[0].cuerpo, null);
  assert.equal(validarFoto(JSON.stringify(f)).ok, true);
  f.bandeja[0].cuerpo = raro;
  assert.equal(validarFoto(JSON.stringify(f)).ok, false);
});

test('JSON roto o vacío es JSON', () => {
  for (const malo of ['', '{', '{"esquema":', 'no es json', '{"a":1,}']) {
    assert.deepEqual(validarFoto(malo), { ok: false, codigo: 'JSON' }, malo);
  }
});

test('otra versión de esquema (cerebro-1) es ESQUEMA; un JSON que no es objeto es TIPO y un objeto vacío es CAMPO (validador real de F2)', () => {
  assert.deepEqual(validarFoto(TEXTO.replace('cerebro-2', 'cerebro-1')), { ok: false, codigo: 'ESQUEMA' });
  for (const malo of ['null', '[]', '5', '"cerebro-2"']) {
    assert.deepEqual(validarFoto(malo), { ok: false, codigo: 'TIPO' }, malo);
  }
  assert.deepEqual(validarFoto('{}'), { ok: false, codigo: 'CAMPO' });
});

test('nunca lanza, con lo que sea, y siempre responde con un código de la lista', () => {
  const entradas = [undefined, null, 0, 5, {}, [], () => 1, Symbol('x'), 10n, new Date(0), '\u0000', 'x'.repeat(1100000)];
  for (const e of entradas) {
    /** @type {any} */
    let r;
    assert.doesNotThrow(() => { r = validarFoto(/** @type {any} */ (e)); });
    assert.equal(r.ok, false);
    assert.ok(CODIGOS.includes(r.codigo), String(r.codigo));
  }
});

test('el rechazo lleva solo ok y codigo: nunca el valor que lo causó', () => {
  const r = validarFoto(TEXTO.replace('cerebro-2', 'SECRETO-inventado'));
  assert.deepEqual(Object.keys(r).sort(), ['codigo', 'ok']);
  assert.equal(JSON.stringify(r).includes('SECRETO'), false);
});

test('el tope de la página (foto.mjs) es el tope con que el validador real corta: 1 MiB pasa y 1 MiB + 1 es TAMANO', () => {
  assert.equal(TOPE_BYTES, MAX_BYTES);
  const justo = TEXTO + ' '.repeat(TOPE_BYTES - bytes(TEXTO));
  assert.equal(validarFoto(justo).ok, true);
  assert.deepEqual(validarFoto(justo + ' '), { ok: false, codigo: 'TAMANO' });
});
