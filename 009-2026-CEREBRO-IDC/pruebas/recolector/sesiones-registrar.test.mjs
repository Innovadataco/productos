// El aviso de «transcripcion ilegible» y los de despliegues salen por un `registrar` inyectable; sin el, por
// stderr como siempre (recolectar.sh / principal.mjs no cambian).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { estadoInicial, leerArchivos } from '../../recolector/sesiones-incremental.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const LINEA_ILEGIBLE = 'aviso: no se pudo leer una transcripcion de sesion';
const LINEA_EJECUTABLES = 'despliegues: la carpeta de ejecutables no se pudo leer';

/** Cambia `process.stderr.write` mientras corre `fn` y devuelve lo que se escribio. */
async function capturarStderr(fn) {
  const original = process.stderr.write;
  const escrito = [];
  process.stderr.write = (t) => { escrito.push(String(t)); return true; };
  try {
    await fn();
  } finally {
    process.stderr.write = original;
  }
  return escrito;
}

test('sesiones: con `registrar`, la transcripcion ilegible va por el y no por stderr', async () => {
  await conTemporal(async (d) => {
    const lineas = [];
    const escrito = await capturarStderr(async () => {
      const r = await leerArchivos({
        estado: estadoInicial(), archivos: [path.join(d, 'no-existe.jsonl')], ahoraMs: AHORA, registrar: (l) => { lineas.push(l); },
      });
      assert.equal(r.fallidas, 1);
    });
    assert.deepEqual(lineas, [LINEA_ILEGIBLE]);
    assert.deepEqual(escrito, []);
  });
});

test('sesiones: sin `registrar`, la transcripcion ilegible sigue yendo a stderr (una linea por archivo)', async () => {
  await conTemporal(async (d) => {
    const escrito = await capturarStderr(async () => {
      await leerArchivos({ estado: estadoInicial(), archivos: [path.join(d, 'a.jsonl'), path.join(d, 'b.jsonl')], ahoraMs: AHORA });
    });
    assert.deepEqual(escrito, [`${LINEA_ILEGIBLE}\n`, `${LINEA_ILEGIBLE}\n`]);
  });
});

test('dependenciasReales: con `registrar`, el aviso de despliegues va por el y se expone como deps.registrar', async () => {
  await conTemporal(async (d) => {
    const lineas = [];
    const config = { estado: d, ejecutables: path.join(d, 'no-existe'), plistWeb: path.join(d, 'no.plist'), integracionDetalle: false };
    const deps = dependenciasReales({ config, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }), registrar: (l) => { lineas.push(l); } });
    const escrito = await capturarStderr(async () => { await deps.leerDespliegues(AHORA); });
    assert.equal(lineas[0], LINEA_EJECUTABLES);
    assert.deepEqual(escrito, []);
    deps.registrar('x');
    assert.equal(lineas.at(-1), 'x');
  });
});

test('dependenciasReales: sin `registrar`, el aviso de despliegues sigue yendo a stderr', async () => {
  await conTemporal(async (d) => {
    const config = { estado: d, ejecutables: path.join(d, 'no-existe'), plistWeb: path.join(d, 'no.plist'), integracionDetalle: false };
    const deps = dependenciasReales({ config, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
    const escrito = await capturarStderr(async () => { await deps.leerDespliegues(AHORA); });
    assert.deepEqual(escrito, [`${LINEA_EJECUTABLES}\n`]);
  });
});
