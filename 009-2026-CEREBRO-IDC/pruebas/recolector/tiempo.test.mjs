import test from 'node:test';
import assert from 'node:assert/strict';
import { horaBogota, generada, inicioDiaBogota, instanteBogota, paredBogota } from '../../recolector/tiempo.mjs';

const Z = (s) => Date.parse(s);

test('tiempo: 03:30Z es 22:30 del dia anterior en Bogota', () => {
  assert.equal(horaBogota(Z('2026-12-14T03:30:00Z')), '22:30');
});

test('tiempo: bordes de la hora (05:00Z es 00:00, 04:59Z es 23:59)', () => {
  assert.equal(horaBogota(Z('2026-12-14T05:00:00Z')), '00:00');
  assert.equal(horaBogota(Z('2026-12-14T04:59:59Z')), '23:59');
  assert.equal(horaBogota(Z('2026-12-14T17:05:00Z')), '12:05');
});

test('tiempo: horaBogota rellena con ceros y descarta los segundos', () => {
  assert.equal(horaBogota(Z('2026-12-14T05:07:59Z')), '00:07');
});

test('tiempo: generada usa el formato AAAA-MM-DDTHH:MM-05:00 con la fecha de Bogota', () => {
  assert.equal(generada(Z('2026-12-14T03:30:00Z')), '2026-12-13T22:30-05:00');
  assert.equal(generada(Z('2026-12-14T05:00:00Z')), '2026-12-14T00:00-05:00');
  assert.match(generada(Z('2026-01-02T15:04:05Z')), /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}-05:00$/);
});

test('tiempo: generada cruza el ano con la fecha de Bogota', () => {
  assert.equal(generada(Z('2027-01-01T04:59:00Z')), '2026-12-31T23:59-05:00');
});

test('tiempo: inicioDiaBogota es 00:00 de Bogota (05:00Z) del dia de Bogota', () => {
  assert.equal(inicioDiaBogota(Z('2026-12-14T03:30:00Z')), Z('2026-12-13T05:00:00Z'));
  assert.equal(inicioDiaBogota(Z('2026-12-14T05:00:00Z')), Z('2026-12-14T05:00:00Z'));
  assert.equal(inicioDiaBogota(Z('2026-12-14T04:59:59Z')), Z('2026-12-13T05:00:00Z'));
  assert.equal(inicioDiaBogota(Z('2026-12-14T23:00:00Z')), Z('2026-12-14T05:00:00Z'));
});

test('tiempo: no depende de la zona horaria del proceso', async () => {
  const { execFileSync } = await import('node:child_process');
  const codigo = "import('./recolector/tiempo.mjs').then(m=>process.stdout.write(m.horaBogota(Date.parse('2026-12-14T03:30:00Z'))))";
  for (const tz of ['UTC', 'Asia/Tokyo', 'America/Bogota']) {
    const salida = execFileSync(process.execPath, ['-e', codigo], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
    assert.equal(salida.trim(), '22:30', tz);
  }
});

test('tiempo: entradas no finitas lanzan RangeError controlado', () => {
  assert.throws(() => horaBogota(NaN), RangeError);
  assert.throws(() => generada(Infinity), RangeError);
  assert.throws(() => inicioDiaBogota(undefined), RangeError);
});

test('tiempo: instanteBogota convierte la hora de pared de Bogota a ms UTC', () => {
  assert.equal(instanteBogota({ anio: 2026, mes: 12, dia: 14, hora: 0, minuto: 0 }), Z('2026-12-14T05:00:00Z'));
  assert.equal(instanteBogota({ anio: 2026, mes: 12, dia: 31, hora: 23, minuto: 59 }), Z('2027-01-01T04:59:00Z'));
});

test('tiempo: paredBogota descompone el instante en hora de Bogota con dia de la semana', () => {
  assert.deepEqual(paredBogota(Z('2026-12-14T04:30:00Z')), { anio: 2026, mes: 12, dia: 13, hora: 23, minuto: 30, semana: 0 });
  assert.deepEqual(paredBogota(Z('2026-12-18T12:04:59Z')), { anio: 2026, mes: 12, dia: 18, hora: 7, minuto: 4, semana: 5 });
});

test('tiempo: paredBogota e instanteBogota son inversas al minuto', () => {
  const ms = Z('2027-03-05T17:41:00Z');
  assert.equal(instanteBogota(paredBogota(ms)), ms);
});
