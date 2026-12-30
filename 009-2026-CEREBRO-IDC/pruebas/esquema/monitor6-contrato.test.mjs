// Contrato `monitor-6` (validador portable): corte limpio con monitor-5 y los tres campos nuevos de cada fila de `proyectos[]`
// (`dueno`, `fase`, `siguiente`), todos de forma CERRADA: el monitor se sirve sin login y ningun texto libre del TABLERO ni de la ficha puede salir.
// Todo parte del fixture inventado del contrato, cambiado en memoria. Datos inventados.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_VERSION, LISTAS_MONITOR, DUENO_DE_PROYECTO, RE_FASE, RE_SIGUIENTE } from '../../sitio/esquema/monitor-esquema.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const RUTA_ESQUEMA = new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url);
const RUTA_SITIO = new URL('../sitio/fixtures/monitor-ejemplo.ficticio.json', import.meta.url);
const FIXTURE = fs.readFileSync(RUTA_ESQUEMA, 'utf8');
const md5 = (dato) => crypto.createHash('md5').update(dato).digest('hex');
const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F'];
const DUENOS = ['Fábrica PI', 'Fábrica Inv', 'Fábrica Cerebro', 'Fábrica Vigía'];
const FASES_BUENAS = ['Arranque', 'Fase A', 'Fase F', 'Fase C en construcción', 'Arranque · fase A', 'Arranque · fase D en construcción'];
const SIGUIENTES_BUENOS = ['PR 1', 'PR 9', 'PR 4821', 'PR 9999', 'PR 3 de la fase B', 'PR 9999 de la fase F'];
const MAX_REGISTRO = 4093;
const UN_MB = 1024 * 1024;
const TOPE_TIEMPO_MS = 5 * SEGUNDO_MS;

const base = () => JSON.parse(FIXTURE);
const validar = (m) => validarMonitor(JSON.stringify(m));
const codigo = (cambio) => {
  const m = base();
  cambio(m);
  const r = validar(m);
  return r.ok ? 'OK' : r.codigo;
};
const enProyecto = (id, cambio) => (m) => { m.proyectos = m.proyectos.map((p) => (p.id === id ? { ...p, ...cambio(p) } : p)); };

test('monitor-6: la version del contrato es monitor-6 y las listas y formas del esquema son las acordadas', () => {
  assert.equal(MONITOR_VERSION, 'monitor-6');
  assert.deepEqual([...LISTAS_MONITOR.dueno], DUENOS);
  assert.deepEqual({ ...DUENO_DE_PROYECTO }, { '002': 'Fábrica PI', '006': 'Fábrica PI', '007': 'Fábrica PI', '008': 'Fábrica Inv', '009': 'Fábrica Cerebro', '010': 'Fábrica Vigía' });
  assert.deepEqual(Object.keys(DUENO_DE_PROYECTO), [...LISTAS_MONITOR.proyecto], 'un dueño por cada proyecto de desarrollo, en su orden');
  for (const re of [RE_FASE, RE_SIGUIENTE]) {
    assert.ok(re instanceof RegExp);
    assert.ok(re.source.startsWith('^') && re.source.endsWith('$'), 'anclado a los dos lados');
    assert.equal(re.flags, '', 'sin banderas: ni g ni y que guarden estado');
  }
});

test('monitor-6: el fixture pasa tal cual, en las dos copias identicas, con los tres campos en cada fila', () => {
  const r = validarMonitor(FIXTURE);
  assert.equal(r.ok, true, r.codigo);
  assert.equal(r.monitor.esquema, 'monitor-6');
  assert.equal(fs.readFileSync(RUTA_SITIO, 'utf8'), FIXTURE, 'las dos copias son identicas byte a byte');
  assert.equal(md5(fs.readFileSync(RUTA_SITIO)), md5(FIXTURE));
  for (const p of base().proyectos) assert.ok('dueno' in p && 'fase' in p && 'siguiente' in p, `la fila ${p.id} trae dueno, fase y siguiente`);
  const dev = base().proyectos.filter((p) => p.codigo !== '');
  assert.ok(dev.every((p) => p.dueno === DUENO_DE_PROYECTO[p.id]), 'las filas de desarrollo traen el dueno de su codigo');
  assert.ok(dev.some((p) => p.fase !== null) && dev.some((p) => p.siguiente !== null), 'el fixture ejerce una fase y un siguiente');
  assert.ok(base().proyectos.filter((p) => p.codigo === '').every((p) => p.dueno === null && p.fase === null && p.siguiente === null), 'las demas filas, en null');
});

test('corte limpio: un monitor.json con esquema monitor-5 se rechaza con ESQUEMA, traiga o no los campos nuevos', () => {
  assert.equal(codigo((m) => { m.esquema = 'monitor-5'; }), 'ESQUEMA', 'con los campos nuevos');
  const viejo = base();
  viejo.esquema = 'monitor-5';
  viejo.proyectos = viejo.proyectos.map(({ dueno: _d, fase: _f, siguiente: _s, ...p }) => p);
  assert.deepEqual({ ...validar(viejo) }, { ok: false, codigo: 'ESQUEMA' }, 'un monitor-5 de verdad (sin los campos nuevos)');
  for (const v of ['monitor-4', 'monitor-7', 'Monitor-6', 'monitor-6 ', ' monitor-6', '']) assert.equal(codigo((m) => { m.esquema = v; }), 'ESQUEMA', JSON.stringify(v));
});

