// La compuerta del monitor entrega a los tokens lo que resuelve el rol (líneas ROL y estado de sesiones), pasa la versión de 008 a la derivación y valida con monitor-5. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { REGISTRO } from '../../recolector/fuentes.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { instante } from './apoyo/transcripciones-tokens.mjs';

const MONITOR = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const AHORA = instante(17, 23, 59);

test('la compuerta llama leerTokens(ahoraMs, {roles, estado}) con lo que leyó de las sesiones', async () => {
  const roles = new Map([['conv-x', 'lider']]);
  const estado = { sesiones: { 'conv-x': { titulo: 'inventado', carpeta: 'c' } }, nombres: {} };
  const llamadas = [];
  const r = await compuertaMonitor({
    leidos: { sesiones: { roles, estado } }, ahoraMs: AHORA,
    deps: {
      entregarMonitor: async () => ({ ok: true }),
      derivarMonitor: () => ({ monitor: { esquema: 'monitor-4' }, historial: [] }),
      validarMonitor: () => ({ ok: true }),
      leerTokens: async (...args) => { llamadas.push(args); return null; },
    },
  });
  assert.equal(r.ok, true);
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0][0], AHORA);
  assert.equal(llamadas[0][1].roles, roles);
  assert.equal(llamadas[0][1].estado, estado);
});

test('sin sesiones leídas, leerTokens recibe un contexto vacío (no lanza)', async () => {
  const llamadas = [];
  await compuertaMonitor({
    leidos: {}, ahoraMs: AHORA,
    deps: { entregarMonitor: async () => ({ ok: true }), derivarMonitor: () => ({ monitor: {}, historial: [] }), validarMonitor: () => ({ ok: true }), leerTokens: async (...a) => { llamadas.push(a); return null; } },
  });
  assert.deepEqual(llamadas[0][1], { roles: undefined, estado: undefined });
});

test('la compuerta real valida con monitor-6: un monitor-3 se rechaza', async () => {
  const entregados = [];
  const dep = (monitor) => ({ entregarMonitor: async (b) => { entregados.push(b); return { ok: true }; }, derivarMonitor: () => ({ monitor, historial: [] }) });
  const viejo = await compuertaMonitor({ leidos: {}, ahoraMs: AHORA, deps: dep({ ...MONITOR, esquema: 'monitor-3' }) });
  assert.deepEqual({ ok: viejo.ok, codigo: viejo.codigo }, { ok: false, codigo: 'ESQUEMA' });
  assert.equal(entregados.length, 0);
});

test('la fuente de sesiones expone el mapa de líneas ROL en memoria, fuera del estado que se guarda', async () => {
  const fuente = REGISTRO.find((f) => f.nombre === 'sesiones');
  assert.equal(typeof fuente.leer, 'function');
  // sesiones.log inventado y carpeta de proyectos vacía
  const os = await import('node:os');
  const path = await import('node:path');
  const raiz = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'tok-ses-'));
  try {
    fs.mkdirSync(path.join(raiz, 'proyectos'));
    fs.writeFileSync(path.join(raiz, 'sesiones.log'), '2026-12-17 09:00:00 ROL conv-inventada lider\n');
    const r = await fuente.leer({ sesionesLog: path.join(raiz, 'sesiones.log'), proyectos: path.join(raiz, 'proyectos') }, { leerEstadoSesiones: async () => undefined, registrar: () => {} }, AHORA);
    assert.equal(r.ok, true);
    assert.equal(r.valor.roles instanceof Map, true);
    assert.equal(r.valor.roles.get('conv-inventada'), 'lider');
    assert.equal(JSON.stringify(r.valor.estado).includes('conv-inventada'), false, 'el estado que se guarda no lleva las líneas ROL');
  } finally { fs.rmSync(raiz, { recursive: true, force: true }); }
});

// ---------- la versión de 008 (monitor-5) ----------

const VERSION_008 = { version: 'a1b2c3d4e5f6', desplegadoMs: AHORA - 7 * MINUTO_MS };
/** Corre la compuerta con una derivación espía; devuelve lo que recibió `derivarMonitor` y el resultado. */
async function conVersion(leerVersion008, extra = {}) {
  const recibidos = [];
  const r = await compuertaMonitor({
    leidos: {}, ahoraMs: AHORA,
    deps: {
      entregarMonitor: async () => ({ ok: true }), validarMonitor: () => ({ ok: true }),
      derivarMonitor: (a) => { recibidos.push(a); return { monitor: {}, historial: [] }; },
      ...(leerVersion008 === undefined ? {} : { leerVersion008 }), ...extra,
    },
  });
  return { recibidos, r };
}

test('versión 008: la compuerta llama leerVersion008(ahoraMs) y pasa {version, desplegadoMs} a derivarMonitor como version008', async () => {
  const llamadas = [];
  const { recibidos, r } = await conVersion(async (ms) => { llamadas.push(ms); return { ...VERSION_008 }; });
  assert.equal(r.ok, true);
  assert.deepEqual(llamadas, [AHORA]);
  assert.deepEqual(recibidos[0].version008, VERSION_008);
});

test('versión 008: una línea base (desplegadoMs null) se pasa tal cual', async () => {
  const { recibidos } = await conVersion(async () => ({ version: VERSION_008.version, desplegadoMs: null }));
  assert.deepEqual(recibidos[0].version008, { version: VERSION_008.version, desplegadoMs: null });
});

test('versión 008: sin leerVersion008, o si da null, lanza o da otra forma, version008 es null y la corrida sigue y entrega', async () => {
  const raras = [
    undefined, async () => null, async () => { throw new Error('x'); }, () => { throw new Error('sincrono'); },
    async () => undefined, async () => 'a1b2c3d4e5f6', async () => [], async () => ({}), async () => ({ version: 'local', desplegadoMs: null }),
    async () => ({ version: 'a'.repeat(40), desplegadoMs: null }), async () => ({ version: 'A1B2C3D4E5F6', desplegadoMs: null }),
    async () => ({ version: VERSION_008.version, desplegadoMs: 1.5 }), async () => ({ version: VERSION_008.version, desplegadoMs: '7' }),
    async () => ({ version: VERSION_008.version }), async () => ({ version: 7, desplegadoMs: null }),
  ];
  for (const leer of raras) {
    const { recibidos, r } = await conVersion(leer);
    assert.equal(r.ok, true);
    assert.equal(recibidos.length, 1);
    assert.equal(recibidos[0].version008, null);
  }
});

test('versión 008: lo que sale de la compuerta hacia la derivación son solo version y desplegadoMs (ningún otro campo de lo que dio la consulta)', async () => {
  const { recibidos } = await conVersion(async () => ({ ...VERSION_008, url: 'https://salud.host-inventado.example/x', estado: 'ok' }));
  assert.deepEqual(Object.keys(recibidos[0].version008).sort(), ['desplegadoMs', 'version']);
});
