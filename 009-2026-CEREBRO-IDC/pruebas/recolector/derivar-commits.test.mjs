import test from 'node:test';
import assert from 'node:assert/strict';
import { saturar, productoDeCarpeta, eventosCommit, commitsHoy } from '../../recolector/derivar.mjs';
import { eventoValido } from '../../recolector/estado.mjs';
import { inicioDiaBogota } from '../../recolector/tiempo.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const MIN = MINUTO_MS;
const PI = '002-2026-PROTECCION-INFANTIL';
const c = (repo, ms, carpeta = null, autoSync = false) => ({ repo, ms, carpeta, autoSync });
const nuevos = (commits, corteMs = AHORA - 15 * MIN) => eventosCommit({ commits, corteMs, ahoraMs: AHORA });

test('saturar: devuelve el tope cuando el numero lo pasa, y el numero si no', () => {
  assert.equal(saturar(98, 99), 98);
  assert.equal(saturar(99, 99), 99);
  assert.equal(saturar(100, 99), 99);
  assert.equal(saturar(150, 99), 99);
  assert.equal(saturar(0, 99), 0);
});

test('producto: la primera carpeta de productos da su producto; otra cosa, null', () => {
  const casos = {
    '002-2026-PROTECCION-INFANTIL': 'pi', '006-2026-BI-INTELIGENCIA-NEGOCIO': 'bi', '007-2026-PIWEB': 'piweb',
    '008-2026-INVERSIONES': 'inversiones', '009-2026-CEREBRO-IDC': 'cerebro',
  };
  for (const [carpeta, producto] of Object.entries(casos)) assert.equal(productoDeCarpeta(carpeta), producto, carpeta);
  for (const otra of ['mockups', '.github', '', null, undefined, 5, '009-2026-CEREBRO-IDC-x', '009-2026-cerebro-idc', 'constructor', '__proto__', 'toString']) {
    assert.equal(productoDeCarpeta(otra), null, String(otra));
  }
});

test('commit: se agrupan por repo y producto, con la hora del mas nuevo y la cantidad', () => {
  const eventos = nuevos([
    c('codigo', AHORA - 10 * MIN, PI), c('codigo', AHORA - 5 * MIN, PI), c('codigo', AHORA - 7 * MIN, PI),
    c('codigo', AHORA - 6 * MIN, '008-2026-INVERSIONES'),
  ]);
  assert.equal(eventos.length, 2);
  const pi = eventos.find((e) => e.producto === 'pi');
  assert.deepEqual({ ...pi }, { tipo: 'COMMIT', ms: AHORA - 5 * MIN, de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 3, texto: null, detalle: null });
  const inv = eventos.find((e) => e.producto === 'inversiones');
  assert.deepEqual({ ...inv }, { tipo: 'COMMIT', ms: AHORA - 6 * MIN, de: 'desarrollo_inv', para: 'github', repo: 'codigo', producto: 'inversiones', cantidad: 1, texto: null, detalle: null });
});

test('commit: de segun el producto (pi, bi, piweb -> desarrollo_pi; inversiones; cerebro; sin producto -> null)', () => {
  const eventos = nuevos([
    c('codigo', AHORA - 1 * MIN, '002-2026-PROTECCION-INFANTIL'), c('codigo', AHORA - 2 * MIN, '006-2026-BI-INTELIGENCIA-NEGOCIO'),
    c('codigo', AHORA - 3 * MIN, '007-2026-PIWEB'), c('codigo', AHORA - 4 * MIN, '008-2026-INVERSIONES'),
    c('codigo', AHORA - 5 * MIN, '009-2026-CEREBRO-IDC'), c('codigo', AHORA - 6 * MIN, 'mockups'), c('codigo', AHORA - 7 * MIN, null),
  ]);
  const por = Object.fromEntries(eventos.map((e) => [e.producto, e.de]));
  assert.deepEqual(por, { pi: 'desarrollo_pi', bi: 'desarrollo_pi', piweb: 'desarrollo_pi', inversiones: 'desarrollo_inv', cerebro: 'desarrollo_cerebro', null: null });
  const sinProducto = eventos.find((e) => e.producto === null);
  assert.equal(sinProducto.cantidad, 2);
  for (const e of eventos) assert.equal(e.para, 'github');
});

test('commit: el mismo producto en repos distintos da eventos distintos; gestion y odin no tienen producto', () => {
  const eventos = nuevos([c('codigo', AHORA - MIN, PI), c('gestion', AHORA - 2 * MIN), c('odin', AHORA - 3 * MIN), c('gestion', AHORA - 4 * MIN)]);
  assert.deepEqual(eventos.map((e) => `${e.repo}:${e.producto}:${e.cantidad}:${e.de}`), ['codigo:pi:1:desarrollo_pi', 'gestion:null:2:null', 'odin:null:1:null']);
});

test('commit: solo los posteriores al corte y hasta ahora (el corte exacto no cuenta, ahora si)', () => {
  const eventos = nuevos([
    c('codigo', AHORA - 15 * MIN, PI), c('codigo', AHORA - 15 * MIN + 1, PI), c('gestion', AHORA, null), c('odin', AHORA + 1, null),
  ]);
  assert.deepEqual(eventos.map((e) => `${e.repo}:${e.cantidad}`), ['gestion:1', 'codigo:1']);
});