test('un monitor-6 sin alguno de los tres campos es CAMPO; con un campo de mas, CAMPO', () => {
  for (const campo of ['dueno', 'fase', 'siguiente']) {
    assert.equal(codigo((m) => { m.proyectos = m.proyectos.map(({ [campo]: _quitado, ...p }) => p); }), 'CAMPO', `falta ${campo}`);
  }
  assert.equal(codigo(enProyecto('009', () => ({ extra: null }))), 'CAMPO');
});

// ---- dueno ----
test('dueno: los cuatro de la lista cerrada existen y, en una fila de desarrollo, solo pasa el dueno de su id (el cruce completo esta en monitor6-dueno-id.test.mjs)', () => {
  assert.equal(codigo(enProyecto('009', () => ({ dueno: DUENO_DE_PROYECTO['009'] }))), 'OK');
  for (const d of [...DUENOS, null].filter((x) => x !== DUENO_DE_PROYECTO['009'])) assert.equal(codigo(enProyecto('009', () => ({ dueno: d }))), 'CONDICION', String(d));
});

test('dueno: cualquier otro texto es LISTA (variantes de mayuscula y tilde, nombres, montos, rutas, HTML); un valor que no es texto, TIPO', () => {
  const malos = ['Fábrica pi', 'FÁBRICA PI', 'Fabrica PI', 'Fábrica PI ', 'Fábrica Cerebro\n', 'Fábrica Social', 'Dirección', 'Fulano Inventado', '$1.234,56', '/Users/x/y', '<img src=x onerror=alert(1)>', '', 'Fábrica Vigía · Fulano'];
  for (const d of malos) assert.equal(codigo(enProyecto('009', () => ({ dueno: d }))), 'LISTA', JSON.stringify(d));
  for (const d of [7, true, ['Fábrica PI'], { n: 1 }]) assert.equal(codigo(enProyecto('009', () => ({ dueno: d }))), 'TIPO', JSON.stringify(d));
});

// ---- fase ----
test('fase: las seis formas cerradas, con cada letra de A a F, y null pasan', () => {
  for (const f of FASES_BUENAS) assert.equal(codigo(enProyecto('009', () => ({ fase: f }))), 'OK', f);
  for (const l of LETRAS) {
    for (const f of [`Fase ${l}`, `Fase ${l} en construcción`, `Arranque · fase ${l}`, `Arranque · fase ${l} en construcción`]) assert.equal(codigo(enProyecto('009', () => ({ fase: f }))), 'OK', f);
  }
  assert.equal(codigo(enProyecto('009', () => ({ fase: null }))), 'OK');
});

test('fase: toda forma fuera de las cerradas es FORMATO (texto agregado, otra letra, mayusculas, espacios, sin tilde, saltos de linea, HTML, nombres, montos, rutas)', () => {
  const malas = [
    'Fase A en construcción por Fulano', 'Fase G', 'Fase a', 'FASE A', 'Fase AB', 'Fase A1', 'Fase', 'Fase  A', ' Fase A', 'Fase A ', 'fase A', 'Arranque · Fase A', 'Arranque - fase A',
    'Arranque ·fase A', 'Arranque · fase', 'Arranque2', 'Arranque.', 'Arranque pausado', 'Fase A en construccion', 'Fase A en Construcción', 'Fase A en construcción.', 'Fase A en construcciónes',
    'Fase A\nFase B', 'Fase A\n', 'Fase A\r\n', 'Fase A\u2028', 'Fase A\x00', 'Fase\u00a0A', 'Fase \u0391', 'Fase A\u200b', '<script>alert(1)</script>', 'Fase A <b>x</b>', 'Fase A $1.234,56',
    'Fase A /Users/x/y', 'Fase A 07-03 09:40', '07-03 Fase A', 'Construcción', '',
  ];
  for (const f of malas) assert.equal(codigo(enProyecto('009', () => ({ fase: f }))), 'FORMATO', JSON.stringify(f));
  for (const f of [7, false, ['Fase A'], { f: 1 }]) assert.equal(codigo(enProyecto('009', () => ({ fase: f }))), 'TIPO', JSON.stringify(f));
});

test('fase: un texto largo (hasta 1 MB, inclusive con la forma buena al comienzo) se rechaza sin colgarse', () => {
  for (const largo of [`Fase A en construcción${' x'.repeat(MAX_REGISTRO)}`, 'Fase A'.repeat(MAX_REGISTRO), `Arranque · fase B${'\n'.repeat(MAX_REGISTRO)}`, 'a'.repeat(UN_MB)]) {
    const t0 = Date.now();
    const c = codigo(enProyecto('009', () => ({ fase: largo })));
    assert.ok(['RANGO', 'FORMATO', 'TAMANO'].includes(c), c);
    assert.ok(Date.now() - t0 < TOPE_TIEMPO_MS);
  }
});

