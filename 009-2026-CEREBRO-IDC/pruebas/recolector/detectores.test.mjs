import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerSalida, correrDetector, verificarDetectores } from '../../recolector/detectores.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { detectorFalso, pythonFalso } from './apoyo/falsos.mjs';

const BUENA = 'coincidencias: 0 (tokens: 7, especies: 3)';

test('lectura estricta: una sola linea con 0 coincidencias y tokens y especies positivos, salida 0', () => {
  assert.equal(leerSalida(BUENA, 0), true);
  assert.equal(leerSalida(`${BUENA}\n`, 0), true);
  assert.equal(leerSalida('coincidencias: 0 (tokens: 12345, especies: 987)\n', 0), true);
});

test('lectura estricta: N = 1 (o cualquier N distinto de 0) es falla', () => {
  for (const n of ['1', '12', '00', '01', '-0', '0.0', 'cero']) {
    assert.equal(leerSalida(`coincidencias: ${n} (tokens: 7, especies: 3)\n`, 0), false, n);
  }
});

test('lectura estricta: T = 0 o E = 0 (la falla abierta del detector vivo sin carpeta privada) es falla', () => {
  assert.equal(leerSalida('coincidencias: 0 (tokens: 0, especies: 0)\n', 0), false);
  assert.equal(leerSalida('coincidencias: 0 (tokens: 0, especies: 3)\n', 0), false);
  assert.equal(leerSalida('coincidencias: 0 (tokens: 7, especies: 0)\n', 0), false);
  assert.equal(leerSalida('coincidencias: 0 (tokens: 07, especies: 3)\n', 0), false);
});

test('lectura estricta: espacios de mas, sin parentesis, mayusculas, vacia o con basura es falla', () => {
  const malas = [
    '', '\n', ' coincidencias: 0 (tokens: 7, especies: 3)', 'coincidencias: 0 (tokens: 7, especies: 3) ',
    'coincidencias:  0 (tokens: 7, especies: 3)', 'coincidencias: 0 tokens: 7, especies: 3',
    'Coincidencias: 0 (tokens: 7, especies: 3)', 'coincidencias: 0 (tokens: 7 especies: 3)',
    'coincidencias: 0 (tokens: 7, especies: 3)\r\n', 'coincidencias: 0 (tokens: 7, especies: 3)\n\n',
    'coincidencias: 0 (tokens: 7, especies: 3)x', 'x coincidencias: 0 (tokens: 7, especies: 3)',
    'coincidencias: 0 (tokens: 7, especies: 3)\notra linea\n', 'otra linea\ncoincidencias: 0 (tokens: 7, especies: 3)\n',
    `${BUENA}\n${BUENA}\n`, 'coincidencias: 0 (tokens: ７, especies: 3)',
  ];
  for (const m of malas) assert.equal(leerSalida(m, 0), false, JSON.stringify(m));
});

test('lectura estricta: salida distinta de 0, nula o con tipos raros es falla', () => {
  for (const status of [1, 2, 42, -1, null, undefined, '0', NaN]) assert.equal(leerSalida(BUENA, status), false, String(status));
  for (const salida of [undefined, null, 5, {}, Buffer.from(BUENA)]) assert.equal(leerSalida(salida, 0), false);
});

const correr = (d, extra) => correrDetector({ python: path.join(d, 'python-falso'), script: path.join(d, 'vivo.sh'), bytes: Buffer.from('foto'), ...extra });

test('detector: con salida valida devuelve true, y recibe -I, la ruta del script y "-"', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    const script = await detectorFalso({ dir: d, nombre: 'vivo', salida: `${BUENA}\n` });
    assert.equal(await correr(d), true);
    assert.deepEqual(fs.readFileSync(path.join(d, 'args.txt'), 'utf8').trim().split('\n'), ['-I', script, '-']);
  });
});

test('detector: recibe exactamente los bytes de la foto, tambien los que no son texto', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA });
    const todos = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
    assert.equal(await correr(d, { bytes: todos }), true);
    assert.ok(fs.readFileSync(path.join(d, 'recibido-vivo.bin')).equals(todos));
  });
});

test('detector: el resultado es un booleano y no lleva el valor que imprimio', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: 'coincidencias: 3 (tokens: 7, especies: 3) secreto-xyz\n' });
    const r = await correr(d);
    assert.equal(r, false);
    assert.equal(typeof r, 'boolean');
  });
});

