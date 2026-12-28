// @ts-check
/**
 * monitor-5 · candado de los alias de las cajas de tarea programada. El recolector solo publica los nombres de `NOMBRES_PROGRAMADAS`
 * (cualquier otro sale «tarea n»), así que un alias de `TAREAS_MONITOR` fuera de esa lista nunca cruzaría en producción: la caja diría
 * siempre «sin dato». La prueba arma `programadas` con el recolector real (`derivarProgramadas`) y exige OK / FALLA, no «sin dato».
 * Datos inventados.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAREAS_MONITOR, estadoTarea } from '../../sitio/app/tareas-monitor.mjs';
import { NOMBRES_PROGRAMADAS } from '../../sitio/esquema/herramientas.mjs';
import { derivarProgramadas } from '../../recolector/monitor-programadas.mjs';
import { validarProgramada } from '../../sitio/esquema/validar-monitor.mjs';

/** 2026-12-17 10:00 en Bogotá. */
const AHORA = Date.parse('2026-12-17T15:00:00Z');
const ULTIMA_APP = '2026-12-17T07:03:00-05:00';

const alias = Object.entries(TAREAS_MONITOR).flatMap(([id, lista]) => lista.map((nombre) => ({ id, nombre })));

test('cada alias de TAREAS_MONITOR es uno de los nombres que el recolector puede publicar (NOMBRES_PROGRAMADAS)', () => {
  assert.ok(alias.length > 0);
  for (const { id, nombre } of alias) assert.ok(NOMBRES_PROGRAMADAS.includes(nombre), `${id}: «${nombre}» no está en NOMBRES_PROGRAMADAS`);
});

test('con `programadas` armado por el recolector real, la caja de cada tarea sale OK con su hora, no «sin dato»', () => {
  for (const { id, nombre } of alias) {
    const publicadas = derivarProgramadas({ app: [{ displayName: nombre, cronExpression: '3 7 * * 1-5', enabled: true, lastRunAt: ULTIMA_APP }], launchd: { filas: [], estados: null } }, AHORA);
    assert.ok(publicadas !== null && publicadas.length === 1, id);
    assert.equal(publicadas[0].nombre, nombre, `${id}: el recolector conservó el nombre`);
    const e = estadoTarea(id, publicadas);
    assert.deepEqual([e.estado, e.hora, e.fecha], ['OK', '07:03', '2026-12-17'], id);
  }
});

test('con la fila publicada en FALLO, la caja de cada tarea sale FALLA (no «sin dato»)', () => {
  for (const { id, nombre } of alias) {
    const [fila] = derivarProgramadas({ app: [{ displayName: nombre, cronExpression: '3 7 * * 1-5', enabled: true, lastRunAt: ULTIMA_APP }], launchd: { filas: [], estados: null } }, AHORA) ?? [];
    const enFallo = { ...fila, estado: 'FALLO' };
    assert.equal(validarProgramada(enFallo).ok, true, 'FALLO es un estado válido del contrato');
    assert.equal(estadoTarea(id, [enFallo]).estado, 'FALLA', id);
  }
});

test('un nombre fuera de la lista blanca sale «tarea n» del recolector y no cruza con ninguna caja', () => {
  const publicadas = derivarProgramadas({ app: [{ displayName: 'Auditoría de ejemplo', cronExpression: '3 7 * * 1-5', enabled: true, lastRunAt: ULTIMA_APP }], launchd: { filas: [], estados: null } }, AHORA);
  assert.deepEqual(publicadas?.map((p) => p.nombre), ['tarea 1']);
  for (const { id } of alias) assert.equal(estadoTarea(id, publicadas).estado, 'SIN_DATO', id);
});
