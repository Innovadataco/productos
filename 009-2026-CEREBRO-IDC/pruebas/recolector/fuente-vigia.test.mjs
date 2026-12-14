import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerVigia } from '../../recolector/fuente-vigia.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

function poner(d, contenidos = {}) {
  const base = { PI: '0\n', BI: '0\n', piweb: '0\n', Inversiones: '0\n' };
  for (const [nombre, texto] of Object.entries({ ...base, ...contenidos })) {
    if (texto !== null) fs.writeFileSync(path.join(d, nombre), texto);
  }
}

test('vigia: lee el numero de los cuatro archivos y lo asigna a su producto', async () => {
  await conTemporal(async (d) => {
    poner(d, { PI: '0\n', BI: '1\n', piweb: '2', Inversiones: '15\n' });
    const r = await leerVigia({ carpeta: d });
    assert.equal(r.ok, true);
    assert.deepEqual({ ...r.valor }, { pi: 0, bi: 1, piweb: 2, inversiones: 15 });
    assert.ok(Object.isFrozen(r));
  });
});

test('vigia: acepta de 1 a 3 digitos con salto de linea opcional', async () => {
  await conTemporal(async (d) => {
    poner(d, { PI: '7', BI: '07\n', piweb: '999\n', Inversiones: '0' });
    assert.deepEqual({ ...(await leerVigia({ carpeta: d })).valor }, { pi: 7, bi: 7, piweb: 999, inversiones: 0 });
  });
});

test('vigia: cualquier contenido que no sea un numero da FUENTE', async () => {
  const malos = ['', '\n', 'abc', '-1', '1.5', '1 2', ' 1', '1 ', '1\n\n', '1000', '0x1', '１', '1\r\n', 'NaN', '1\n2\n', 'x'.repeat(5000)];
  for (const malo of malos) {
    await conTemporal(async (d) => {
      poner(d, { piweb: malo });
      assert.deepEqual({ ...(await leerVigia({ carpeta: d })) }, { ok: false, codigo: 'FUENTE' }, JSON.stringify(malo).slice(0, 20));
    });
  }
});

test('vigia: si falta uno de los cuatro archivos da FUENTE', async () => {
  for (const nombre of ['PI', 'BI', 'piweb', 'Inversiones']) {
    await conTemporal(async (d) => {
      poner(d, { [nombre]: null });
      assert.deepEqual({ ...(await leerVigia({ carpeta: d })) }, { ok: false, codigo: 'FUENTE' }, nombre);
    });
  }
});

test('vigia: un enlace o una carpeta en lugar del archivo da FUENTE', async () => {
  await conTemporal(async (d) => {
    poner(d, { piweb: null });
    fs.writeFileSync(path.join(d, 'real'), '0\n');
    fs.symlinkSync(path.join(d, 'real'), path.join(d, 'piweb'));
    assert.equal((await leerVigia({ carpeta: d })).ok, false);
  });
  await conTemporal(async (d) => {
    poner(d, { BI: null });
    fs.mkdirSync(path.join(d, 'BI'));
    assert.equal((await leerVigia({ carpeta: d })).ok, false);
  });
});

test('vigia: nunca lista la carpeta (con permiso solo de paso funciona) y no lee lo ajeno', async () => {
  await conTemporal(async (d) => {
    poner(d);
    fs.writeFileSync(path.join(d, 'Pruebas-Inversiones'), 'basura-secreta\n');
    fs.writeFileSync(path.join(d, 'sesiones.log'), 'x\n');
    fs.mkdirSync(path.join(d, 'ajena'));
    fs.writeFileSync(path.join(d, 'ajena', 'dato'), 'no');
    fs.chmodSync(path.join(d, 'ajena'), 0o000);
    fs.chmodSync(d, 0o311);
    try {
      assert.throws(() => fs.readdirSync(d));
      const r = await leerVigia({ carpeta: d });
      assert.equal(r.ok, true);
      assert.deepEqual({ ...r.valor }, { pi: 0, bi: 0, piweb: 0, inversiones: 0 });
    } finally {
      fs.chmodSync(d, 0o700);
      fs.chmodSync(path.join(d, 'ajena'), 0o700);
    }
  });
});

test('vigia: carpeta relativa, ausente o que es un archivo da FUENTE', async () => {
  await conTemporal(async (d) => {
    fs.writeFileSync(path.join(d, 'archivo'), 'x');
    for (const carpeta of ['relativa', path.join(d, 'no-existe'), path.join(d, 'archivo'), undefined, null]) {
      assert.deepEqual({ ...(await leerVigia({ carpeta })) }, { ok: false, codigo: 'FUENTE' }, String(carpeta));
    }
  });
});
