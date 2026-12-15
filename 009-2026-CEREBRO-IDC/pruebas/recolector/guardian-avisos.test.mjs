// Guardian de avisos del residente: cada linea fija pasa a lo sumo una vez por AVISO_REPETIR_MS; las
// suprimidas solo se cuentan (nunca se imprime su valor). Reloj falso, nada de stderr real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearGuardianAvisos } from '../../recolector/guardian-avisos.mjs';
import { AVISO_REPETIR_MS } from '../../recolector/constantes.mjs';

const T0 = Date.parse('2027-01-15T15:00:00Z');
const LINEA_A = 'despliegues: el plist de la web no se pudo leer, ninguno queda EN PRODUCCION';
const LINEA_B = 'aviso: no se pudo leer una transcripcion de sesion';

function montar() {
  const fijo = { ms: T0 };
  const escritas = [];
  const guardian = crearGuardianAvisos({ escribir: (l) => { escritas.push(l); }, reloj: () => fijo.ms });
  return { fijo, escritas, guardian };
}

test('guardian: la misma linea durante N llamadas sale una sola vez y las demas se cuentan', () => {
  const m = montar();
  for (let i = 0; i < 50; i += 1) m.guardian.registrar(LINEA_A);
  assert.deepEqual(m.escritas, [LINEA_A]);
  assert.equal(m.guardian.suprimidas(), 49);
});

test('guardian: pasado AVISO_REPETIR_MS la linea vuelve a salir, y justo antes no', () => {
  const m = montar();
  m.guardian.registrar(LINEA_A);
  m.fijo.ms = T0 + AVISO_REPETIR_MS - 1;
  m.guardian.registrar(LINEA_A);
  assert.equal(m.escritas.length, 1);
  m.fijo.ms = T0 + AVISO_REPETIR_MS;
  m.guardian.registrar(LINEA_A);
  assert.deepEqual(m.escritas, [LINEA_A, LINEA_A]);
});

test('guardian: una linea distinta pasa de inmediato, sin importar que otra este en espera', () => {
  const m = montar();
  m.guardian.registrar(LINEA_A);
  m.guardian.registrar(LINEA_B);
  m.guardian.registrar(LINEA_A);
  m.guardian.registrar(LINEA_B);
  assert.deepEqual(m.escritas, [LINEA_A, LINEA_B]);
  assert.equal(m.guardian.suprimidas(), 2);
});

test('guardian: el reloj que retrocede no deja la linea callada para siempre', () => {
  const m = montar();
  m.guardian.registrar(LINEA_A);
  m.fijo.ms = T0 - AVISO_REPETIR_MS;
  m.guardian.registrar(LINEA_A);
  assert.equal(m.escritas.length, 2);
});

test('guardian: un escritor que lanza no tumba al que registra, y la linea no cuenta como entregada', () => {
  const fijo = { ms: T0 };
  let intentos = 0;
  const guardian = crearGuardianAvisos({ escribir: () => { intentos += 1; throw new Error('VALOR-SECRETO'); }, reloj: () => fijo.ms });
  assert.doesNotThrow(() => guardian.registrar(LINEA_A));
  assert.doesNotThrow(() => guardian.registrar(LINEA_A));
  assert.equal(intentos, 2);
});

test('guardian: lo que expone es solo registrar y suprimidas (un numero), congelado', () => {
  const m = montar();
  assert.equal(Object.isFrozen(m.guardian), true);
  assert.deepEqual(Object.keys(m.guardian).sort(), ['registrar', 'suprimidas']);
  assert.equal(typeof m.guardian.suprimidas(), 'number');
  assert.equal(m.guardian.suprimidas(), 0);
});
