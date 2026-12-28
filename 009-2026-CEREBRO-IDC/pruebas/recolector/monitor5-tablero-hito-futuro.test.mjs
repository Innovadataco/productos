// Monitor 5 · «actualizado» no puede estar en el futuro: si la celda Estado no trae fecha y el hito (columna Fecha) es posterior a hoy
// (Bogotá), `fecha` es null y el hito sigue en `hito`. Un hito de hoy o pasado sigue sirviendo de respaldo. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 9, minuto: 14 });
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |';
const unica = (estado, fecha, ahoraMs = AHORA) => {
  const filas = parsearTablero([CABECERA, `| IDC | [009] Cerebro de ejemplo | ${estado} | Hito de ejemplo | ${fecha} | — | x |`].join('\n'), { ahoraMs });
  assert.equal(filas.length, 1);
  return filas[0];
};

test('hito posterior a hoy y Estado sin fecha: fecha es null y el hito se conserva en `hito`', () => {
  const enero = instanteBogota({ anio: 2027, mes: 1, dia: 2, hora: 9, minuto: 14 });
  const fila = unica('En curso: detalle de ejemplo', '15-01', enero);
  assert.equal(fila.fecha, null);
  assert.equal(fila.hito, '2027-01-15', 'el hito sigue donde estaba');
});

test('hito de un día después de hoy (Bogotá): fecha null; hito de hoy o de ayer: fecha es el hito', () => {
  assert.equal(unica('En curso: detalle de ejemplo', '29-12').fecha, null);
  assert.equal(unica('En curso: detalle de ejemplo', '29-12').hito, '2026-12-29');
  assert.equal(unica('En curso: detalle de ejemplo', '28-12').fecha, '2026-12-28');
  assert.equal(unica('En curso: detalle de ejemplo', '27-12').fecha, '2026-12-27');
});

test('el día de Bogotá manda, no el de UTC: a las 23:30 del 27-12 en Bogotá (ya 28-12 en UTC) el hito del 28-12 es futuro y el del 27-12 es hoy', () => {
  const tarde = instanteBogota({ anio: 2026, mes: 12, dia: 27, hora: 23, minuto: 30 });
  assert.equal(unica('En curso: detalle de ejemplo', '28-12', tarde).fecha, null);
  assert.equal(unica('En curso: detalle de ejemplo', '27-12', tarde).fecha, '2026-12-27');
});

test('si el Estado trae su propia fecha de «actualizado», esa manda y el hito futuro no cambia nada', () => {
  const fila = unica('27-12 · en curso', '15-01');
  assert.equal(fila.fecha, '2026-12-27');
  assert.equal(fila.hito, '2026-01-15', 'el hito de enero se lee en el año de hoy (límite conocido, solo se muestra dd-mm)');
});