// ---- siguiente ----
test('siguiente: «PR n» y «PR n de la fase X» (n de 1 a 9999, X de A a F) y null pasan', () => {
  for (const s of SIGUIENTES_BUENOS) assert.equal(codigo(enProyecto('009', () => ({ siguiente: s }))), 'OK', s);
  for (const l of LETRAS) assert.equal(codigo(enProyecto('009', () => ({ siguiente: `PR 2 de la fase ${l}` }))), 'OK', l);
  assert.equal(codigo(enProyecto('009', () => ({ siguiente: null }))), 'OK');
});

test('siguiente: toda otra forma es FORMATO (cero, mas de 4 cifras, ceros a la izquierda, minusculas, letra G, texto agregado, saltos de linea, HTML)', () => {
  const malos = [
    'PR 0', `PR ${9999 + 1}`, 'PR 01', 'PR 007', 'pr 1', 'Pr 1', 'PR1', 'PR  1', 'PR -1', 'PR 1.5', 'PR 1 de la fase G', 'PR 1 de la fase a', 'PR 1 de la Fase A', 'PR 1 de fase A', 'PR 1 de la fase AB',
    'PR 1 de la fase A y B', 'PR 1 por Fulano', 'PR 1 ', ' PR 1', 'PR 1\n', 'PR 1\nPR 2', 'PR 1\u2028', 'PR\u00a01', 'PR 1 de la fase A\u200b', 'PR #1', 'PR 12 $1.234,56', '<script>x</script>', 'PR <b>1</b>', 'Siguiente PR 1', '1', '',
  ];
  for (const s of malos) assert.equal(codigo(enProyecto('009', () => ({ siguiente: s }))), 'FORMATO', JSON.stringify(s));
  for (const s of [1, true, ['PR 1'], { s: 1 }]) assert.equal(codigo(enProyecto('009', () => ({ siguiente: s }))), 'TIPO', JSON.stringify(s));
});

test('siguiente: un texto largo se rechaza sin colgarse', () => {
  for (const largo of [`PR 1 de la fase A${' x'.repeat(MAX_REGISTRO)}`, '9'.repeat(UN_MB), `PR ${'9'.repeat(MAX_REGISTRO)}`]) {
    const t0 = Date.now();
    const c = codigo(enProyecto('009', () => ({ siguiente: largo })));
    assert.ok(['RANGO', 'FORMATO', 'TAMANO'].includes(c), c);
    assert.ok(Date.now() - t0 < TOPE_TIEMPO_MS);
  }
});

// ---- solo filas de desarrollo ----
test('las filas que no son de desarrollo (otras filas del TABLERO e INV) llevan dueno, fase y siguiente en null: un valor de lista cerrada ahi es CONDICION', () => {
  const ids = base().proyectos.filter((p) => p.codigo === '').map((p) => p.id);
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    assert.equal(codigo(enProyecto(id, () => ({ dueno: 'Fábrica PI' }))), 'CONDICION', `dueno en ${id}`);
    assert.equal(codigo(enProyecto(id, () => ({ fase: 'Fase A' }))), 'CONDICION', `fase en ${id}`);
    assert.equal(codigo(enProyecto(id, () => ({ siguiente: 'PR 1' }))), 'CONDICION', `siguiente en ${id}`);
  }
});

test('fase y siguiente conviven con una etapa SIN_DATO (el contrato no inventa etapa): la fila pasa y la etapa sigue en null', () => {
  const c = codigo(enProyecto('002', () => ({ fase: 'Arranque · fase A en construcción', siguiente: 'PR 1 de la fase A' })));
  assert.equal(c, 'OK');
  const m = base();
  m.proyectos = m.proyectos.map((p) => (p.id === '009' ? { ...p, etapa: { valor: null, origen: 'sin_dato', hace_min: null }, fase: 'Fase B en construcción' } : p));
  const r = validar(m);
  assert.equal(r.ok, true, r.codigo);
  assert.equal(r.monitor.proyectos.find((p) => p.id === '009').fase, 'Fase B en construcción');
});

test('un monitor.json con un nombre de persona, un monto o una ruta en cualquiera de los tres campos no pasa en ninguna fila', () => {
  const hostiles = ['Fulano de Tal', 'Se pagan $9.876.543', '/Users/fulano/privado/ficha.md', '<script>fetch("x")</script>', 'Fase A en construcción por Fulano'];
  for (const campo of ['dueno', 'fase', 'siguiente']) {
    for (const h of hostiles) {
      for (const id of base().proyectos.map((p) => p.id)) assert.equal(codigo(enProyecto(id, () => ({ [campo]: h }))) === 'OK', false, `${campo} ${h} en ${id}`);
    }
  }
});
