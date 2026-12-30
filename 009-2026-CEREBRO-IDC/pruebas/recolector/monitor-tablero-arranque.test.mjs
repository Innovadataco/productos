// Fuente TABLERO: una celda Estado que ABRE con la palabra «Arranque» (sin tildes ni mayusculas, solo al comienzo de la celda) es EN_CURSO;
// en cualquier otro lugar de la celda no cuenta y las palabras clave de siempre no cambian. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const estadoDe = (celda) => parsearTablero(`${CABECERA}| IDC | [009] Cerebro inventado | ${celda} | — | — | — | x |`, { ahoraMs: AHORA })[0].estado;

test('«Arranque» al comienzo de la celda es EN_CURSO, sin importar mayusculas, negrita ni lo que siga', () => {
  for (const celda of ['Arranque', 'arranque', 'ARRANQUE', 'Arranque 07-03 08:15', 'Arranque: plan aprobado', '**Arranque** (Persona, 07-03) · detalle', 'Arranque, luego en espera', 'Arranque.']) {
    assert.equal(estadoDe(celda), 'EN_CURSO', celda);
  }
});

test('«Arranque» solo cuenta si ABRE la celda: en medio o al final no cambia el ESPERA de siempre', () => {
  for (const celda of ['Sin arranque todavia', 'En espera de arranque', 'Plan listo · Arranque el lunes', 'Preparando el arranque']) {
    assert.equal(estadoDe(celda), 'ESPERA', celda);
  }
});

test('una palabra que solo EMPIEZA igual o la contiene no es «Arranque»', () => {
  for (const celda of ['Arranques pendientes', 'Arranquemos pronto', 'Prearranque', 'Rearranque del plan', 'Arranque2']) {
    assert.equal(estadoDe(celda), 'ESPERA', celda);
  }
});

test('las palabras clave de siempre no cambian: pausa, cerrada, en curso, maxima prioridad y en produccion; y el resto sigue en ESPERA', () => {
  assert.equal(estadoDe('En pausa (Persona, 04-03)'), 'EN_PAUSA');
  assert.equal(estadoDe('**Cerrada (17-dic): cierre de ejemplo**'), 'CERRADO');
  assert.equal(estadoDe('En curso: algo'), 'EN_CURSO');
  assert.equal(estadoDe('Máxima prioridad'), 'EN_CURSO');
  assert.equal(estadoDe('En producción 7f3a9c1d'), 'EN_CURSO');
  assert.equal(estadoDe('Sin nada reconocible'), 'ESPERA');
  assert.equal(estadoDe(''), 'ESPERA');
  assert.equal(estadoDe('En pausa, antes arranque'), 'EN_PAUSA', 'la primera palabra clave manda; «arranque» en medio no pesa');
});

test('«Arranque» al comienzo no estorba la fecha de «actualizado» de la celda', () => {
  const fila = parsearTablero(`${CABECERA}| IDC | [009] Cerebro inventado | Arranque 07-03 08:15 · detalle | — | — | — | x |`, { ahoraMs: AHORA })[0];
  assert.equal(fila.estado, 'EN_CURSO');
  assert.equal(fila.fecha, '2027-03-07');
});
