// @ts-check
/** Ultimo tablero recordado: lista cerrada, validacion al leer y al guardar, y ningun fallo del navegador se propaga. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLAVE_ULTIMO, ULTIMOS, validarUltimo, leerUltimo, guardarUltimo } from '../../sitio/app/ultimo-tablero.mjs';
import { cargarMutado } from './mutar.mjs';

const INVALIDOS = ['inicio', '', 'OPERACION', 'Mapa', ' mapa', 'mapa ', 'operacion\n', '__proto__', 'constructor', 'toString', 'javascript:x', '<b>mapa</b>', null, undefined, 0, 1, true, {}, [], ['mapa'], { toString: () => 'mapa' }];

/** @param {Record<string, string>} [datos] @returns {{almacen: any, escritos: [string, string][], leidos: string[]}} */
function almacenFalso(datos = {}) {
  const escritos = /** @type {[string, string][]} */ ([]);
  const leidos = /** @type {string[]} */ ([]);
  return { escritos, leidos, almacen: { getItem: (/** @type {string} */ k) => { leidos.push(k); return datos[k] ?? null; }, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { escritos.push([k, v]); } } };
}

/** El contrato de validarUltimo: lo comparten la prueba real y la prueba por mutacion. @param {any} modulo */
function exigirValidacion(modulo) {
  assert.equal(modulo.validarUltimo('operacion'), 'operacion');
  assert.equal(modulo.validarUltimo('mapa'), 'mapa');
  for (const v of INVALIDOS) assert.equal(modulo.validarUltimo(v), null, String(typeof v === 'object' ? JSON.stringify(v) : v));
}

test('constantes: la clave es cerebro.ultimo y la lista cerrada es operacion y mapa, congelada', () => {
  assert.equal(CLAVE_ULTIMO, 'cerebro.ultimo');
  assert.deepEqual(ULTIMOS, ['operacion', 'mapa']);
  assert.equal(Object.isFrozen(ULTIMOS), true);
});

test('validarUltimo: solo operacion y mapa; todo lo demas (inicio, vacio, otra caja, espacios, __proto__, javascript:, null...) da null', () => {
  exigirValidacion({ validarUltimo });
});

test('leerUltimo: devuelve el valor guardado si esta en la lista y lo lee con la clave del contrato', () => {
  const { almacen, leidos } = almacenFalso({ [CLAVE_ULTIMO]: 'mapa' });
  assert.equal(leerUltimo(() => almacen), 'mapa');
  assert.deepEqual(leidos, [CLAVE_ULTIMO]);
  assert.equal(leerUltimo(() => almacenFalso({ [CLAVE_ULTIMO]: 'operacion' }).almacen), 'operacion');
});

test('leerUltimo: un valor fuera de la lista (manipulado a mano) se ignora al LEER', () => {
  for (const v of ['inicio', '', 'MAPA', '__proto__', 'javascript:alert(1)', '<script>', ' operacion']) {
    assert.equal(leerUltimo(() => almacenFalso({ [CLAVE_ULTIMO]: v }).almacen), null, v);
  }
});

test('leerUltimo: sin valor, sin almacenamiento o con getItem/acceso que lanzan, da null y no propaga', () => {
  assert.equal(leerUltimo(() => almacenFalso().almacen), null);
  assert.equal(leerUltimo(() => null), null);
  assert.equal(leerUltimo(() => undefined), null);
  assert.equal(leerUltimo(() => ({})), null);
  assert.equal(leerUltimo(() => ({ getItem: () => { throw new Error('bloqueado'); } })), null);
  assert.equal(leerUltimo(() => { throw new Error('acceso denegado'); }), null);
  assert.equal(leerUltimo(() => ({ getItem: () => 5 })), null);
});

test('leerUltimo sin argumentos usa el almacenamiento global y, si no existe o lanza, da null', () => {
  assert.equal(leerUltimo(), null);
});

test('guardarUltimo: guarda operacion y mapa con la clave del contrato y devuelve true', () => {
  for (const v of ['operacion', 'mapa']) {
    const { almacen, escritos } = almacenFalso();
    assert.equal(guardarUltimo(v, () => almacen), true);
    assert.deepEqual(escritos, [[CLAVE_ULTIMO, v]]);
  }
});

test('guardarUltimo: un valor invalido NO se guarda (setItem no se llama) y devuelve false', () => {
  for (const v of INVALIDOS) {
    const { almacen, escritos } = almacenFalso();
    assert.equal(guardarUltimo(/** @type {any} */ (v), () => almacen), false);
    assert.deepEqual(escritos, []);
  }
});

test('guardarUltimo: setItem que lanza, acceso que lanza o sin almacenamiento no propagan y dan false', () => {
  assert.equal(guardarUltimo('mapa', () => ({ setItem: () => { throw new Error('cuota'); } })), false);
  assert.equal(guardarUltimo('mapa', () => { throw new Error('acceso denegado'); }), false);
  assert.equal(guardarUltimo('mapa', () => null), false);
  assert.equal(guardarUltimo('mapa', () => ({})), false);
  assert.equal(guardarUltimo('mapa'), false);
});

test('mutacion: si validarUltimo aceptara cualquier valor, la prueba de validacion falla', async () => {
  const bueno = await cargarMutado('ultimo-tablero.mjs', []);
  exigirValidacion(bueno);
  const malo = await cargarMutado('ultimo-tablero.mjs', [['ULTIMOS.find((u) => u === valor) ?? null', 'valor ?? null']]);
  assert.throws(() => exigirValidacion(malo), assert.AssertionError);
});

test('mutacion: si guardarUltimo no validara, un valor invalido llegaria a setItem', async () => {
  const malo = await cargarMutado('ultimo-tablero.mjs', [['if (validarUltimo(valor) === null) return false;', '']]);
  const { almacen, escritos } = almacenFalso();
  malo.guardarUltimo('__proto__', () => almacen);
  assert.equal(escritos.length, 1, 'la mutacion deja pasar el valor: la prueba de arriba la habria detectado');
  const real = almacenFalso();
  guardarUltimo('__proto__', () => real.almacen);
  assert.equal(real.escritos.length, 0);
});

test('mutacion: si leerUltimo no validara al leer, un valor manipulado saldria como ultimo tablero', async () => {
  const malo = await cargarMutado('ultimo-tablero.mjs', [['return validarUltimo(almacen.getItem(CLAVE_ULTIMO));', 'return almacen.getItem(CLAVE_ULTIMO);']]);
  assert.equal(malo.leerUltimo(() => almacenFalso({ [CLAVE_ULTIMO]: 'javascript:x' }).almacen), 'javascript:x');
  assert.equal(leerUltimo(() => almacenFalso({ [CLAVE_ULTIMO]: 'javascript:x' }).almacen), null);
});
