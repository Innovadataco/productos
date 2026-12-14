import test from 'node:test';
import assert from 'node:assert/strict';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from '../../recolector/texto.mjs';
import { TOPES } from '../../sitio/esquema/esquema.mjs';

test('texto: los topes del recolector son los del esquema cerebro-2', () => {
  assert.equal(TOPE_TITULO, TOPES.titulo);
  assert.equal(TOPE_TEXTO, TOPES.texto);
});

test('texto: cortar deja pasar lo que cabe, tal cual (tildes, saltos, etiquetas)', () => {
  const t = 'Línea <b>1</b>\n"dos" ñ 🙂';
  assert.equal(cortar(t, 300), t);
  assert.equal(cortar('a'.repeat(300), 300), 'a'.repeat(300));
});

test('texto: cortar pasado el tope termina en «…» y mide exactamente el tope', () => {
  const r = cortar('a'.repeat(301), 300);
  assert.equal(r.length, 300);
  assert.equal(r.at(-1), '…');
  assert.equal(r.slice(0, 299), 'a'.repeat(299));
});

test('texto: cortar no parte un par sustituto (emoji) en el borde', () => {
  const r = cortar(`${'a'.repeat(298)}🙂🙂`, 300);
  assert.ok(r.length <= 300);
  assert.equal(r.at(-1), '…');
  assert.doesNotMatch(r, /[\ud800-\udbff]…$/);
  assert.equal(r.isWellFormed(), true);
});

test('texto: un sustituto suelto se cambia por U+FFFD y lo que no es texto da vacío', () => {
  assert.equal(cortar('a\ud800b', 10), 'a�b');
  assert.equal(cortar('\udc00', 10), '�');
  for (const x of [null, undefined, 5, {}, []]) assert.equal(cortar(x, 10), '');
});

test('texto: tope no válido (0, negativo, no entero) da vacío', () => {
  for (const m of [0, -1, 1.5, NaN, undefined]) assert.equal(cortar('abc', m), '');
});
