// Monitor 5 · el año de la fecha de «actualizado» (celda Estado) y del hito (columna Fecha) del TABLERO: el de Bogotá en la
// corrida; una fecha de «actualizado» sin año que caería en el futuro es del año anterior; una fecha que no existe no es fecha.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';

const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |';
const ENERO = instanteBogota({ anio: 2027, mes: 1, dia: 10, hora: 9, minuto: 14 });
const DICIEMBRE = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 9, minuto: 14 });
const FEBRERO_BISIESTO = instanteBogota({ anio: 2028, mes: 3, dia: 1, hora: 9, minuto: 14 });
const MARZO = instanteBogota({ anio: 2027, mes: 3, dia: 1, hora: 9, minuto: 14 });
const MEDIANOCHE_BOGOTA = instanteBogota({ anio: 2027, mes: 1, dia: 1, hora: 0, minuto: 5 });

/** La unica fila de un TABLERO ficticio con la celda Estado y la columna Fecha dadas, leida en el instante dado. */
function filaCon(estado, fecha, ahoraMs) {
  const texto = [CABECERA, `| IDC | [009] Cerebro de ejemplo | ${estado} | Hito de ejemplo | ${fecha} | — | x |`].join('\n');
  const filas = parsearTablero(texto, { ahoraMs });
  assert.equal(filas.length, 1);
  return filas[0];
}

test('el año de la fecha de actualizado es el de Bogota: 05-01 leida el 10-01 es de ese año', () => {
  const fila = filaCon('05-01 · en curso', '—', ENERO);
  assert.equal(fila.fecha, '2027-01-05');
});

test('cambio de año: «28-12 · en curso» leida el 10 de enero queda en el año anterior (en el futuro no puede estar lo ya actualizado)', () => {
  const fila = filaCon('28-12 · en curso', '—', ENERO);
  assert.equal(fila.fecha, '2026-12-28');
});

test('una fecha de actualizado de hoy no cuenta como futura, y la de manana si pasa al año anterior', () => {
  assert.equal(filaCon('10-01 · en curso', '—', ENERO).fecha, '2027-01-10');
  assert.equal(filaCon('11-01 · en curso', '—', ENERO).fecha, '2026-01-11');
});

test('la fecha de la corrida se toma en Bogota: a las 00:05 de Bogota del 1 de enero, «31-12» es de 2026 aunque en UTC ya sea 5 horas despues', () => {
  assert.equal(filaCon('31-12 · en curso', '—', MEDIANOCHE_BOGOTA).fecha, '2026-12-31');
  assert.equal(filaCon('01-01 · en curso', '—', MEDIANOCHE_BOGOTA).fecha, '2027-01-01');
});

test('31-02 no es fecha: en Estado cae al hito y en la columna Fecha deja hito en null', () => {
  const enEstado = filaCon('31-02 · en curso', '10-12', DICIEMBRE);
  assert.deepEqual([enEstado.fecha, enEstado.hito], ['2026-12-10', '2026-12-10']);
  const enHito = filaCon('En curso: detalle de ejemplo', '31-02', DICIEMBRE);
  assert.deepEqual([enHito.fecha, enHito.hito], [null, null]);
});

test('otras fechas invalidas (30-02, 31-04, 00-05, 15-13, 32-01) no son fecha ni en Estado ni en Fecha', () => {
  for (const mala of ['30-02', '31-04', '00-05', '15-13', '32-01']) {
    const fila = filaCon(`${mala} · en curso`, mala, DICIEMBRE);
    assert.deepEqual([fila.fecha, fila.hito], [null, null], mala);
  }
});

test('29-02 existe solo en año bisiesto: leida en marzo de 2028 es 2028-02-29; leida en marzo de 2027 no existe ni en 2027 ni en 2026', () => {
  assert.equal(filaCon('29-02 · en curso', '—', FEBRERO_BISIESTO).fecha, '2028-02-29');
  assert.equal(filaCon('29-02 · en curso', '—', MARZO).fecha, null);
});

test('29-02 leida en enero de 2029 queda en 2028 (el año anterior, bisiesto)', () => {
  const enero2029 = instanteBogota({ anio: 2029, mes: 1, dia: 10, hora: 9, minuto: 14 });
  assert.equal(filaCon('29-02 · en curso', '—', enero2029).fecha, '2028-02-29');
});

test('la fecha con mes en letras abre la celda igual que dd-mm; el hito usa el año de la corrida aunque este adelantado', () => {
  const fila = filaCon('27-dic · en curso', '20-ene', ENERO);
  assert.equal(fila.fecha, '2026-12-27');
  assert.equal(fila.hito, '2027-01-20', 'el hito es una fecha futura y no pasa al año anterior');
});

test('el estado no cambia por la fecha que abre la celda (sigue la palabra clave), y una fecha suelta sin palabra clave es ESPERA', () => {
  assert.equal(filaCon('27-12 · en pausa', '—', DICIEMBRE).estado, 'EN_PAUSA');
  assert.equal(filaCon('27-12', '—', DICIEMBRE).estado, 'ESPERA');
});
