// El validador de `monitor.json` se parte en dos modulos para no subir el tope de 400 lineas por archivo de `sitio/esquema/`:
// el NUCLEO (`validar-monitor-nucleo.mjs`: constructores de estructura, revision de hojas, objetos, mapas y arreglos, analisis y rechazos) y las ESTRUCTURAS con la API publica
// (`validar-monitor.mjs`). Quien importa `validar-monitor.mjs` ve las mismas exportaciones de siempre. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as validador from '../../sitio/esquema/validar-monitor.mjs';

const DIR = new URL('../../sitio/esquema/', import.meta.url);
const PRINCIPAL = 'validar-monitor.mjs';
const NUCLEO = 'validar-monitor-nucleo.mjs';
const TOPE_LINEAS = 400;
const lineas = (nombre) => fs.readFileSync(new URL(nombre, DIR), 'utf8').split('\n').length;

test('las exportaciones publicas de validar-monitor.mjs son exactamente las de siempre', () => {
  assert.deepEqual(Object.keys(validador).sort(), [
    'CODIGOS_MONITOR', 'ESTRUCTURA_HISTORIAL', 'ESTRUCTURA_MONITOR', 'validarEventoHistorial', 'validarHistorial', 'validarMonitor', 'validarProgramada',
  ]);
  for (const f of ['validarMonitor', 'validarHistorial', 'validarEventoHistorial', 'validarProgramada']) assert.equal(typeof validador[f], 'function', f);
  assert.deepEqual([...validador.CODIGOS_MONITOR], ['TAMANO', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO', 'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION']);
});

test('los dos modulos existen y los dos quedan por debajo del tope de lineas, que no se sube (la prueba de portabilidad sigue exigiendo menos de 400)', () => {
  for (const nombre of [PRINCIPAL, NUCLEO]) assert.ok(lineas(nombre) < TOPE_LINEAS, `${nombre}: ${lineas(nombre)} lineas`);
  const portable = fs.readFileSync(new URL('../esquema/portable.test.mjs', import.meta.url), 'utf8');
  assert.match(portable, /menos de 400 líneas/);
  assert.match(portable, /split\('\\n'\)\.length < 400\)/);
  assert.equal(portable.includes('< 401') || portable.includes('<= 400') || portable.includes('< 500'), false, 'el tope de la prueba de portabilidad no se toco');
});

test('el nucleo no conoce las estructuras del monitor: no importa a validar-monitor.mjs ni exporta la API publica; las estructuras si importan al nucleo', () => {
  const nucleo = fs.readFileSync(new URL(NUCLEO, DIR), 'utf8');
  const principal = fs.readFileSync(new URL(PRINCIPAL, DIR), 'utf8');
  assert.equal(/from '\.\/validar-monitor\.mjs'/.test(nucleo), false, 'sin ciclo de importacion');
  for (const nombre of ['validarMonitor', 'validarHistorial', 'validarEventoHistorial', 'validarProgramada', 'ESTRUCTURA_MONITOR']) assert.equal(new RegExp(`export (const|function) ${nombre}\\b`).test(nucleo), false, nombre);
  assert.match(principal, /from '\.\/validar-monitor-nucleo\.mjs'/);
});

test('el validador partido sigue rechazando por el camino de siempre (JSON roto, tipo, campo de mas) y no lanza con entradas raras', () => {
  assert.deepEqual({ ...validador.validarMonitor('{') }, { ok: false, codigo: 'JSON' });
  assert.deepEqual({ ...validador.validarMonitor(7) }, { ok: false, codigo: 'JSON' });
  assert.deepEqual({ ...validador.validarMonitor('[]') }, { ok: false, codigo: 'TIPO' });
  assert.equal(validador.validarMonitor('{"esquema":"monitor-6","x":1}').ok, false);
  assert.deepEqual({ ...validador.validarEventoHistorial(null) }, { ok: false, codigo: 'TIPO' });
  assert.deepEqual({ ...validador.validarProgramada(undefined) }, { ok: false, codigo: 'JSON' });
});
