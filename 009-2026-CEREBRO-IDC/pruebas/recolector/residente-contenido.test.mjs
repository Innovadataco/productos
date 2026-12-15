import test from 'node:test';
import assert from 'node:assert/strict';
import { huellaDeFoto } from '../../recolector/contenido.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';

const RE_HEX64 = /^[0-9a-f]{64}$/;
const bytesDe = (objeto) => Buffer.from(`${JSON.stringify(objeto)}\n`, 'utf8');
const huella = (b) => huellaDeFoto(b);

test('contenido: la huella es un sha256 en hexadecimal', () => {
  const r = huella(bytesDe({ generada: 'a', x: 1 }));
  assert.equal(r.ok, true);
  assert.match(r.valor, RE_HEX64);
});

test('contenido: si solo cambia `generada`, la huella es la misma', () => {
  const a = huella(bytesDe({ esquema: 'cerebro-2', generada: '2027-01-15T10:00:00-05:00', nodos: { lider: 'TRABAJANDO' } }));
  const b = huella(bytesDe({ esquema: 'cerebro-2', generada: '2027-01-15T10:01:00-05:00', nodos: { lider: 'TRABAJANDO' } }));
  assert.equal(a.valor, b.valor);
});

test('contenido: si cambia el estado de un rol por el reloj, la huella cambia', () => {
  const a = huella(bytesDe({ generada: 'a', nodos: { lider: { estado: 'TRABAJANDO' } } }));
  const b = huella(bytesDe({ generada: 'a', nodos: { lider: { estado: 'EN PAUSA' } } }));
  assert.notEqual(a.valor, b.valor);
});

test('contenido: con fotos reales del armador, dos instantes distintos del mismo contenido dan la misma huella', () => {
  const unaFoto = (ahoraMs) => serializar(armarFoto({ ...entradaFicticia(), ahoraMs })).valor;
  const ahora = entradaFicticia().ahoraMs;
  const a = unaFoto(ahora);
  const b = unaFoto(ahora + 60 * 1000);
  assert.notDeepEqual(a, b, 'el campo generada cambia los bytes');
  assert.equal(huella(a).valor, huella(b).valor);
});

test('contenido: el resultado es el mismo con bytes que con texto', () => {
  const bytes = bytesDe({ generada: 'a', x: [1, 2] });
  assert.equal(huella(bytes).valor, huella(bytes.toString('utf8')).valor);
});

test('contenido: un cambio en cualquier otro campo, incluso uno anidado o de orden, cambia la huella', () => {
  const base = huella(bytesDe({ generada: 'a', a: { b: 1 } })).valor;
  assert.notEqual(base, huella(bytesDe({ generada: 'a', a: { b: 2 } })).valor);
  assert.notEqual(base, huella(bytesDe({ generada: 'a', a: { b: 1 }, c: null })).valor);
});

test('contenido: JSON invalido da un resultado definido de lista cerrada y no lanza ni muestra el texto', () => {
  for (const malo of [Buffer.from('{no es json SECRETO'), '', Buffer.alloc(0), '[1,2]', 'null', '"texto"', '42', undefined, null, 7, {}]) {
    let r;
    assert.doesNotThrow(() => { r = huella(malo); });
    assert.deepEqual(r, { ok: false, codigo: 'HUELLA' });
    assert.ok(Object.isFrozen(r));
    assert.doesNotMatch(JSON.stringify(r), /SECRETO/);
  }
});

test('contenido: no modifica los bytes que recibe y devuelve un resultado congelado', () => {
  const bytes = bytesDe({ generada: 'a', x: 1 });
  const copia = Buffer.from(bytes);
  const r = huella(bytes);
  assert.equal(r.ok, true);
  assert.deepEqual(bytes, copia);
  assert.ok(Object.isFrozen(r));
});
