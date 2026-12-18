import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearCron, proximaCorrida } from '../../recolector/cron.mjs';
import { generada } from '../../recolector/tiempo.mjs';

const Z = (s) => Date.parse(s);
/** Instante a partir de una hora de pared de Bogota `AAAA-MM-DDTHH:MM[:SS]`. */
const B = (s) => Date.parse(`${s}-05:00`);
const sig = (expr, desde) => generada(proximaCorrida(expr, desde));

test('cron: parsea las dos expresiones reales del proyecto', () => {
  const a = parsearCron('45 6 * * *');
  assert.equal(a.ok, true);
  assert.deepEqual([...a.valor.minutos], [45]);
  assert.deepEqual([...a.valor.horas], [6]);
  const b = parsearCron('0 7 * * 1-5');
  assert.equal(b.ok, true);
  assert.deepEqual([...b.valor.semana], [1, 2, 3, 4, 5]);
  assert.equal(b.valor.semanaRestringida, true);
  assert.equal(b.valor.diaRestringido, false);
});

test('cron: el resultado esta congelado y 7 en semana vale domingo', () => {
  const r = parsearCron('0 0 * * 7');
  assert.equal(r.ok, true);
  assert.equal(Object.isFrozen(r), true);
  assert.deepEqual([...r.valor.semana], [0]);
});

test('cron: lista, rango, paso y paso con rango', () => {
  const r = parsearCron('*/15 9-17/2 1,15 */6 0-6');
  assert.equal(r.ok, true);
  assert.deepEqual([...r.valor.minutos], [0, 15, 30, 45]);
  assert.deepEqual([...r.valor.horas], [9, 11, 13, 15, 17]);
  assert.deepEqual([...r.valor.dias], [1, 15]);
  assert.deepEqual([...r.valor.meses], [1, 7]);
  assert.equal(r.valor.semanaRestringida, true);
});

test('cron: a/n va de a hasta el maximo del campo', () => {
  const r = parsearCron('50/5 * * * *');
  assert.deepEqual([...r.valor.minutos], [50, 55]);
});

test('cron: rechaza expresiones invalidas con el codigo CRON', () => {
  const invalidas = [
    '60 * * * *', '* 24 * * *', '* * 0 * *', '* * 32 * *', '* * * 0 *', '* * * 13 *', '* * * * 8',
    '* * * *', '* * * * * *', '', '*/0 * * * *', '5-1 * * * *', 'MON * * * *', '* * * JAN *',
    '@daily', '* * L * *', '* * 15W * *', '* * * * 5#2', '? * * * *', '1,,2 * * * *', '- * * * *',
    '*/ * * * *', '1-2-3 * * * *', '0  0 * * *', `${'1,'.repeat(45)}1 * * * *`,
  ];
  for (const expr of invalidas) assert.deepEqual(parsearCron(expr), { ok: false, codigo: 'CRON' }, JSON.stringify(expr));
});

test('cron: rechaza lo que no es texto', () => {
  for (const x of [undefined, null, 5, {}, ['* * * * *']]) assert.equal(parsearCron(x).codigo, 'CRON');
});

test('cron: rechaza una expresion de mas de 80 caracteres aunque cada campo sea valido', () => {
  const expr = `1${',1'.repeat(40)} * * * *`;
  assert.ok(expr.length > 80);
  assert.equal(parsearCron(expr).codigo, 'CRON');
  const justa = `${'1,'.repeat(35)}1 * * * *`;
  assert.ok(justa.length <= 80);
  assert.equal(parsearCron(justa).ok, true);
});

test('cron: 3 7 * * 1-5 desde el viernes 07:04 da el lunes 07:03', () => {
  const desde = B('2026-12-18T07:04');
  assert.equal(sig('3 7 * * 1-5', desde), '2026-12-21T07:03-05:00');
});

test('cron: */15 * * * * avanza al siguiente cuarto de hora, estrictamente posterior', () => {
  assert.equal(sig('*/15 * * * *', B('2026-12-18T07:04')), '2026-12-18T07:15-05:00');
  assert.equal(sig('*/15 * * * *', B('2026-12-18T07:15')), '2026-12-18T07:30-05:00');
  assert.equal(sig('*/15 * * * *', B('2026-12-18T23:50')), '2026-12-19T00:00-05:00');
});

test('cron: 0 9-17/2 * * 1-5 salta horas y fines de semana', () => {
  assert.equal(sig('0 9-17/2 * * 1-5', B('2026-12-18T10:00')), '2026-12-18T11:00-05:00');
  assert.equal(sig('0 9-17/2 * * 1-5', B('2026-12-18T17:00')), '2026-12-21T09:00-05:00');
});

test('cron: 0 0 1,15 * * salta entre los dias 1 y 15 y cruza de mes', () => {
  assert.equal(sig('0 0 1,15 * *', B('2026-12-01T00:00')), '2026-12-15T00:00-05:00');
  assert.equal(sig('0 0 1,15 * *', B('2026-12-15T00:00')), '2027-01-01T00:00-05:00');
});

test('cron: 0 0 * * 7 es domingo', () => {
  assert.equal(sig('0 0 * * 7', B('2026-12-18T12:00')), '2026-12-20T00:00-05:00');
  assert.equal(sig('0 0 * * 0', B('2026-12-18T12:00')), '2026-12-20T00:00-05:00');
});

test('cron: con dia del mes y dia de la semana restringidos basta que coincida uno (OR)', () => {
  // 2026-12-11 es viernes: la siguiente es el domingo 13 (dia del mes), no el viernes 18.
  assert.equal(sig('0 0 13 * 5', B('2026-12-11T00:00')), '2026-12-13T00:00-05:00');
  assert.equal(sig('0 0 13 * 5', B('2026-12-13T00:00')), '2026-12-18T00:00-05:00');
});

