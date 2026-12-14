import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ESTADO_INICIAL, leerEstado, guardarEstado, siguienteEstado } from '../../recolector/estado.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const HORA = 3_600_000;

const caida = (ms, producto = 'pi') => ({ tipo: 'CAIDA', ms, de: null, para: 'produccion', repo: null, producto, cantidad: null });
const commit = (ms, extra = {}) => ({ tipo: 'COMMIT', ms, de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 3, ...extra });

async function dirEstado(d) {
  const dir = path.join(d, 'estado');
  fs.mkdirSync(dir, { mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  return dir;
}

const SHA_A = 'a1'.repeat(20);
const SHA_B = 'b2'.repeat(20);
const PUNTAS = { codigo: SHA_A, gestion: null, odin: SHA_B };
const valido = () => ({ corteMs: AHORA, puntas: PUNTAS, caido: { pi: true, bi: false, piweb: false, inversiones: false }, eventos: [commit(AHORA - HORA), caida(AHORA - 2 * HORA)] });

test('estado: el estado inicial no tiene corte, ningun producto caido y ningun evento', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(ESTADO_INICIAL)), { corteMs: null, puntas: { codigo: null, gestion: null, odin: null }, caido: { pi: false, bi: false, piweb: false, inversiones: false }, eventos: [] });
  assert.ok(Object.isFrozen(ESTADO_INICIAL));
});

test('estado: sin archivo en una carpeta propia y privada devuelve el estado inicial', async () => {
  await conTemporal(async (d) => {
    const r = await leerEstado({ dir: await dirEstado(d) });
    assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(JSON.stringify(r.valor)), JSON.parse(JSON.stringify(ESTADO_INICIAL)));
    assert.ok(Object.isFrozen(r));
  });
});

test('estado: guardar y leer devuelve lo mismo; el archivo queda con modo 600', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    const g = await guardarEstado({ dir, estado: valido() });
    assert.equal(g.ok, true);
    assert.deepEqual(fs.readdirSync(dir), ['estado.json']);
    assert.equal(fs.statSync(path.join(dir, 'estado.json')).mode & 0o777, 0o600);
    const r = await leerEstado({ dir });
    assert.deepEqual(JSON.parse(JSON.stringify(r.valor)), valido());
  });
});

test('estado: corrupto da FUENTE (no es JSON, otra forma, claves de mas, tipos malos, valores fuera de lista)', async () => {
  const base = valido();
  const casos = {
    'no json con secreto-1': 'no es json secreto-1',
    vacio: '',
    arreglo: '[]',
    'sin eventos': JSON.stringify({ corteMs: 1, puntas: base.puntas, caido: base.caido }),
    'clave de mas': JSON.stringify({ ...base, extra: 1 }),
    'corte texto': JSON.stringify({ ...base, corteMs: 'ayer' }),
    'corte decimal': JSON.stringify({ ...base, corteMs: 1.5 }),
    'caido incompleto': JSON.stringify({ ...base, caido: { pi: true } }),
    'caido no booleano': JSON.stringify({ ...base, caido: { ...base.caido, bi: 1 } }),
    'caido con otra clave': JSON.stringify({ ...base, caido: { ...base.caido, otro: false } }),
    'evento tipo raro': JSON.stringify({ ...base, eventos: [{ ...commit(1), tipo: 'MENSAJE' }] }),
    'evento producto raro': JSON.stringify({ ...base, eventos: [caida(1, 'otro')] }),
    'evento commit sin cantidad': JSON.stringify({ ...base, eventos: [commit(1, { cantidad: null })] }),
    'evento commit cantidad 100': JSON.stringify({ ...base, eventos: [commit(1, { cantidad: 100 })] }),
    'evento caida con repo': JSON.stringify({ ...base, eventos: [{ ...caida(1), repo: 'codigo' }] }),
    'evento con clave de mas': JSON.stringify({ ...base, eventos: [{ ...commit(1), msg: 'x' }] }),
    'eventos no arreglo': JSON.stringify({ ...base, eventos: {} }),
    'demasiados eventos': JSON.stringify({ ...base, eventos: Array.from({ length: 501 }, (_, i) => commit(i + 1)) }),
  };
  for (const [nombre, texto] of Object.entries(casos)) {
    await conTemporal(async (d) => {
      const dir = await dirEstado(d);
      fs.writeFileSync(path.join(dir, 'estado.json'), texto, { mode: 0o600 });
      const r = await leerEstado({ dir });
      assert.deepEqual({ ...r }, { ok: false, codigo: 'FUENTE' }, nombre);
      assert.equal(JSON.stringify(r).includes('secreto'), false);
    });
  }
});

