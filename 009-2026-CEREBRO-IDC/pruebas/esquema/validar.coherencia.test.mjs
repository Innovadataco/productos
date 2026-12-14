// S7: COHERENCIA (ESPECIFICACION v0.4 §4.2): arriba <= total, estado de Producción y ODIN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { conCambios, produccion } from './apoyo.mjs';

const pasa = (cambios, etiqueta) => assert.equal(validarFoto(conCambios(cambios)).ok, true, etiqueta);
const incoherente = (cambios, etiqueta) =>
  assert.deepEqual(validarFoto(conCambios(cambios)), { ok: false, codigo: 'COHERENCIA' }, etiqueta);
const odin = (sincronizado, pendientes) => [
  [['cabecera', 'odin_sincronizado'], sincronizado],
  [['cabecera', 'odin_pendientes'], pendientes],
];

test('coherencia: Producción coherente pasa (SANO 4/4 y 1/1, CAIDO 0/4 y 0/1, DEGRADADO 2/4 y 1/9)', () => {
  for (const [estado, arriba, total] of [['SANO', 4, 4], ['SANO', 1, 1], ['SANO', 9, 9], ['CAIDO', 0, 4],
    ['CAIDO', 0, 1], ['DEGRADADO', 2, 4], ['DEGRADADO', 1, 9], ['DEGRADADO', 3, 4]]) {
    pasa(produccion(estado, arriba, total), `${estado} ${arriba}/${total}`);
  }
});

test('coherencia: arriba mayor que total -> COHERENCIA, con cualquier estado', () => {
  for (const estado of ['SANO', 'DEGRADADO', 'CAIDO']) incoherente(produccion(estado, 5, 4), `${estado} 5/4`);
  incoherente(produccion('SANO', 9, 1), 'SANO 9/1');
});

test('coherencia: estado que no corresponde a arriba y total -> COHERENCIA', () => {
  const malos = [['SANO', 3, 4], ['SANO', 0, 4], ['CAIDO', 1, 4], ['CAIDO', 4, 4], ['DEGRADADO', 4, 4],
    ['DEGRADADO', 0, 4], ['DEGRADADO', 1, 1], ['DEGRADADO', 0, 1], ['SANO', 0, 1]];
  for (const [estado, arriba, total] of malos) incoherente(produccion(estado, arriba, total), `${estado} ${arriba}/${total}`);
});

test('coherencia: odin_sincronizado false con cualquier tramo pasa; true con "0" pasa', () => {
  for (const tramo of ['0', '1_9', '10_MAS']) pasa(odin(false, tramo), `false ${tramo}`);
  pasa(odin(true, '0'), 'true 0');
});

test('coherencia: odin_sincronizado true con "1_9" o "10_MAS" -> COHERENCIA', () => {
  for (const tramo of ['1_9', '10_MAS']) incoherente(odin(true, tramo), `true ${tramo}`);
});

test('coherencia: se revisa al final: un error de campo gana a la incoherencia', () => {
  const r = validarFoto(conCambios([...produccion('SANO', 3, 4), [['cabecera', 'estado_general'], 'x']]));
  assert.deepEqual(r, { ok: false, codigo: 'LISTA' });
  const e = validarFoto(conCambios([...produccion('SANO', 3, 4), [['eventos', 1, 'repo'], null]]));
  assert.deepEqual(e, { ok: false, codigo: 'CONDICION' });
});

test('coherencia: no exige nada de §4.3 más allá de las 3 reglas (estado_general libre)', () => {
  pasa([...produccion('CAIDO', 0, 4), [['cabecera', 'estado_general'], 'NOMINAL']], 'CAIDO con NOMINAL');
  pasa([[['cabecera', 'odin_ultima_sync'], null], ...odin(false, '0')], 'sin última sync');
});