test('commit: la primera corrida (corte null) toma el corte como ahora menos 24 h: trae los de 24 h y deja fuera los de hace 25 h', () => {
  const lista = [
    c('codigo', AHORA - 23 * HORA_MS, PI), c('codigo', AHORA - 25 * HORA_MS, PI),
    c('gestion', AHORA - 24 * HORA_MS), c('odin', AHORA - HORA_MS),
  ];
  const eventos = nuevos(lista, null);
  assert.deepEqual(eventos.map((e) => `${e.repo}:${e.cantidad}`), ['odin:1', 'codigo:1']);
  assert.deepEqual([...nuevos([c('codigo', AHORA - 25 * HORA_MS, PI)], null)], []);
});

test('commit: la primera corrida agrupa como cualquier otra y satura el grupo en 99', () => {
  const grupo = Array.from({ length: 150 }, (_, i) => c('codigo', AHORA - 5 * HORA_MS + i, PI));
  const eventos = nuevos(grupo, null);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].cantidad, 99);
});

test('commit: un auto-sync de ODIN no es COMMIT pero si suma en commits_hoy', () => {
  const lista = [c('odin', AHORA - 5 * MIN, null, true), c('odin', AHORA - 6 * MIN, null, false)];
  const eventos = nuevos(lista);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].cantidad, 1);
  assert.equal(commitsHoy({ commits: lista, inicioDiaMs: inicioDiaBogota(AHORA) }), 2);
});

test('commit (saturacion): un grupo de 150 commits sale como un solo evento con cantidad 99', () => {
  const grupo = Array.from({ length: 150 }, (_, i) => c('codigo', AHORA - 14 * MIN + i, PI));
  const eventos = nuevos(grupo);
  assert.equal(eventos.length, 1);
  assert.equal(eventos[0].cantidad, 99);
  assert.equal(nuevos(grupo.slice(0, 99))[0].cantidad, 99);
  assert.equal(nuevos(grupo.slice(0, 98))[0].cantidad, 98);
  assert.equal(nuevos(grupo.slice(0, 100))[0].cantidad, 99);
});

test('commit: el orden es del mas nuevo al mas viejo y los eventos son validos para el estado', () => {
  const eventos = nuevos([c('codigo', AHORA - 9 * MIN, PI), c('gestion', AHORA - 2 * MIN), c('odin', AHORA - 5 * MIN)]);
  assert.deepEqual(eventos.map((e) => e.repo), ['gestion', 'odin', 'codigo']);
  for (const e of eventos) assert.equal(eventoValido(e), true);
  assert.ok(Object.isFrozen(eventos));
});

test('commit: la lista vacia o con basura no lanza', () => {
  assert.deepEqual([...nuevos([])], []);
  assert.deepEqual([...eventosCommit({ commits: undefined, corteMs: 1, ahoraMs: AHORA })], []);
});

test('commits_hoy: cuenta desde las 00:00 de Bogota (inclusive) los commits de los tres repos', () => {
  const inicio = inicioDiaBogota(AHORA);
  assert.equal(inicio, Date.parse('2027-01-15T05:00:00Z'));
  const lista = [c('codigo', inicio), c('gestion', inicio - 1), c('odin', inicio + 1), c('codigo', AHORA)];
  assert.equal(commitsHoy({ commits: lista, inicioDiaMs: inicio }), 3);
});

test('commits_hoy (saturacion): 998, 999, 1000 y 1500 dan 998, 999, 999 y 999', () => {
  const inicio = inicioDiaBogota(AHORA);
  const lote = (n) => Array.from({ length: n }, (_, i) => c(['codigo', 'gestion', 'odin'][i % 3], inicio + i));
  for (const [n, esperado] of [[0, 0], [998, 998], [999, 999], [1000, 999], [1500, 999]]) {
    assert.equal(commitsHoy({ commits: lote(n), inicioDiaMs: inicio }), esperado, String(n));
  }
});

// ---------- marca `nuevo` del lector por punta (ronda 3, punto 10) ----------

test('eventosCommit: un commit marcado nuevo cuenta aunque su hora sea anterior al corte', () => {
  const c = { repo: 'codigo', ms: AHORA - 5 * HORA_MS, carpeta: '002-2026-PROTECCION-INFANTIL', autoSync: false, nuevo: true };
  const e = eventosCommit({ commits: [c], corteMs: AHORA - 15 * MIN, ahoraMs: AHORA });
  assert.equal(e.length, 1);
  assert.equal(e[0].cantidad, 1);
});

test('eventosCommit: un commit marcado no nuevo no cuenta aunque su hora sea posterior al corte', () => {
  const c = { repo: 'codigo', ms: AHORA - 5 * MIN, carpeta: '002-2026-PROTECCION-INFANTIL', autoSync: false, nuevo: false };
  assert.deepEqual([...eventosCommit({ commits: [c], corteMs: AHORA - 15 * MIN, ahoraMs: AHORA })], []);
});

test('eventosCommit: a igual hora los repos se ordenan por codigo de caracter, no por la configuracion regional', () => {
  const ms = AHORA - 5 * MIN;
  const orden = (repos) => nuevos(repos.map((repo) => ({ repo, ms, carpeta: null, autoSync: false }))).map((e) => e.repo);
  // localeCompare pondria 'a' antes de 'B'; por codigo de caracter 'B' (66) va antes que 'a' (97).
  assert.deepEqual(orden(['a', 'B']), ['B', 'a']);
  assert.deepEqual(orden(['B', 'a']), ['B', 'a']);
  assert.deepEqual(orden(['odin', 'codigo', 'gestion']), ['codigo', 'gestion', 'odin']);
});