test('detector: salida mala, codigo de salida distinto de 0 o salida solo por stderr es falla', async () => {
  const casos = [
    { salida: '', codigo: 0 }, { salida: BUENA, codigo: 2 }, { salida: BUENA, codigo: 1 },
    { salida: '', codigo: 0, stderr: BUENA }, { salida: `${BUENA}\nextra\n`, codigo: 0 },
  ];
  for (const caso of casos) {
    await conTemporal(async (d) => {
      await pythonFalso(d);
      await detectorFalso({ dir: d, nombre: 'vivo', ...caso });
      assert.equal(await correr(d), false, JSON.stringify(caso));
    });
  }
});

test('detector: el stderr se ignora (ruido en stderr con salida buena sigue pasando)', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA, stderr: 'aviso con datos reales inventados\n' });
    assert.equal(await correr(d), true);
  });
});

test('detector: un proceso que no termina se corta por tiempo y da false', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA, dormir: true });
    const t = Date.now();
    assert.equal(await correr(d, { timeoutMs: 237 }), false);
    assert.ok(Date.now() - t < 9 * 1000);
  });
});

test('detector: una salida mas grande que el tope da false', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: `${'x'.repeat(2048)}\n${BUENA}\n` });
    assert.equal(await correr(d, { maxBuffer: 512 }), false);
  });
});

test('detector: script o python inexistentes, relativos o no ejecutables dan false sin lanzar', async () => {
  await conTemporal(async (d) => {
    await pythonFalso(d);
    assert.equal(await correr(d), false);
    await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA });
    assert.equal(await correr(d, { python: path.join(d, 'no-existe') }), false);
    assert.equal(await correr(d, { python: 'python3' }), false);
    assert.equal(await correr(d, { script: 'vivo.sh' }), false);
    assert.equal(await correr(d, { script: path.join(d, 'no-existe.sh') }), false);
    fs.writeFileSync(path.join(d, 'sin-permiso'), '#!/bin/sh\n', { mode: 0o644 });
    assert.equal(await correr(d, { python: path.join(d, 'sin-permiso') }), false);
    assert.equal(await correr(d, { bytes: 'texto' }), false);
  });
});

test('verificarDetectores: pasa solo si pasan los dos, y la falla es DETECTOR y dice cual (vivo o r2f), nunca el valor', async () => {
  await conTemporal(async (d) => {
    const python = await pythonFalso(d);
    const vivo = await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA });
    const r2f = await detectorFalso({ dir: d, nombre: 'r2f', salida: BUENA });
    const bytes = Buffer.from('foto');
    const buena = await verificarDetectores({ bytes, python, vivo, r2f });
    assert.deepEqual({ ...buena }, { ok: true, valor: true });
    const malo = await detectorFalso({ dir: d, nombre: 'r2f', salida: 'coincidencias: 5 (tokens: 7, especies: 3)\n', codigo: 0 });
    assert.deepEqual({ ...(await verificarDetectores({ bytes, python, vivo, r2f: malo })) }, { ok: false, codigo: 'DETECTOR', cual: 'r2f' });
    const malo2 = await detectorFalso({ dir: d, nombre: 'vivo2', salida: 'coincidencias: 0 (tokens: 0, especies: 0)\n' });
    assert.deepEqual({ ...(await verificarDetectores({ bytes, python, vivo: malo2, r2f })) }, { ok: false, codigo: 'DETECTOR', cual: 'vivo' });
    assert.ok(Object.isFrozen(buena));
  });
});

test('verificarDetectores: cada detector recibe los mismos bytes', async () => {
  await conTemporal(async (d) => {
    const python = await pythonFalso(d);
    const vivo = await detectorFalso({ dir: d, nombre: 'vivo', salida: BUENA });
    const r2f = await detectorFalso({ dir: d, nombre: 'r2f', salida: BUENA });
    const bytes = Buffer.from('{"esquema":"cerebro-1"}\n');
    await verificarDetectores({ bytes, python, vivo, r2f });
    assert.ok(fs.readFileSync(path.join(d, 'recibido-vivo.bin')).equals(bytes));
    assert.ok(fs.readFileSync(path.join(d, 'recibido-r2f.bin')).equals(bytes));
  });
});

test('verificarDetectores: si falla el primero no hace falta correr el segundo', async () => {
  await conTemporal(async (d) => {
    const python = await pythonFalso(d);
    const vivo = await detectorFalso({ dir: d, nombre: 'vivo', salida: '' });
    const r2f = await detectorFalso({ dir: d, nombre: 'r2f', salida: BUENA });
    const r = await verificarDetectores({ bytes: Buffer.from('x'), python, vivo, r2f });
    assert.equal(r.ok, false);
    assert.equal(fs.existsSync(path.join(d, 'recibido-r2f.bin')), false);
  });
});
