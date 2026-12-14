// Pruebas de temporales.mjs: una carpeta temporal propia que quede sin borrar da rojo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crearTemporales, propiasEnTmp } from './temporales.mjs';

test('cerrar() borra lo creado y no deja ninguna carpeta propia en os.tmpdir()', () => {
  const t = crearTemporales();
  const a = t.crear('uno');
  const b = t.crear('dos');
  assert.ok(existsSync(a) && existsSync(b));
  assert.equal(propiasEnTmp().length, 2);
  t.cerrar();
  assert.ok(!existsSync(a) && !existsSync(b));
  assert.equal(propiasEnTmp().length, 0);
});

test('cerrar() lanza (y limpia) si una carpeta propia quedó fuera del registro', () => {
  const t = crearTemporales();
  t.crear('registrada');
  mkdirSync(join(tmpdir(), `cerebro-filtrada-${process.pid}-ZZZZZZ`));
  assert.throws(() => t.cerrar(), /quedaron 1 temporal/);
  assert.equal(propiasEnTmp().length, 0);
});