test('estado: un archivo mayor de 1 MB da FUENTE sin leerse entero', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    fs.writeFileSync(path.join(dir, 'estado.json'), ' '.repeat(1024 * 1024 + 1), { mode: 0o600 });
    assert.equal((await leerEstado({ dir })).ok, false);
  });
});

test('estado: la carpeta debe existir, ser carpeta real, del usuario y de modo 700', async () => {
  await conTemporal(async (d) => {
    const flojo = path.join(d, 'flojo');
    fs.mkdirSync(flojo);
    fs.chmodSync(flojo, 0o755);
    const archivo = path.join(d, 'archivo');
    fs.writeFileSync(archivo, 'x');
    const real = await dirEstado(d);
    fs.symlinkSync(real, path.join(d, 'enlace'));
    const casos = [flojo, archivo, path.join(d, 'enlace'), path.join(d, 'no-existe'), 'relativa', undefined];
    for (const dir of casos) {
      assert.deepEqual({ ...(await leerEstado({ dir })) }, { ok: false, codigo: 'FUENTE' }, String(dir));
      assert.deepEqual({ ...(await guardarEstado({ dir, estado: valido() })) }, { ok: false, codigo: 'FUENTE' }, String(dir));
    }
  });
});

test('estado: un estado mal formado no se guarda', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    for (const estado of [undefined, null, {}, { ...valido(), extra: 1 }, { ...valido(), corteMs: NaN }]) {
      assert.deepEqual({ ...(await guardarEstado({ dir, estado })) }, { ok: false, codigo: 'FUENTE' });
    }
    assert.deepEqual(fs.readdirSync(dir), []);
  });
});

test('estado: la escritura es atomica; si el rename falla queda el estado anterior y ningun temporal', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    await guardarEstado({ dir, estado: valido() });
    const antes = fs.readFileSync(path.join(dir, 'estado.json'), 'utf8');
    const nuevo = { ...valido(), corteMs: AHORA + 1 };
    const r = await guardarEstado({ dir, estado: nuevo, renombrar: async () => { throw new Error('falla de prueba'); } });
    assert.deepEqual({ ...r }, { ok: false, codigo: 'FUENTE' });
    assert.equal(fs.readFileSync(path.join(dir, 'estado.json'), 'utf8'), antes);
    assert.deepEqual(fs.readdirSync(dir), ['estado.json']);
  });
});

test('estado: guardar no sigue un enlace plantado como temporal', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    const objetivo = path.join(d, 'objetivo');
    fs.writeFileSync(objetivo, 'intacto');
    for (let i = 0; i < 3; i += 1) fs.symlinkSync(objetivo, path.join(dir, `.estado.tmp-${i}`));
    const r = await guardarEstado({ dir, estado: valido() });
    assert.equal(fs.readFileSync(objetivo, 'utf8'), 'intacto');
    assert.equal(typeof r.ok, 'boolean');
  });
});

