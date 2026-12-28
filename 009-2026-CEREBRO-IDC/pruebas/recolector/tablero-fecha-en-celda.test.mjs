// Monitor 5 · la fecha de «actualizado» de una fila es la PRIMERA fecha `dd-mm[ hh:mm]` (o `dd-mes`) de la celda Estado, abra o no la celda.
// Textos inventados equivalentes a los del TABLERO real (nunca el nombre del dueno: «Direccion»).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 9, minuto: 14 });
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |';
const HITO_PRUEBA = '2026-12-10';
const fila = (codigo, estado) => `| IDC | ${codigo} Proyecto de ejemplo | ${estado} | Hito de ejemplo | 10-12 | — | x |`;
const unica = (estado) => {
  const filas = parsearTablero(['# TABLERO ficticio', '', CABECERA, fila('[008]', estado)].join('\n'), { ahoraMs: AHORA });
  assert.equal(filas.length, 1);
  return filas[0];
};

test('fecha en la celda: con texto antes de la fecha («**Prioridad máxima de la Dirección** · 28-12 07:44: en producción …») fecha es la de la celda, no la del hito', () => {
  const f = unica('**Prioridad máxima de la Dirección** · 28-12 07:44: en producción `7f3a9c1d` y detalle de ejemplo');
  assert.equal(f.fecha, '2026-12-28');
  assert.equal(f.hito, HITO_PRUEBA);
});

test('fecha en la celda: si la celda abre con la fecha sigue valiendo esa (27-12) aunque haya otra despues', () => {
  assert.equal(unica('27-12: en curso, antes del 28-12 07:44').fecha, '2026-12-27');
});

test('fecha en la celda: solo cuenta al medio una fecha CON hora («dd-mm hh:mm», 2 cifras); una dd-mes o dd-mm sin hora al medio es texto libre (no se publica)', () => {
  assert.equal(unica('Texto previo 05-12 08:30 y luego 20-12 09:00').fecha, '2026-12-05', 'la primera con hora');
  for (const estado of ['**En pausa** (Persona, 17-dic) · detalle', 'Texto previo 05-dic y luego 20-dic', 'audiencia vencida 12-11 con abogado', 'pasos 1-12 del plan']) {
    assert.equal(unica(estado).fecha, HITO_PRUEBA, estado);
  }
});

test('fecha en la celda: una fecha futura o inexistente no cuenta y NO retrocede un anio (una fecha de plan no es «actualizado»); cae a la del hito', () => {
  assert.equal(unica('Texto previo · 31-02 07:00 sin fecha real').fecha, HITO_PRUEBA, 'el 31-02 no existe');
  assert.equal(unica('Texto previo · 30-12 07:00 todavia no llega').fecha, HITO_PRUEBA, 'una fecha de plan futura al medio no es del anio anterior');
  });

test('fecha en la celda: rangos y numeros con guion al medio no son fechas («3-10 agentes», «v1.2-10», «$5-12 M», «1.5-11», «#12-03»)', () => {
  for (const estado of ['vence 30-12 y mas', 'entrega 15-01 prevista', 'Texto previo, 3-10 agentes', 'version v1.2-10 lista', 'costo $5-12 M', 'ratio 1.5-11 medido', 'ticket #12-03 abierto', 'entre 12-03 y 12-04 filas']) {
    assert.equal(unica(estado).fecha, HITO_PRUEBA, estado);
  }
});

test('fecha en la celda: una cifra suelta («3-4 veces», «1-2 filas») y un hex no son fechas', () => {
  for (const estado of ['Texto previo, 3-4 veces al dia', 'Texto previo con 1-2 filas', 'en produccion `0a1b2c3d` y `12ab34-56`', 'rama work/x-12-34 y 2-3 revisiones']) {
    assert.equal(unica(estado).fecha, HITO_PRUEBA, estado);
  }
});

test('fecha en la celda: sin fecha en ningun lugar sigue cayendo al hito', () => {
  assert.equal(unica('Texto previo sin fecha ninguna').fecha, HITO_PRUEBA);
});
