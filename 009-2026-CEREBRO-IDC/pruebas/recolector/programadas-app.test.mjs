// Fuente de tareas programadas de la app: solo 4 campos, lectura segura y tope. Datos inventados, armados en tiempo de ejecucion.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { leerTareasApp } from '../../recolector/fuente-programadas-app.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const FALLA = { ok: false, codigo: 'FUENTE' };
const MIB = 1024 * 1024;
const tarea = (extra = {}) => ({ displayName: 'Tarea inventada', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: '2026-12-17T12:03:00.000Z', ...extra });
const poner = (d, objeto) => {
  const archivo = path.join(d, 'tareas.json');
  fs.writeFileSync(archivo, typeof objeto === 'string' ? objeto : JSON.stringify(objeto));
  return archivo;
};
const leer = (d, objeto) => leerTareasApp({ archivo: poner(d, objeto) });

test('solo pasan displayName, cronExpression, enabled y lastRunAt: ningun valor de los demas campos sale', async () => {
  await conTemporal(async (d) => {
    const secretos = ['id-' + Math.random().toString(36).slice(2), '/Users/' + Math.random().toString(36).slice(2) + '/x.md', '/srv/' + Math.random().toString(36).slice(2), 'sesion-' + Math.random().toString(36).slice(2), 'creada-' + Math.random().toString(36).slice(2), 'prog-' + Math.random().toString(36).slice(2)];
    const [id, filePath, cwd, notifySessionId, createdAt, lastScheduledFor] = secretos;
    const r = await leer(d, { scheduledTasks: [tarea({ id, filePath, cwd, notifySessionId, createdAt, lastScheduledFor, prompt: 'p' })] });
    assert.equal(r.ok, true);
    const texto = JSON.stringify(r);
    for (const s of secretos) assert.equal(texto.includes(s), false, s);
    assert.deepEqual(Object.keys(r.valor[0]).sort(), ['cronExpression', 'displayName', 'enabled', 'lastRunAt']);
    assert.deepEqual(r.valor, [{ displayName: 'Tarea inventada', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: '2026-12-17T12:03:00.000Z' }]);
    assert.equal(Object.isFrozen(r.valor[0]), true);
  });
});

test('enabled es true solo con true; lastRunAt invalido, sin zona o de otro tipo da null', async () => {
  await conTemporal(async (d) => {
    const r = await leer(d, { scheduledTasks: [
      tarea({ enabled: 'true' }), tarea({ enabled: 1 }), tarea({ enabled: false }), tarea(),
      tarea({ lastRunAt: 'ayer' }), tarea({ lastRunAt: 12345 }), tarea({ lastRunAt: '2026-12-17T07:03:00' }), tarea({ lastRunAt: null }), tarea({ lastRunAt: '2026-12-17T07:03:00-05:00' }),
    ] });
    assert.deepEqual(r.valor.map((t) => t.enabled), [false, false, false, true, true, true, true, true, true]);
    assert.deepEqual(r.valor.map((t) => t.lastRunAt), ['2026-12-17T12:03:00.000Z', '2026-12-17T12:03:00.000Z', '2026-12-17T12:03:00.000Z', '2026-12-17T12:03:00.000Z', null, null, null, null, '2026-12-17T07:03:00-05:00']);
  });
});

test('una tarea sin displayName o sin cronExpression de texto se omite', async () => {
  await conTemporal(async (d) => {
    const r = await leer(d, { scheduledTasks: [tarea(), tarea({ displayName: '' }), tarea({ displayName: 5 }), tarea({ cronExpression: undefined }), tarea({ cronExpression: 7 }), null, 'x', [], tarea({ displayName: 'Otra' })] });
    assert.deepEqual(r.valor.map((t) => t.displayName), ['Tarea inventada', 'Otra']);
  });
});

test('mas de 100 tareas: corta en las primeras 100', async () => {
  await conTemporal(async (d) => {
    const r = await leer(d, { scheduledTasks: Array.from({ length: 150 }, (_, i) => tarea({ displayName: `t${i}` })) });
    assert.equal(r.valor.length, 100);
    assert.equal(r.valor[99].displayName, 't99');
  });
});

test('sin tareas: lista vacia', async () => {
  await conTemporal(async (d) => assert.deepEqual((await leer(d, { scheduledTasks: [] })).valor, []));
});

test('JSON roto, sin scheduledTasks o con scheduledTasks que no es lista: FUENTE sin texto de la excepcion', async () => {
  await conTemporal(async (d) => {
    for (const malo of ['{"scheduledTasks": [', '', 'null', '[]', '{}', '{"scheduledTasks": {}}', '{"scheduledTasks": "x"}']) assert.deepEqual(await leer(d, malo), FALLA, malo);
    assert.equal(JSON.stringify(await leer(d, '{"secreto-inventado": [')).includes('secreto'), false);
  });
});

test('ausente, ruta relativa o no texto: FUENTE', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual(await leerTareasApp({ archivo: path.join(d, 'no-existe.json') }), FALLA);
    assert.deepEqual(await leerTareasApp({ archivo: 'relativa.json' }), FALLA);
    assert.deepEqual(await leerTareasApp({}), FALLA);
    assert.deepEqual(await leerTareasApp(), FALLA);
  });
});

test('enlace simbolico, carpeta y FIFO: FUENTE sin colgarse', async () => {
  await conTemporal(async (d) => {
    const real = poner(d, { scheduledTasks: [tarea()] });
    const enlace = path.join(d, 'enlace.json');
    fs.symlinkSync(real, enlace);
    assert.deepEqual(await leerTareasApp({ archivo: enlace }), FALLA);
    assert.deepEqual(await leerTareasApp({ archivo: d }), FALLA);
    const fifo = path.join(d, 'fifo.json');
    execFileSync('mkfifo', [fifo]);
    assert.deepEqual(await leerTareasApp({ archivo: fifo }), FALLA);
  });
});

test('tope de 1 MiB: justo en el tope pasa; un byte mas da FUENTE', async () => {
  await conTemporal(async (d) => {
    const base = JSON.stringify({ scheduledTasks: [tarea()] });
    const relleno = (n) => base + ' '.repeat(n - Buffer.byteLength(base));
    assert.equal((await leer(d, relleno(MIB))).ok, true);
    assert.deepEqual(await leer(d, relleno(MIB + 1)), FALLA);
  });
});
