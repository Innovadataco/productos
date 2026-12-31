// Parser del TABLERO · los VALORES de los topes, con sus numeros (revision de codigo, BAJO-1). Un cambio de un tope cambia la salida de los TABLEROS que lo pasan: debe hacerlo a proposito y
// con esta prueba y la linea de control de AGENTS.md. Las unidades son UTF-16 de `String.length` (no bytes). Los topes se ejercen ademas por comportamiento con el valor que traen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TOPE_CELDA_CHARS, TOPE_COLUMNAS, TOPE_MARCAS_SEGUIDAS, TOPE_TABLERO_CHARS } from '../../recolector/tablero-topes.mjs';
import { parsearTablero, TOPE_TABLERO_FILAS } from '../../recolector/fuente-tablero.mjs';
import { AHORA, CABECERA, filaConCelda } from './apoyo/tablero-hostil.mjs';

test('valores fijados: celda 4096 unidades UTF-16 crudas, 40 columnas, 8 marcas seguidas, 1 MiB de texto, 99 filas', () => {
  assert.equal(TOPE_CELDA_CHARS, 4096);
  assert.equal(TOPE_CELDA_CHARS, 4 * 2 ** 10);
  assert.equal(TOPE_COLUMNAS, 40);
  assert.equal(TOPE_MARCAS_SEGUIDAS, 8);
  assert.equal(TOPE_TABLERO_CHARS, 2 ** 20);
  assert.equal(TOPE_TABLERO_FILAS, 99);
});

test('la celda se mide en unidades UTF-16 de la celda CRUDA, con su relleno de espacios y sin contar bytes: 4096 unidades caben; una mas, no', () => {
  const estado = (largoCrudo, cola) => parsearTablero(`${CABECERA}${filaConCelda('estado', `${'x'.repeat(largoCrudo - 2 - cola.length)}${cola}`)}`, { ahoraMs: AHORA })[0].estado;
  assert.equal(estado(4096, 'pausa'), 'EN_PAUSA', 'justo 4096 unidades, con sus dos espacios de relleno');
  assert.equal(estado(4098, 'pausa'), 'ESPERA', 'dos unidades mas: se pierde la ultima letra');
  // un emoji (par sustituto) cuenta DOS unidades, y un caracter de 3 bytes UTF-8 solo una
  const fila = (contenido) => parsearTablero(`${CABECERA}${filaConCelda('estado', contenido)}`, { ahoraMs: AHORA })[0].estado;
  assert.equal(fila(`${'€'.repeat(4096 - 2 - 5)}pausa`), 'EN_PAUSA', '«€» mide 3 bytes pero 1 unidad: 4096 unidades caben');
  assert.equal(fila(`${'👾'.repeat(2046)}pausa`), 'ESPERA', 'el emoji mide 2 unidades: la celda mide 4099 y se pierde el final de «pausa»');
});

test('40 celdas por fila: la 40.a se lee; la 41.a, no', () => {
  const tabla = (columnas) => {
    const celdas = (ultimo) => Array.from({ length: columnas }, (_, i) => (i === columnas - 1 ? ultimo : 'c')).join(' | ');
    return `| ${celdas('Iniciativa')} |\n|${' --- |'.repeat(columnas)}\n| ${celdas('[009] Cerebro')} |`;
  };
  assert.equal(parsearTablero(tabla(40), { ahoraMs: AHORA }).length, 1);
  assert.equal(parsearTablero(tabla(41), { ahoraMs: AHORA }).length, 0);
});

test('8 marcas seguidas se conservan y la novena se descarta (se ve en el aviso)', () => {
  const avisos = (marcas) => {
    let n = 0;
    parsearTablero(`${CABECERA}${filaConCelda('estado', `pa${'\u0301'.repeat(marcas)}usa`)}`, { ahoraMs: AHORA, alRecortar: () => { n += 1; } });
    return n;
  };
  assert.equal(avisos(8), 0);
  assert.equal(avisos(9), 1);
});

test('1 MiB de texto: el texto de justo 2 ** 20 unidades se lee entero; una fila mas alla del tope no se lee y se avisa', () => {
  const fila = '| IDC | [009] Cerebro | En curso | — | — | — | x |';
  const justo = `${CABECERA}${'|\n'.repeat((TOPE_TABLERO_CHARS - CABECERA.length - fila.length) / 2)}${fila}`;
  assert.equal(justo.length, TOPE_TABLERO_CHARS);
  let recortes = 0;
  const alRecortar = () => { recortes += 1; };
  assert.equal(parsearTablero(justo, { ahoraMs: AHORA, alRecortar }).length, 1);
  assert.equal(recortes, 0);
  assert.equal(parsearTablero(`${justo}\n${fila}`, { ahoraMs: AHORA, alRecortar }).length, 1, 'la segunda fila queda mas alla del tope');
  assert.equal(recortes, 1);
});