test('estado: siguienteEstado fija el corte, conserva 24 h de eventos y deja el mas nuevo primero', () => {
  const previo = { corteMs: AHORA - 15 * MINUTO_MS, puntas: PUNTAS, caido: { pi: false, bi: false, piweb: false, inversiones: false }, eventos: [commit(AHORA - 23 * HORA), commit(AHORA - 25 * HORA), caida(AHORA - 24 * HORA)] };
  const s = siguienteEstado({ previo, ahoraMs: AHORA, caido: { pi: true, bi: false, piweb: false, inversiones: false }, eventosNuevos: [caida(AHORA, 'bi')] });
  assert.equal(s.corteMs, AHORA);
  assert.equal(s.caido.pi, true);
  assert.deepEqual(s.eventos.map((e) => e.ms), [AHORA, AHORA - 23 * HORA, AHORA - 24 * HORA]);
  assert.ok(Object.isFrozen(s));
});

test('estado: siguienteEstado conserva a lo sumo 500 eventos (los mas nuevos)', () => {
  const eventos = Array.from({ length: 520 }, (_, i) => commit(AHORA - i * 1000));
  const s = siguienteEstado({ previo: { ...ESTADO_INICIAL, eventos: [] }, ahoraMs: AHORA, caido: ESTADO_INICIAL.caido, eventosNuevos: eventos });
  assert.equal(s.eventos.length, 500);
  assert.equal(s.eventos[0].ms, AHORA);
});

// ---------- punta de cada repo (ronda 3, punto 10) ----------

test('estado: guarda y lee la punta de cada repo, hex exacto o null', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    for (const puntas of [PUNTAS, { codigo: null, gestion: null, odin: null }, { codigo: 'c3'.repeat(32), gestion: SHA_A, odin: SHA_B }]) {
      assert.deepEqual({ ...(await guardarEstado({ dir, estado: { ...valido(), puntas } })) }, { ok: true, valor: true });
      assert.deepEqual((await leerEstado({ dir })).valor.puntas, puntas);
    }
  });
});

test('estado: una punta mal formada, de mas o de menos hace el estado invalido (FUENTE al leer, no se guarda)', async () => {
  await conTemporal(async (d) => {
    const dir = await dirEstado(d);
    const malas = {
      'sin puntas': undefined,
      'no objeto': 'a',
      'arreglo': [],
      'falta un repo': { codigo: SHA_A, gestion: null },
      'repo de mas': { ...PUNTAS, otro: null },
      'mayusculas': { ...PUNTAS, codigo: SHA_A.toUpperCase() },
      'rama en vez de sha': { ...PUNTAS, codigo: 'main' },
      'opcion de git': { ...PUNTAS, odin: '--output=/tmp/x' },
      '39 digitos': { ...PUNTAS, codigo: SHA_A.slice(1) },
      '41 digitos': { ...PUNTAS, codigo: `${SHA_A}0` },
      'numero': { ...PUNTAS, gestion: 5 },
      'con salto de linea': { ...PUNTAS, codigo: `${SHA_A.slice(1)}\n` },
    };
    for (const [nombre, puntas] of Object.entries(malas)) {
      const estado = { ...valido(), puntas };
      if (puntas === undefined) delete estado.puntas;
      assert.deepEqual({ ...(await guardarEstado({ dir, estado })) }, { ok: false, codigo: 'FUENTE' }, nombre);
      fs.writeFileSync(path.join(dir, 'estado.json'), JSON.stringify(estado), { mode: 0o600 });
      assert.deepEqual({ ...(await leerEstado({ dir })) }, { ok: false, codigo: 'FUENTE' }, nombre);
    }
  });
});

test('estado: siguienteEstado guarda las puntas nuevas y, sin ellas, conserva las previas', () => {
  const previo = valido();
  const caido = previo.caido;
  const nuevas = { codigo: SHA_B, gestion: SHA_A, odin: null };
  assert.deepEqual({ ...siguienteEstado({ previo, ahoraMs: AHORA, caido, eventosNuevos: [], puntas: nuevas }).puntas }, nuevas);
  assert.deepEqual({ ...siguienteEstado({ previo, ahoraMs: AHORA, caido, eventosNuevos: [] }).puntas }, PUNTAS);
});
