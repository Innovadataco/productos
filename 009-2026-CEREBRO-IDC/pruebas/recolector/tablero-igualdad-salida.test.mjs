// Parser del TABLERO · IGUALDAD DE SALIDA con la base (orden 30-12-C, frente 3): los topes y las correcciones de costo no cambian la salida de un TABLERO de la FORMA real.
// `tablero-representativo.esperado.ficticio.json` es lo que dio `parsearTablero` de la BASE (origin/main antes de este cambio) sobre `TABLERO_REPRESENTATIVO` (inventado, de la forma real: codigos,
// categorias INV, CGR, estados, «actualizado dd-mm», «Arranque · fase A en construccion», «PR 3 de la fase A (...) → fase B...», [008] con hora de despliegue). Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { RE_FASE, RE_SIGUIENTE } from '../../sitio/esquema/monitor-esquema.mjs';
import { AHORA } from './apoyo/tablero-hostil.mjs';
import { TABLERO_REPRESENTATIVO, TABLERO_REPRESENTATIVO_CRLF } from './apoyo/tablero-representativo.mjs';

const ESPERADO = JSON.parse(fs.readFileSync(new URL('./apoyo/tablero-representativo.esperado.ficticio.json', import.meta.url), 'utf8'));

test('el TABLERO representativo da exactamente las filas que dio la base (JSON.stringify igual)', () => {
  const filas = parsearTablero(TABLERO_REPRESENTATIVO, { ahoraMs: AHORA });
  assert.equal(filas.length, 25);
  assert.equal(JSON.stringify(filas), JSON.stringify(ESPERADO));
});

test('con fin de linea CRLF da lo mismo', () => {
  assert.equal(JSON.stringify(parsearTablero(TABLERO_REPRESENTATIVO_CRLF, { ahoraMs: AHORA })), JSON.stringify(ESPERADO));
});

test('con conLinea las filas llevan ademas su linea cruda y, sin ese campo, son las mismas', () => {
  const conLinea = parsearTablero(TABLERO_REPRESENTATIVO, { ahoraMs: AHORA, conLinea: true });
  assert.equal(conLinea.length, ESPERADO.length);
  for (const [i, f] of conLinea.entries()) {
    const { linea, ...resto } = f;
    assert.equal(typeof linea, 'string');
    assert.ok(linea.startsWith('|'), 'la linea cruda es la de la tabla');
    assert.equal(JSON.stringify(resto), JSON.stringify(ESPERADO[i]));
  }
});

test('la salida del TABLERO representativo cubre las formas que importan (no es una fila trivial)', () => {
  const por = (f) => ESPERADO.filter(f).length;
  assert.ok(por((x) => x.area === 'IDC') >= 13 && por((x) => x.area === 'CGR') >= 3 && por((x) => x.area === 'INV') >= 5);
  for (const estado of ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']) assert.ok(por((x) => x.estado === estado) >= 1, estado);
  assert.ok(por((x) => x.fase !== null) >= 4 && por((x) => x.siguiente !== null) >= 5);
  assert.ok(por((x) => x.fecha !== null) >= 8, 'fechas de la celda Estado');
  assert.ok(por((x) => x.hito !== null) >= 8);
  assert.equal(por((x) => x.produccion !== undefined), 2, 'las dos filas [008] con hora de despliegue');
  assert.ok(ESPERADO.some((x) => x.titulo === 'Ahorro 1') && ESPERADO.some((x) => x.titulo === 'Inversiones'));
  for (const f of ESPERADO) {
    assert.ok(f.fase === null || RE_FASE.test(f.fase));
    assert.ok(f.siguiente === null || RE_SIGUIENTE.test(f.siguiente));
  }
});

test('la salida no depende de que se vuelva a parsear: dos corridas seguidas dan lo mismo (el estado de recortes no se filtra entre corridas)', () => {
  const hostil = `${TABLERO_REPRESENTATIVO}\n| IDC | [009] Otra | ${'['.repeat(9 * 1024)} | PR 1 | — | — | x |`;
  const avisos = [];
  parsearTablero(hostil, { ahoraMs: AHORA, alRecortar: () => avisos.push(1) });
  assert.equal(avisos.length, 1);
  parsearTablero(TABLERO_REPRESENTATIVO, { ahoraMs: AHORA, alRecortar: () => avisos.push(2) });
  assert.equal(avisos.length, 1, 'un TABLERO normal despues de uno recortado no avisa');
  assert.equal(JSON.stringify(parsearTablero(TABLERO_REPRESENTATIVO, { ahoraMs: AHORA })), JSON.stringify(ESPERADO));
});
