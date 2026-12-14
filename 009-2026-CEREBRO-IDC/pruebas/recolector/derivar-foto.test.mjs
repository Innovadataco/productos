import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoGeneral, mezclarEventos } from '../../recolector/derivar.mjs';
import { MINUTO_MS, HORA_MS, DIA_MS, SYNC_ATENCION_MS, MAXIMO_EVENTOS_FOTO } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const sano = { estado: 'SANO', arriba: 4, total: 4 };
const degradado = { estado: 'DEGRADADO', arriba: 3, total: 4 };
const caido = { estado: 'CAIDO', arriba: 0, total: 4 };
const g = (produccion, sincronizado, ultimaSyncMs) => estadoGeneral({ produccion, sincronizado, ultimaSyncMs, ahoraMs: AHORA });

test('estado general: FALLA si Produccion esta CAIDO, sin importar ODIN', () => {
  assert.equal(g(caido, true, AHORA), 'FALLA');
  assert.equal(g(caido, false, null), 'FALLA');
});

test('estado general: ATENCION si Produccion esta DEGRADADO', () => {
  assert.equal(g(degradado, true, AHORA), 'ATENCION');
});

test('estado general: NOMINAL con Produccion SANO y ODIN sincronizado (aunque su ultima sync sea vieja)', () => {
  assert.equal(g(sano, true, AHORA - DIA_MS), 'NOMINAL');
  assert.equal(g(sano, true, null), 'NOMINAL');
});

test('estado general: sin sincronizar, el borde es mas de 70 minutos desde la ultima sync', () => {
  assert.equal(g(sano, false, AHORA - SYNC_ATENCION_MS), 'NOMINAL');
  assert.equal(g(sano, false, AHORA - SYNC_ATENCION_MS - 1), 'ATENCION');
  assert.equal(g(sano, false, AHORA - MINUTO_MS), 'NOMINAL');
});

test('estado general: sin sincronizar y sin ninguna sync es ATENCION', () => {
  assert.equal(g(sano, false, null), 'ATENCION');
});

const msg = (ms, tipo = 'MENSAJE', de = 'lider', para = 'fabrica_pi') => ({ tipo, de, para, ms });
const sync = (ms) => ms;
const commit = (ms) => ({ tipo: 'COMMIT', ms, de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 2 });
const caida = (ms) => ({ tipo: 'CAIDA', ms, de: null, para: 'produccion', repo: null, producto: 'bi', cantidad: null });
const mezcla = (entrada) => mezclarEventos({ bandeja: [], syncs: [], estado: [], ahoraMs: AHORA, ...entrada });

test('eventos: se unen MENSAJE, CIERRE, ODIN_SYNC y los del estado, completos y del mas nuevo al mas viejo', () => {
  const r = mezcla({
    bandeja: [msg(AHORA - 5 * MINUTO_MS), msg(AHORA - 9 * MINUTO_MS, 'CIERRE', null, 'lider')],
    syncs: [sync(AHORA - 2 * MINUTO_MS)],
    estado: [commit(AHORA - 7 * MINUTO_MS), caida(AHORA - 3 * MINUTO_MS)],
  });
  assert.deepEqual(r.map((e) => e.tipo), ['ODIN_SYNC', 'CAIDA', 'MENSAJE', 'COMMIT', 'CIERRE']);
  assert.deepEqual({ ...r[0] }, { tipo: 'ODIN_SYNC', ms: AHORA - 2 * MINUTO_MS, de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null });
  assert.deepEqual({ ...r[2] }, { tipo: 'MENSAJE', ms: AHORA - 5 * MINUTO_MS, de: 'lider', para: 'fabrica_pi', repo: null, producto: null, cantidad: null });
  assert.deepEqual({ ...r[4] }, { tipo: 'CIERRE', ms: AHORA - 9 * MINUTO_MS, de: null, para: 'lider', repo: null, producto: null, cantidad: null });
  assert.ok(Object.isFrozen(r));
});

test('eventos: solo las ultimas 24 horas (24 h justas si, 24 h y 1 ms no) y nada del futuro', () => {
  const r = mezcla({ bandeja: [msg(AHORA - DIA_MS), msg(AHORA - DIA_MS - 1), msg(AHORA + 1), msg(AHORA)] });
  assert.deepEqual(r.map((e) => e.ms), [AHORA, AHORA - DIA_MS]);
});

test('eventos: a lo sumo 50, los mas nuevos', () => {
  const muchos = Array.from({ length: MAXIMO_EVENTOS_FOTO + 10 }, (_, i) => msg(AHORA - i * MINUTO_MS));
  const r = mezcla({ bandeja: muchos });
  assert.equal(r.length, MAXIMO_EVENTOS_FOTO);
  assert.equal(r[0].ms, AHORA);
  assert.equal(r[MAXIMO_EVENTOS_FOTO - 1].ms, AHORA - (MAXIMO_EVENTOS_FOTO - 1) * MINUTO_MS);
});

test('eventos: con la misma hora el orden es estable (bandeja, luego ODIN, luego estado)', () => {
  const r = mezcla({ bandeja: [msg(AHORA)], syncs: [AHORA], estado: [commit(AHORA)] });
  assert.deepEqual(r.map((e) => e.tipo), ['MENSAJE', 'ODIN_SYNC', 'COMMIT']);
});

test('eventos: sin nada da lista vacia y entradas ausentes no lanzan', () => {
  assert.deepEqual([...mezcla({})], []);
  assert.deepEqual([...mezclarEventos({ ahoraMs: AHORA })], []);
  assert.ok(HORA_MS > 0);
});
