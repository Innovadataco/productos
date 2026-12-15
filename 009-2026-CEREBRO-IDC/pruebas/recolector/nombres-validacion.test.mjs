// Version 2 del estado de sesiones: deDireccion y paraDireccion se validan al leer sesiones.json (cerebro-nombres, fase 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const DIR = 'uds:/tmp/cc-socks/12345.sock';
const sesionOk = { ms: 5000, accion: { ms: 5000, texto: 'hizo algo' }, carpeta: 'p1', tarea: null, titulo: null };
const entrante = (extra) => ({ ms: 5000, texto: 'hola', entrante: true, sesion: 's-1', de: null, para: null, deNombre: null, deSesion: null, deDireccion: null, ...extra });
const saliente = (extra) => ({ ms: 5000, texto: 'hola', entrante: false, sesion: 's-1', de: null, para: null, resumen: null, ...extra });
const estado = (mensajes) => ({ version: 2, archivos: {}, sesiones: { 's-1': sesionOk }, mensajes, llamadas: [], nombres: {} });
const cargar = async (d, objeto) => {
  fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify(objeto));
  const deps = dependenciasReales({ config: { estado: d, integracionDetalle: false }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
  const original = process.stderr.write;
  process.stderr.write = () => true;
  try { return await deps.leerEstadoSesiones(); } finally { process.stderr.write = original; }
};

test('validacion v2: un estado con direcciones bien formadas se carga', async () => {
  await conTemporal(async (d) => {
    const c = await cargar(d, estado([entrante({ deDireccion: DIR }), saliente({ paraDireccion: DIR }), entrante({}), saliente({})]));
    assert.equal(Object.keys(c.sesiones).length, 1);
    assert.equal(c.mensajes.length, 4);
  });
});

test('validacion v2: un deDireccion o paraDireccion con otro formato (o de otro tipo) descarta el estado', async () => {
  await conTemporal(async (d) => {
    const malos = [
      entrante({ deDireccion: 'uds:/etc/x.sock' }), entrante({ deDireccion: 'uds:/tmp/cc-socks/../a.sock' }), entrante({ deDireccion: 'uds:/tmp/cc-socks/12345678.sock' }),
      entrante({ deDireccion: 7 }), saliente({ paraDireccion: 'uds:/etc/x.sock' }), saliente({ paraDireccion: 5 }),
    ];
    for (const m of malos) {
      const c = await cargar(d, estado([m]));
      assert.deepEqual({ ...c.sesiones }, {}, JSON.stringify(m));
      assert.deepEqual(c.mensajes, []);
    }
  });
});

test('validacion v2: el estado se carga solo con version 2 (una 1 se descarta)', async () => {
  await conTemporal(async (d) => {
    assert.equal(Object.keys((await cargar(d, estado([]))).sesiones).length, 1);
    assert.deepEqual({ ...(await cargar(d, { ...estado([]), version: 1 })).sesiones }, {});
  });
});

test('validacion v2: paraSesion con la forma local_ exacta se carga; con otra forma o tipo descarta el estado', async () => {
  await conTemporal(async (d) => {
    const bien = await cargar(d, estado([saliente({ paraSesion: 'local_zz8' }), saliente({ paraSesion: null }), saliente({})]));
    assert.equal(bien.mensajes.length, 3);
    for (const malo of ['zz8', 'local_', 'local_a b', 'local_/x', `local_${'a'.repeat(59)}`, 'uds:/tmp/cc-socks/1.sock', 7]) {
      const c = await cargar(d, estado([saliente({ paraSesion: malo })]));
      assert.deepEqual({ ...c.sesiones }, {}, String(malo));
      assert.deepEqual(c.mensajes, []);
    }
  });
});
