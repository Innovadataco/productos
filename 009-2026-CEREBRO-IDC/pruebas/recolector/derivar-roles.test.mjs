import test from 'node:test';
import assert from 'node:assert/strict';
import { estadoRol, estadosRoles } from '../../recolector/derivar.mjs';
import { ROLES } from '../../recolector/constantes.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const S = 1000;
const hace = (seg) => AHORA - seg * S;

test('derivar: bordes de estado por antiguedad (119 s, 120 s, 3600 s, 3601 s)', () => {
  assert.equal(estadoRol(hace(0), AHORA), 'TRABAJANDO');
  assert.equal(estadoRol(hace(119), AHORA), 'TRABAJANDO');
  assert.equal(estadoRol(hace(120), AHORA), 'ACTIVO');
  assert.equal(estadoRol(hace(3600), AHORA), 'ACTIVO');
  assert.equal(estadoRol(hace(3601), AHORA), 'EN_PAUSA');
});

test('derivar: bordes finos en milisegundos', () => {
  assert.equal(estadoRol(AHORA - 119_999, AHORA), 'TRABAJANDO');
  assert.equal(estadoRol(AHORA - 120_000, AHORA), 'ACTIVO');
  assert.equal(estadoRol(AHORA - 3_600_000, AHORA), 'ACTIVO');
  assert.equal(estadoRol(AHORA - 3_600_001, AHORA), 'EN_PAUSA');
});

test('derivar: sin actividad es EN_PAUSA y una hora futura cuenta como actual', () => {
  assert.equal(estadoRol(null, AHORA), 'EN_PAUSA');
  assert.equal(estadoRol(undefined, AHORA), 'EN_PAUSA');
  assert.equal(estadoRol(AHORA + MINUTO_MS, AHORA), 'TRABAJANDO');
});

const abierto = (de, para = 'lider') => ({ de, para, clave: `${de}|${para}` });

test('derivar: estadosRoles trae exactamente los 8 roles, en el orden de la lista cerrada', () => {
  const r = estadosRoles({ actividad: {}, abiertos: [], ahoraMs: AHORA });
  assert.deepEqual(Object.keys(r), [...ROLES]);
  assert.ok(Object.isFrozen(r));
});

test('derivar: los roles con sesion salen por actividad y los demas EN_PAUSA', () => {
  const r = estadosRoles({
    actividad: { lider: hace(30), fabrica_pi: hace(600), desarrollo_inv: hace(4000) },
    abiertos: [], ahoraMs: AHORA,
  });
  assert.equal(r.lider, 'TRABAJANDO');
  assert.equal(r.fabrica_pi, 'ACTIVO');
  assert.equal(r.desarrollo_inv, 'EN_PAUSA');
  assert.equal(r.desarrollo_pi, 'EN_PAUSA');
  assert.equal(r.fabrica_cerebro, 'EN_PAUSA');
});

test('derivar: un item abierto enviado por el rol lo pasa a ESPERANDO si no esta TRABAJANDO', () => {
  const r = estadosRoles({
    actividad: { fabrica_pi: hace(600), desarrollo_pi: hace(10), fabrica_inv: hace(9999) },
    abiertos: [abierto('fabrica_pi'), abierto('desarrollo_pi'), abierto('fabrica_inv'), abierto('desarrollo_inv')],
    ahoraMs: AHORA,
  });
  assert.equal(r.fabrica_pi, 'ESPERANDO');
  assert.equal(r.desarrollo_pi, 'TRABAJANDO');
  assert.equal(r.fabrica_inv, 'ESPERANDO');
  assert.equal(r.desarrollo_inv, 'ESPERANDO');
});

test('derivar: un item recibido, de origen desconocido o "Para Y" no pone a nadie en ESPERANDO', () => {
  const r = estadosRoles({
    actividad: { lider: hace(600) },
    abiertos: [abierto(null, 'lider'), abierto('fabrica_pi', 'lider'), abierto('fabrica_pi', null)],
    ahoraMs: AHORA,
  });
  assert.equal(r.lider, 'ACTIVO');
  assert.equal(r.fabrica_pi, 'ESPERANDO');
  assert.equal(r.fabrica_inv, 'EN_PAUSA');
});

test('derivar (criterio 3): CEO IDC es ESPERANDO con un item abierto enviado por el, y SIN_DATO si no', () => {
  const con = estadosRoles({ actividad: {}, abiertos: [abierto('ceo_idc')], ahoraMs: AHORA });
  const sin = estadosRoles({ actividad: {}, abiertos: [abierto('lider', 'ceo_idc')], ahoraMs: AHORA });
  assert.equal(con.ceo_idc, 'ESPERANDO');
  assert.equal(sin.ceo_idc, 'SIN_DATO');
});

test('derivar: la actividad del CEO IDC en el Mac se ignora (su estado sale solo de la BANDEJA)', () => {
  const r = estadosRoles({ actividad: { ceo_idc: hace(1) }, abiertos: [], ahoraMs: AHORA });
  assert.equal(r.ceo_idc, 'SIN_DATO');
});

test('derivar: solo salen valores de la lista estado_rol', () => {
  const permitidos = new Set(['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA', 'SIN_DATO']);
  const r = estadosRoles({ actividad: { lider: hace(5), fabrica_pi: hace(500) }, abiertos: [abierto('lider'), abierto('ceo_idc')], ahoraMs: AHORA });
  for (const v of Object.values(r)) assert.ok(permitidos.has(v), v);
});

test('derivar: entradas ausentes no lanzan y dan todo EN_PAUSA salvo CEO IDC', () => {
  const r = estadosRoles({ ahoraMs: AHORA });
  assert.equal(r.ceo_idc, 'SIN_DATO');
  assert.equal(r.lider, 'EN_PAUSA');
});
