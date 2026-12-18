import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REGISTRO, NOMBRES_FUENTES, leerFuentes } from '../../recolector/fuentes.mjs';
import { SALIDAS, salidaCaida } from '../../recolector/config.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const ORDEN = ['estado', 'bandeja', 'historial', 'odin', 'sesiones', 'vigia', 'commits', 'despliegues'];

/** Registro falso con los nombres reales: anota el orden y falla donde se le diga. */
function registroFalso({ falla = null, lanza = null, devuelve = {} } = {}) {
  const visto = [];
  const registro = ORDEN.map((nombre) => ({
    nombre,
    leer: async (config, deps, ahoraMs, previos) => {
      visto.push({ nombre, ahoraMs, previos: Object.keys(previos) });
      if (nombre === lanza) throw new Error('secreto-1');
      if (nombre === falla) return { ok: false, codigo: 'FUENTE' };
      return nombre in devuelve ? devuelve[nombre] : { ok: true, valor: `v-${nombre}` };
    },
  }));
  return { registro, visto };
}

test('fuentes: el registro es la lista cerrada de ocho, en el orden de la compuerta', () => {
  assert.deepEqual(REGISTRO.map((f) => f.nombre), ORDEN);
  assert.deepEqual([...NOMBRES_FUENTES], ORDEN);
  for (const f of REGISTRO) assert.equal(typeof f.leer, 'function', f.nombre);
});

test('fuentes: el registro esta cerrado (congelado, sin agregar, quitar ni cambiar entradas)', () => {
  assert.ok(Object.isFrozen(REGISTRO));
  assert.ok(Object.isFrozen(NOMBRES_FUENTES));
  assert.throws(() => REGISTRO.push({ nombre: 'otra', leer: () => ({ ok: true }) }), TypeError);
  assert.throws(() => { REGISTRO[0] = REGISTRO[1]; }, TypeError);
  for (const f of REGISTRO) {
    assert.ok(Object.isFrozen(f), f.nombre);
    assert.deepEqual(Object.keys(f).sort(), ['leer', 'nombre']);
    assert.throws(() => { f.nombre = 'x'; }, TypeError);
  }
  assert.equal(new Set(REGISTRO.map((f) => f.nombre)).size, REGISTRO.length);
});

test('fuentes: lee en orden, pasa lo ya leido a la siguiente y devuelve un valor por nombre', async () => {
  const { registro, visto } = registroFalso();
  const r = await leerFuentes({ config: { a: 1 }, deps: {}, ahoraMs: 123, registro });
  assert.equal(r.ok, true);
  assert.deepEqual(visto.map((v) => v.nombre), ORDEN);
  assert.ok(visto.every((v) => v.ahoraMs === 123));
  assert.deepEqual(visto[7].previos, ORDEN.slice(0, 7));
  assert.deepEqual(r.valor, Object.fromEntries(ORDEN.map((n) => [n, `v-${n}`])));
  assert.ok(Object.isFrozen(r));
});

test('fuentes: la primera que falla corta, no lee las siguientes y da la salida de esa fuente', async () => {
  const esperadas = {
    estado: SALIDAS.ESTADO, bandeja: SALIDAS.BANDEJA, historial: SALIDAS.HISTORIAL, odin: SALIDAS.ODIN,
    sesiones: SALIDAS.SESIONES, vigia: SALIDAS.VIGIA, commits: SALIDAS.COMMITS,
  };
  for (const [nombre, salida] of Object.entries(esperadas)) {
    const { registro, visto } = registroFalso({ falla: nombre });
    const r = await leerFuentes({ config: {}, deps: {}, ahoraMs: 1, registro });
    assert.deepEqual({ ...r }, { ok: false, fuente: nombre, salida }, nombre);
    assert.deepEqual(visto.map((v) => v.nombre), ORDEN.slice(0, ORDEN.indexOf(nombre) + 1), nombre);
  }
});

test('fuentes: un resultado irreconocible (null, sin ok, ok no booleano) es falla de esa fuente', async () => {
  for (const malo of [null, undefined, {}, 'ok', { ok: 1 }, { ok: 'true', valor: 1 }]) {
    const { registro } = registroFalso({ devuelve: { vigia: malo } });
    const r = await leerFuentes({ config: {}, deps: {}, ahoraMs: 1, registro });
    assert.deepEqual({ ...r }, { ok: false, fuente: 'vigia', salida: SALIDAS.VIGIA }, String(malo));
  }
});

test('fuentes: una excepcion de una fuente sube tal cual (la compuerta la vuelve CAIDA) y no lee mas', async () => {
  const { registro, visto } = registroFalso({ lanza: 'odin' });
  await assert.rejects(leerFuentes({ config: {}, deps: {}, ahoraMs: 1, registro }), /secreto-1/);
  assert.deepEqual(visto.map((v) => v.nombre), ORDEN.slice(0, 4));
  assert.equal(typeof salidaCaida(1), 'number');
});

test('fuentes: un nombre fuera de la lista cerrada es falla y no se lee', async () => {
  let leida = false;
  const registro = [{ nombre: 'intrusa', leer: async () => { leida = true; return { ok: true, valor: 1 }; } }];
  const r = await leerFuentes({ config: {}, deps: {}, ahoraMs: 1, registro });
  assert.equal(r.ok, false);
  assert.equal(leida, false);
});

test('fuentes: con el registro real lee las ocho fuentes de un escenario inventado', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const deps = dependenciasReales({ config: esc.config, validarFoto, git });
    const r = await leerFuentes({ config: esc.config, deps, ahoraMs: esc.ahoraMs });
    assert.equal(r.ok, true);
    assert.deepEqual(Object.keys(r.valor), ORDEN);
    assert.ok(r.valor.estado !== undefined && r.valor.commits !== undefined);
  });
});

test('fuentes: con el registro real, una fuente rota da su salida y no toca la entrega ni el estado', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.rmSync(path.join(esc.rutas.vigia, 'piweb'));
    const deps = dependenciasReales({ config: esc.config, validarFoto, git });
    const r = await leerFuentes({ config: esc.config, deps, ahoraMs: esc.ahoraMs });
    assert.deepEqual({ ...r }, { ok: false, fuente: 'vigia', salida: SALIDAS.VIGIA });
    assert.deepEqual(fs.readdirSync(esc.rutas.entrega), []);
    assert.deepEqual(fs.readdirSync(esc.rutas.estado), ['clave-union']);
  });
});

test('fuentes: despliegues nunca corta la corrida: si la dependencia falla o lanza, entrega una lista vacia', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const base = dependenciasReales({ config: esc.config, validarFoto, git });
    for (const leerDespliegues of [async () => { throw new Error('x'); }, async () => ({ ok: false }), async () => null, undefined]) {
      const r = await leerFuentes({ config: esc.config, deps: { ...base, leerDespliegues }, ahoraMs: esc.ahoraMs });
      assert.equal(r.ok, true);
      assert.deepEqual(r.valor.despliegues, []);
    }
  });
});

test('fuentes: despliegues trae los eventos que devuelve la dependencia', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const base = dependenciasReales({ config: esc.config, validarFoto, git });
    const evento = { tipo: 'DESPLIEGUE', ms: 1, texto: 'a1b2c3d4e5f6' };
    const r = await leerFuentes({ config: esc.config, deps: { ...base, leerDespliegues: async () => ({ ok: true, valor: [evento] }) }, ahoraMs: esc.ahoraMs });
    assert.deepEqual(r.valor.despliegues, [evento]);
  });
});
