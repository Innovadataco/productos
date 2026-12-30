// Fuente TABLERO · el separador entre «Arranque» y «fase» (`SEPARADOR_FASE`) es AMPLIO a proposito: admite cualquier signo no alfanumerico (el TABLERO real usa « · »,
// pero el parser tolera variantes). Estas pruebas FIJAN ese comportamiento: la salida siempre es la forma cerrada «Arranque · fase X», nunca el separador de la entrada. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { RE_FASE } from '../../sitio/esquema/monitor-esquema.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const faseDe = (celda) => parsearTablero(`${CABECERA}| IDC | [010] Vigía Social | ${celda} | — | — | — | x |`, { ahoraMs: AHORA })[0].fase;

test('separador de fase: «Arranque, fase B», «Arranque - fase B» y «Arranque (fase B» dan exactamente «Arranque · fase B»', () => {
  assert.equal(faseDe('Arranque, fase B'), 'Arranque · fase B');
  assert.equal(faseDe('Arranque - fase B'), 'Arranque · fase B');
  assert.equal(faseDe('Arranque (fase B'), 'Arranque · fase B');
});

test('separador de fase: el de siempre « · » y otros signos o su mezcla (punto y coma, guion largo, dos puntos, barra, varios signos) dan la misma forma cerrada', () => {
  for (const sep of [' · ', '; ', ' — ', ' – ', ': ', ' / ', ' -- ', ' ... ', ' (· ', '\u00b7', '_', ' ']) {
    assert.equal(faseDe(`Arranque${sep}fase C`), 'Arranque · fase C', JSON.stringify(sep));
  }
});

test('separador de fase: con «en construcción» detras sigue igual, y lo emitido siempre cumple RE_FASE (nunca el signo de la entrada)', () => {
  for (const celda of ['Arranque, fase B en construcción', 'Arranque - fase B en construcción', 'Arranque (fase B en construcción)']) {
    const f = faseDe(celda);
    assert.equal(f, 'Arranque · fase B en construcción', celda);
    assert.match(f, RE_FASE);
  }
});

test('separador de fase: sin ningun signo entre las dos palabras («Arranquefase B») no hay forma; el separador es de al menos un signo no alfanumerico', () => {
  assert.equal(faseDe('Arranquefase B'), null);
  assert.equal(faseDe('Arranque1fase B'), null, 'una cifra no es separador');
  assert.equal(faseDe('Arranquexfase B'), null, 'una letra no es separador');
});

test('separador de fase: el signo no abre otras formas (una letra fuera de A-F, la fase sin letra o una fase detras de otra palabra siguen sin fase propia)', () => {
  assert.equal(faseDe('Arranque, fase Z'), 'Arranque');
  assert.equal(faseDe('Arranque - fase'), 'Arranque');
  assert.equal(faseDe('Arranque, luego fase B'), 'Arranque', 'una palabra entre medio no es separador');
});
