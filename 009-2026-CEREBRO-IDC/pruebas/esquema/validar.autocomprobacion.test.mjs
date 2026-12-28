// Punto 3 de la ronda de corrección: el esquema interno se comprueba al cargar el módulo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { comprobarEsquema, ESTRUCTURA } from '../../sitio/esquema/validar.mjs';
import { LISTAS, RANGOS, CONDICIONAL } from '../../sitio/esquema/esquema.mjs';

const ORIGEN = new URL('../../sitio/esquema/', import.meta.url);
const FORMATOS = Object.freeze({ hora: () => true, generada: () => true, fecha_bandeja: () => true });
const real = () => ({ descripcion: ESTRUCTURA, listas: LISTAS, rangos: RANGOS, condicional: CONDICIONAL, formatos: FORMATOS });
const con = (cambios) => ({ ...real(), ...cambios });
const raizCon = (campo) => ({ k: 'objeto', campos: { x: campo } });
const hoja = (k, reglas = {}) => ({ k, nulo: false, ...reglas });

test('autocomprobación: el esquema real es coherente', () => {
  assert.doesNotThrow(() => comprobarEsquema(real()));
  assert.equal(comprobarEsquema(real()), undefined);
});

test('autocomprobación: un entero sin rango o con rango inexistente lanza', () => {
  for (const campo of [hoja('entero'), hoja('entero', { rango: 'inexistente' }),
    hoja('entero', { rango: '__proto__' }), hoja('entero', { rango: 'toString' })]) {
    assert.throws(() => comprobarEsquema(con({ descripcion: raizCon(campo) })), /rango/);
  }
});

test('autocomprobación: una lista que no existe lanza, también dentro de arreglos y objetos', () => {
  for (const nombre of ['inexistente', 'constructor', '__proto__']) {
    assert.throws(() => comprobarEsquema(con({ descripcion: raizCon(hoja('texto', { lista: nombre })) })), /lista/);
  }
  const anidada = { k: 'objeto', campos: { a: { k: 'arreglo', item: raizCon(hoja('texto', { lista: 'nada' })), max: 5 } } };
  assert.throws(() => comprobarEsquema(con({ descripcion: anidada })), /lista/);
});

test('autocomprobación: un formato que no existe lanza', () => {
  assert.throws(() => comprobarEsquema(con({ descripcion: raizCon(hoja('texto', { formato: 'fecha' })) })), /formato/);
});

test('autocomprobación: un esquema válido mínimo pasa', () => {
  const ok = { k: 'objeto', campos: { n: hoja('entero', { rango: 'cantidad' }), t: hoja('texto', { lista: 'repo' }),
    h: hoja('texto', { formato: 'hora' }), b: hoja('booleano') } };
  assert.doesNotThrow(() => comprobarEsquema(con({ descripcion: ok })));
});

test('autocomprobación: las claves de CONDICIONAL deben ser exactamente tipo_evento', () => {
  const sinUno = Object.fromEntries(Object.entries(CONDICIONAL).filter(([k]) => k !== 'RECUPERA'));
  assert.throws(() => comprobarEsquema(con({ condicional: sinUno })), /condicional/);
  assert.throws(() => comprobarEsquema(con({ condicional: { ...CONDICIONAL, EXTRA: CONDICIONAL.COMMIT } })), /condicional/);
  assert.throws(() => comprobarEsquema(con({ condicional: {} })), /condicional/);
  assert.throws(() => comprobarEsquema(con({ condicional: { ...sinUno, recupera: CONDICIONAL.CAIDA } })), /condicional/);
});

test('autocomprobación: los valores de CONDICIONAL deben existir en sus listas', () => {
  const rota = { ...CONDICIONAL, COMMIT: { ...CONDICIONAL.COMMIT, repo: { valores: ['productos'], nulo: false } } };
  assert.throws(() => comprobarEsquema(con({ condicional: rota })), /condicional/);
  const rota2 = { ...CONDICIONAL, MENSAJE: { ...CONDICIONAL.MENSAJE, de: { valores: ['persona_inventada'], nulo: true } } };
  assert.throws(() => comprobarEsquema(con({ condicional: rota2 })), /condicional/);
});

test('autocomprobación: el módulo lanza al importarse si su esquema es incoherente', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cerebro-auto-'));
  try {
    cpSync(ORIGEN, dir, { recursive: true });
    const ruta = join(dir, 'esquema.mjs');
    const original = readFileSync(ruta, 'utf8');
    const ancla = '  RECUPERA: caida(),\n';
    assert.equal(original.split(ancla).length - 1, 1);
    writeFileSync(ruta, original.replace(ancla, ''));
    await assert.rejects(import(pathToFileURL(join(dir, 'validar.mjs')).href), /condicional/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(existsSync(dir), false);
});
