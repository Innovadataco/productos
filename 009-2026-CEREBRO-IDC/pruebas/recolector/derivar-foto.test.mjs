import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoGeneral, mezclarEventos } from '../../recolector/derivar.mjs';
import { MINUTO_MS, HORA_MS, DIA_MS, SYNC_ATENCION_MS, MAXIMO_EVENTOS_FOTO } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const sano = { estado: 'SANO', arriba: 4, total: 4 };
const degradado = { estado: 'DEGRADADO', arriba: 3, total: 4 };
const caido = { estado: 'CAIDO', arriba: 0, total: 4 };
const g = (produccion, masViejoSinSubirMs) => estadoGeneral({ produccion, masViejoSinSubirMs, ahoraMs: AHORA });
const hace = (ms) => AHORA - ms;

test('estado general: FALLA si Produccion esta CAIDO, sin importar ODIN', () => {
  assert.equal(g(caido, null), 'FALLA');
  assert.equal(g(caido, hace(5 * HORA_MS)), 'FALLA');
});

test('estado general: ATENCION si Produccion esta DEGRADADO, aunque ODIN no tenga nada sin subir', () => {
  assert.equal(g(degradado, null), 'ATENCION');
  assert.equal(g(degradado, hace(MINUTO_MS)), 'ATENCION');
});

test('estado general: NOMINAL con Produccion SANO y nada sin subir', () => {
  assert.equal(g(sano, null), 'NOMINAL');
});

test('estado general: el caso de la primera foto real (ultimo push 19:08, commits sin subir 20:46 y 20:51, son las 21:00) es NOMINAL', () => {
  const ahora = Date.parse('2026-12-14T02:00:00Z');
  const hm = (h, m) => Date.parse(`2026-12-14T${String(h + 5 - 24).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  const masViejo = Math.min(hm(20, 46), hm(20, 51));
  assert.equal(estadoGeneral({ produccion: sano, masViejoSinSubirMs: masViejo, ahoraMs: ahora }), 'NOMINAL');
  assert.equal(ahora - hm(19, 8) > SYNC_ATENCION_MS, true, 'la ultima sync ya pasaba de 70 min: el error de antes');
});

test('estado general: el borde es MAS de 70 minutos del commit sin subir mas viejo (70 exactos es NOMINAL, 71 es ATENCION)', () => {
  assert.equal(g(sano, hace(SYNC_ATENCION_MS)), 'NOMINAL');
  assert.equal(g(sano, hace(SYNC_ATENCION_MS + 1)), 'ATENCION');
  assert.equal(g(sano, hace(71 * MINUTO_MS)), 'ATENCION');
  assert.equal(g(sano, hace(70 * MINUTO_MS)), 'NOMINAL');
  assert.equal(g(sano, hace(MINUTO_MS)), 'NOMINAL');
});

test('estado general: sin nada sin subir (null) nunca es ATENCION por ODIN, aunque haga dias que no hay push', () => {
  assert.equal(g(sano, null), 'NOMINAL');
});

test('estado general: un commit de hora futura (reloj desfasado) cuenta como edad 0: NOMINAL', () => {
  assert.equal(g(sano, AHORA + 5 * HORA_MS), 'NOMINAL');
  assert.equal(g(sano, AHORA + 1), 'NOMINAL');
});

test('estado general: un atraso sin tope (valor 0, miles de commits sin subir) es ATENCION', () => {
  assert.equal(g(sano, 0), 'ATENCION');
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
  assert.deepEqual({ ...r[0] }, { tipo: 'ODIN_SYNC', ms: AHORA - 2 * MINUTO_MS, de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null });
  assert.deepEqual({ ...r[2] }, { tipo: 'MENSAJE', ms: AHORA - 5 * MINUTO_MS, de: 'lider', para: 'fabrica_pi', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null });
  assert.deepEqual({ ...r[4] }, { tipo: 'CIERRE', ms: AHORA - 9 * MINUTO_MS, de: null, para: 'lider', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null });
  assert.ok(Object.isFrozen(r));
});

test('eventos: solo las ultimas 24 horas (24 h justas si, 24 h y 1 ms no) y nada del futuro', () => {
  const r = mezcla({ bandeja: [msg(AHORA - DIA_MS), msg(AHORA - DIA_MS - 1), msg(AHORA + 1), msg(AHORA)] });
  assert.deepEqual(r.map((e) => e.ms), [AHORA, AHORA - DIA_MS]);
});

test('eventos: a lo sumo 200, los mas nuevos', () => {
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
