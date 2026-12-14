import test from 'node:test';
import assert from 'node:assert/strict';
import { produccion, transicionesVigia } from '../../recolector/derivar.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const NINGUNO = { pi: false, bi: false, piweb: false, inversiones: false };
const v = (pi, bi = 0, piweb = 0, inversiones = 0) => ({ pi, bi, piweb, inversiones });
const resumen = (r) => r.eventos.map((e) => `${e.tipo}:${e.producto}`);

test('produccion: SANO si responden los cuatro (0 o 1), CAIDO si ninguno, DEGRADADO en otro caso', () => {
  assert.deepEqual({ ...produccion(v(0, 0, 0, 0)) }, { estado: 'SANO', arriba: 4, total: 4 });
  assert.deepEqual({ ...produccion(v(1, 1, 0, 1)) }, { estado: 'SANO', arriba: 4, total: 4 });
  assert.deepEqual({ ...produccion(v(2, 5, 9, 100)) }, { estado: 'CAIDO', arriba: 0, total: 4 });
  assert.deepEqual({ ...produccion(v(0, 2, 0, 0)) }, { estado: 'DEGRADADO', arriba: 3, total: 4 });
  assert.deepEqual({ ...produccion(v(2, 2, 2, 0)) }, { estado: 'DEGRADADO', arriba: 1, total: 4 });
});

test('produccion: el borde es 1 (responde) y 2 (no responde)', () => {
  assert.equal(produccion(v(1, 1, 1, 1)).arriba, 4);
  assert.equal(produccion(v(2, 1, 1, 1)).arriba, 3);
});

test('produccion: siempre coherente (arriba <= total y estado segun arriba y total) en toda la matriz', () => {
  const valores = [0, 1, 2, 3, 99, 999];
  for (const a of valores) for (const b of valores) for (const c of valores) for (const e of valores) {
    const p = produccion(v(a, b, c, e));
    assert.ok(p.arriba <= p.total);
    assert.ok(p.total >= 1 && p.total <= 9 && p.arriba >= 0 && p.arriba <= 9);
    const esperado = p.arriba === p.total ? 'SANO' : p.arriba === 0 ? 'CAIDO' : 'DEGRADADO';
    assert.equal(p.estado, esperado);
  }
});

test('transiciones: CAIDA al llegar a 2 (no con 1)', () => {
  assert.deepEqual(resumen(transicionesVigia({ caidoPrevio: NINGUNO, vigia: v(1, 1, 1, 1), ahoraMs: AHORA })), []);
  const r = transicionesVigia({ caidoPrevio: NINGUNO, vigia: v(0, 2, 0, 0), ahoraMs: AHORA });
  assert.deepEqual(resumen(r), ['CAIDA:bi']);
  assert.equal(r.caido.bi, true);
  assert.equal(r.caido.pi, false);
});

test('transiciones: RECUPERA al volver a 0 despues de haber llegado a 2', () => {
  const caido = { ...NINGUNO, piweb: true };
  const r = transicionesVigia({ caidoPrevio: caido, vigia: v(0, 0, 0, 0), ahoraMs: AHORA });
  assert.deepEqual(resumen(r), ['RECUPERA:piweb']);
  assert.equal(r.caido.piweb, false);
});

test('transiciones: un 1 despues de 2 no recupera, y sigue caido', () => {
  const caido = { ...NINGUNO, pi: true };
  const r = transicionesVigia({ caidoPrevio: caido, vigia: v(1), ahoraMs: AHORA });
  assert.deepEqual(resumen(r), []);
  assert.equal(r.caido.pi, true);
  const luego = transicionesVigia({ caidoPrevio: r.caido, vigia: v(0), ahoraMs: AHORA + 900_000 });
  assert.deepEqual(resumen(luego), ['RECUPERA:pi']);
});

test('transiciones: seguir en 2 o mas no repite la CAIDA, y un 0 sin caida previa no recupera', () => {
  const caido = { ...NINGUNO, inversiones: true };
  assert.deepEqual(resumen(transicionesVigia({ caidoPrevio: caido, vigia: v(0, 0, 0, 7), ahoraMs: AHORA })), []);
  assert.deepEqual(resumen(transicionesVigia({ caidoPrevio: NINGUNO, vigia: v(0), ahoraMs: AHORA })), []);
});

test('transiciones: la primera corrida que ya ve 2 o mas emite CAIDA', () => {
  const r = transicionesVigia({ caidoPrevio: NINGUNO, vigia: v(3, 0, 0, 2), ahoraMs: AHORA });
  assert.deepEqual(resumen(r), ['CAIDA:pi', 'CAIDA:inversiones']);
});

test('transiciones: los productos son independientes entre si', () => {
  const caido = { ...NINGUNO, pi: true, bi: true };
  const r = transicionesVigia({ caidoPrevio: caido, vigia: v(0, 5, 2, 0), ahoraMs: AHORA });
  assert.deepEqual(resumen(r), ['RECUPERA:pi', 'CAIDA:piweb']);
  assert.deepEqual({ ...r.caido }, { pi: false, bi: true, piweb: true, inversiones: false });
});

test('transiciones: el evento cumple el esquema condicional de CAIDA y RECUPERA', () => {
  const r = transicionesVigia({ caidoPrevio: { ...NINGUNO, bi: true }, vigia: v(2, 0), ahoraMs: AHORA });
  for (const e of r.eventos) {
    assert.equal(e.ms, AHORA);
    assert.equal(e.de, null);
    assert.equal(e.para, 'produccion');
    assert.equal(e.repo, null);
    assert.equal(e.cantidad, null);
    assert.ok(['pi', 'bi', 'piweb', 'inversiones'].includes(e.producto));
  }
  assert.ok(Object.isFrozen(r));
});