test('cron: con solo el dia de la semana restringido deben coincidir ambos campos', () => {
  // dia 13 con * en semana: solo el 13
  assert.equal(sig('0 0 13 * *', B('2026-12-11T00:00')), '2026-12-13T00:00-05:00');
  assert.equal(sig('0 0 * 12 5', B('2026-11-30T12:00')), '2026-12-04T00:00-05:00');
});

test('cron: a las 07:00:30 con 0 7 * * * toca manana y a las 06:59:59 toca hoy', () => {
  assert.equal(sig('0 7 * * *', B('2026-12-18T07:00:30')), '2026-12-19T07:00-05:00');
  assert.equal(sig('0 7 * * *', B('2026-12-18T06:59:59')), '2026-12-18T07:00-05:00');
});

test('cron: 04:30Z del 14 es 23:30 del 13 en Bogota y 0 0 * * * da el 14 a las 00:00', () => {
  const desde = Z('2026-12-14T04:30:00Z');
  assert.equal(generada(desde), '2026-12-13T23:30-05:00');
  assert.equal(proximaCorrida('0 0 * * *', desde), Z('2026-12-14T05:00:00Z'));
});

test('cron: 04:30Z del 15 es 23:30 del 14 y 0 0 * * * da el 15 a las 00:00 de Bogota', () => {
  assert.equal(proximaCorrida('0 0 * * *', Z('2026-12-15T04:30:00Z')), Z('2026-12-15T05:00:00Z'));
});

test('cron: cruza el ano', () => {
  assert.equal(sig('30 23 31 12 *', B('2026-12-31T23:30')), '2027-12-31T23:30-05:00');
  assert.equal(sig('0 0 * * *', B('2026-12-31T23:59')), '2027-01-01T00:00-05:00');
  assert.equal(sig('0 0 1 1 *', B('2026-06-01T00:00')), '2027-01-01T00:00-05:00');
});

test('cron: 0 0 29 2 * desde 2026 da el 29 de febrero de 2028', () => {
  assert.equal(sig('0 0 29 2 *', B('2026-12-18T00:00')), '2028-02-29T00:00-05:00');
});

test('cron: 0 0 31 2 * no coincide nunca y da null', () => {
  assert.equal(proximaCorrida('0 0 31 2 *', B('2026-12-18T00:00')), null);
});

test('cron: una expresion invalida da null', () => {
  for (const e of ['60 * * * *', '* * * *', '*/0 * * * *', '5-1 * * * *', 'MON * * * *', '@daily']) {
    assert.equal(proximaCorrida(e, B('2026-12-18T00:00')), null, e);
  }
});

test('cron: las dos expresiones reales del proyecto dan su proxima corrida', () => {
  assert.equal(sig('45 6 * * *', B('2026-12-18T06:45')), '2026-12-19T06:45-05:00');
  assert.equal(sig('0 7 * * 1-5', B('2026-12-18T07:00')), '2026-12-21T07:00-05:00');
  assert.equal(sig('0 7 * * 1-5', B('2026-12-21T06:00')), '2026-12-21T07:00-05:00');
});

test('cron: el instante de partida no valido da null', () => {
  for (const d of [NaN, Infinity, '1', undefined, null]) assert.equal(proximaCorrida('* * * * *', d), null);
});

test('cron: 0 0 29 2 * desde 2096-03-01 da 2104-02-29 (2100 no es bisiesto: el horizonte de 8 anios llega al siguiente 29 de febrero)', () => {
  assert.equal(sig('0 0 29 2 *', B('2096-03-01T00:00')), '2104-02-29T00:00-05:00');
  assert.equal(proximaCorrida('0 0 29 2 *', B('2096-03-01T00:00')), B('2104-02-29T00:00'));
});

test('cron: un campo que EMPIEZA con * es comodin (Vixie-cron), tambien con paso: */2 no cuenta como restringido', () => {
  for (const expr of ['0 0 */2 * *', '0 0 * * */2', '0 0 */2 * */2']) {
    const r = parsearCron(expr);
    assert.equal(r.ok, true, expr);
    const [, , dia, , semana] = expr.split(' ');
    assert.equal(r.valor.diaRestringido, !dia.startsWith('*'), `${expr} dia`);
    assert.equal(r.valor.semanaRestringida, !semana.startsWith('*'), `${expr} semana`);
  }
  const r = parsearCron('0 0 1-31/2 * 1-5');
  assert.deepEqual([r.valor.diaRestringido, r.valor.semanaRestringida], [true, true], 'un rango que no empieza con * si restringe');
});

test('cron: 0 0 */2 * 1 exige AND (dia impar Y lunes), no OR', () => {
  // 2027-01-15 es viernes. Con OR saldria el domingo 17 (impar); con AND, el lunes 18 es par y el siguiente lunes impar es el 25.
  assert.equal(sig('0 0 */2 * 1', B('2027-01-15T10:00')), '2027-01-25T00:00-05:00');
});

test('cron: 0 0 15 * */2 exige AND (dia 15 Y domingo/martes/jueves/sabado), no OR', () => {
  // */2 en la semana es 0,2,4,6. Con OR saldria el sabado 2 de enero de 2027; con AND, el primer 15 que cae en esos dias:
  // 15-ene viernes, 15-feb lunes, 15-mar lunes, 15-abr jueves.
  assert.equal(sig('0 0 15 * */2', B('2027-01-01T00:00')), '2027-04-15T00:00-05:00');
});

test('cron: con ambos campos restringidos sin comodin sigue siendo OR', () => {
  assert.equal(sig('0 0 1-31/2 * 1', B('2027-01-15T10:00')), '2027-01-17T00:00-05:00');
});
