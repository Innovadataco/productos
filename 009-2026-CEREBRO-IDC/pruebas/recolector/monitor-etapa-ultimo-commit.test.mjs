// Etapa por ULTIMO commit en main, sin ventana de 24 h (solo la etapa: no toca eventos, pulso, foto ni `en_revision`), y despliegue con hora futura que no cuenta.
//  - `derivarMonitor({ultimosCommits})`: el ultimo commit de cada carpeta (lo que da `ultimos-commits.mjs`) alimenta SOLO a `etapaDe`.
//  - Sin `ultimosCommits` (nulo o ausente) la etapa sigue saliendo de los commits de 24 h de la corrida, como antes.
//  - `compuertaMonitor` llama a `deps.leerUltimosCommits(ahoraMs, {punta})`; una falla o una forma rara no corta nada: respaldo a la ventana.
// Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { etapaDe } from '../../recolector/monitor-etapas.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const MS = 1;
const PUNTA = '7f3a9c1d52be0f4e91a6b3c8d27e5a1094fb6c83';
const HACE_COMMIT_VIEJO = 25 * 60 + 13; // unas 25 h: fuera de la ventana de 24 h
const HACE_COMMIT_MUY_VIEJO = 6 * 24 * 60 + 17;
const HACE_DESPLIEGUE = 4310;
const HACE_REVISION = 13;
const HACE_POSTERIOR = 5;
const CARPETA = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC', '010': '010-2026-VIGIA-SOCIAL',
};

const hace = (min) => AHORA - min * MINUTO_MS;
const ultimo = (id, min, extra = {}) => ({ repo: 'codigo', carpeta: CARPETA[id], ms: hace(min), autoSync: false, ...extra });
const leidos = ({ commits = [], despliegues = [], registros = [], puntas = { codigo: PUNTA } } = {}) => congelar({
  bandeja: [], historial: [], commits: { commits, puntas }, despliegues,
  sesiones: { registros, mensajes: [], actividad: {} },
});
// `despliegueActivo`: el despliegue ACTIVO de [009] (la carpeta del plist del recolector); sin el, [009] queda sin despliegue conocido y su etapa es SIN_DATO.
const monitor = ({ ultimosCommits, version008 = null, despliegueActivo = null, ...datos } = {}) => derivarMonitor({ leidos: leidos(datos), ultimosCommits, version008, despliegueActivo, ahoraMs: AHORA }).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };
const despliegue009 = (min) => ({ ms: hace(min), producto: 'cerebro' });
const activo009 = (min) => ({ ms: hace(min) });

test('(a) un commit de 25 h posterior al despliegue da INTEGRA con su antiguedad en 008 y 009 (con la ventana de 24 h daba DESPLIEGUE); 002, 006 y 007 siguen SIN_DATO', () => {
  const m = monitor({
    ultimosCommits: ['002', '006', '007', '008', '009'].map((id) => ultimo(id, HACE_COMMIT_VIEJO)),
    despliegues: [despliegue009(HACE_DESPLIEGUE)], despliegueActivo: activo009(HACE_DESPLIEGUE), version008: { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_DESPLIEGUE) },
  });
  for (const id of ['008', '009']) {
    assert.deepEqual(fila(m, id).etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_VIEJO }, id);
  }
  for (const id of ['002', '006', '007']) assert.equal(fila(m, id).etapa.valor, null, `${id}: sin fuente de despliegues, SIN_DATO`);
  valida(m);
});

test('(a2) un commit de 6 dias posterior al despliegue sigue siendo INTEGRA; si el despliegue es posterior, DESPLIEGUE', () => {
  const sin = monitor({ ultimosCommits: [ultimo('009', HACE_COMMIT_MUY_VIEJO)], despliegueActivo: activo009(HACE_COMMIT_MUY_VIEJO + 60) });
  assert.deepEqual(fila(sin, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_MUY_VIEJO });
  const desplegado = monitor({ ultimosCommits: [ultimo('009', HACE_COMMIT_MUY_VIEJO)], despliegueActivo: activo009(HACE_COMMIT_VIEJO) });
  assert.deepEqual(fila(desplegado, '009').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_COMMIT_VIEJO });
});

test('(b) sin ultimosCommits (ausente, null o ninguna lista) la etapa sale de los commits de 24 h como antes', () => {
  for (const ultimosCommits of [undefined, null, 'no es lista', {}]) {
    const m = monitor({ ultimosCommits, commits: [ultimo('009', HACE_POSTERIOR)], despliegueActivo: activo009(HACE_DESPLIEGUE) });
    assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_POSTERIOR }, String(ultimosCommits));
    assert.equal(fila(monitor({ ultimosCommits }), '009').etapa.valor, null);
  }
});

test('(b2) con los dos, manda el commit MAS RECIENTE de los dos (una punta nueva que aun no esta en el lector no retrocede la etapa)', () => {
  const activo = activo009(HACE_DESPLIEGUE);
  const m = monitor({ ultimosCommits: [ultimo('009', HACE_COMMIT_VIEJO)], commits: [ultimo('009', HACE_POSTERIOR)], despliegueActivo: activo });
  assert.equal(fila(m, '009').etapa.hace_min, HACE_POSTERIOR);
  const al_reves = monitor({ ultimosCommits: [ultimo('009', HACE_POSTERIOR)], commits: [ultimo('009', HACE_COMMIT_VIEJO)], despliegueActivo: activo });
  assert.equal(fila(al_reves, '009').etapa.hace_min, HACE_POSTERIOR);
});

test('(c) el ultimo commit alimenta SOLO la etapa: eventos, pulso, historial y contadores no cambian', () => {
  const base = derivarMonitor({ leidos: leidos({ commits: [ultimo('009', HACE_POSTERIOR)] }), ahoraMs: AHORA });
  const con = derivarMonitor({ leidos: leidos({ commits: [ultimo('009', HACE_POSTERIOR)] }), ultimosCommits: ['002', '006', '007', '008', '009'].map((id) => ultimo(id, HACE_COMMIT_VIEJO)), ahoraMs: AHORA });
  assert.deepEqual(con.monitor.eventos, base.monitor.eventos);
  assert.deepEqual(con.monitor.pulso, base.monitor.pulso);
  assert.deepEqual(con.monitor.contadores, base.monitor.contadores);
  assert.deepEqual(con.historial, base.historial);
  const sinEtapa = (m) => m.proyectos.map(({ etapa: _etapa, ...resto }) => resto);
  assert.deepEqual(sinEtapa(con.monitor), sinEtapa(base.monitor));
});

test('(d) `en_revision` queda identico: un ultimo commit POSTERIOR a la REVISION (que la ventana no trae) no lo apaga', () => {
  const registros = [{ rol: 'desarrollo_cerebro', proyecto: '009', ms: hace(HACE_REVISION), etapas: { REVISION: hace(HACE_REVISION) }, ahora: null }];
  assert.equal(monitor({ registros }).contadores.en_revision, 1);
  const conUltimo = monitor({ registros, ultimosCommits: [ultimo('009', HACE_POSTERIOR)], despliegueActivo: activo009(HACE_DESPLIEGUE) });
  assert.equal(conUltimo.contadores.en_revision, 1, 'el contador no ve el ultimo commit');
  assert.equal(fila(conUltimo, '009').etapa.valor, 'INTEGRA', 'pero la etapa si');
  assert.equal(monitor({ registros, commits: [ultimo('009', HACE_POSTERIOR)] }).contadores.en_revision, 0, 'con el commit en la ventana de siempre, el contador conserva su conducta de la base');
});

test('(e) un ultimo commit de auto-sync, de otro repo, sin carpeta, de otra carpeta o del futuro no cuenta', () => {
  const malos = [
    ultimo('009', HACE_COMMIT_VIEJO, { autoSync: true }), ultimo('009', HACE_COMMIT_VIEJO, { repo: 'gestion' }), ultimo('009', HACE_COMMIT_VIEJO, { carpeta: null }),
    ultimo('008', HACE_COMMIT_VIEJO), { ...ultimo('009', 0), ms: AHORA + MS }, { ...ultimo('009', 0), ms: Number.NaN },
  ];
  for (const c of malos) assert.equal(fila(monitor({ ultimosCommits: [c] }), '009').etapa.valor, null, JSON.stringify(c));
});

test('(e2) el etapaDe de siempre ve el ultimo commit sin ventana: 25 h dan INTEGRA con la edad del commit', () => {
  const r = etapaDe({ proyecto: '009', commits: [ultimo('009', HACE_COMMIT_VIEJO)], despliegues: [despliegue009(HACE_DESPLIEGUE)], ahoraMs: AHORA });
  assert.deepEqual(r, { etapa: 'INTEGRA', origen: 'dato', edadMs: HACE_COMMIT_VIEJO * MINUTO_MS });
});

// ---- 2c · un despliegue con hora futura no cuenta para la etapa (BAJO-2 de seguridad) ----

test('(f) un despliegue con hora futura se ignora: sin otro dato, SIN_DATO; con uno anterior, manda el anterior', () => {
  const futuro = { ms: AHORA + HORA_MS, producto: 'cerebro' };
  assert.deepEqual(etapaDe({ proyecto: '009', commits: [], despliegues: [futuro], ahoraMs: AHORA }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
  const r = etapaDe({ proyecto: '009', commits: [], despliegues: [futuro, despliegue009(HACE_DESPLIEGUE)], ahoraMs: AHORA });
  assert.deepEqual(r, { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: HACE_DESPLIEGUE * MINUTO_MS });
});

test('(f2) un despliegue futuro no tapa a un commit posterior al despliegue anterior; sin otro despliegue conocido, la etapa es SIN_DATO (no INTEGRA)', () => {
  const futuro = { ms: AHORA + MS, producto: 'cerebro' };
  const r = etapaDe({ proyecto: '009', commits: [ultimo('009', HACE_COMMIT_VIEJO)], despliegues: [futuro, despliegue009(HACE_DESPLIEGUE)], ahoraMs: AHORA });
  assert.deepEqual(r, { etapa: 'INTEGRA', origen: 'dato', edadMs: HACE_COMMIT_VIEJO * MINUTO_MS });
  const sin = etapaDe({ proyecto: '009', commits: [ultimo('009', HACE_COMMIT_VIEJO)], despliegues: [futuro], ahoraMs: AHORA });
  assert.deepEqual(sin, { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
});

test('(f3) el borde: un despliegue justo en ahoraMs cuenta; 1 ms despues no', () => {
  assert.equal(etapaDe({ proyecto: '009', commits: [], despliegues: [{ ms: AHORA, producto: 'cerebro' }], ahoraMs: AHORA }).etapa, 'DESPLIEGUE');
  assert.equal(etapaDe({ proyecto: '009', commits: [], despliegues: [{ ms: AHORA + MS, producto: 'cerebro' }], ahoraMs: AHORA }).etapa, 'SIN_DATO');
});

test('(f4) en el monitor, el despliegue futuro de 009 (carpeta) y el de 008 (salud) no salen como etapa', () => {
  const m = monitor({ despliegues: [{ ms: AHORA + HORA_MS, producto: 'cerebro' }], version008: { version: '7f3a9c1d52be', desplegadoMs: AHORA + MINUTO_MS } });
  assert.deepEqual(fila(m, '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.deepEqual(fila(m, '008').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  valida(m);
});

// ---- el cableado de la compuerta ----

const entregas = () => { const e = []; return { e, entregarMonitor: async (bytes) => { e.push(JSON.parse(bytes.toString('utf8'))); return { ok: true }; } }; };
// Por omision la compuerta trae un despliegue activo de [009] viejo (el despliegue conocido que necesita su etapa).
const compuerta = async (deps, datos = {}) => {
  const { e, entregarMonitor } = entregas();
  const leerDespliegueActivo = async () => ({ ok: true, valor: { ms: hace(HACE_DESPLIEGUE), producto: 'cerebro', sha12: '3c9e7a1d5b42' } });
  const r = await compuertaMonitor({ leidos: leidos(datos), ahoraMs: AHORA, deps: { entregarMonitor, leerDespliegueActivo, ...deps } });
  assert.equal(r.ok, true);
  return e[0];
};

test('(g) la compuerta pide el ultimo commit con la punta de main que ya leyo el recolector y lo usa solo para la etapa', async () => {
  const pedidos = [];
  const m = await compuerta({ leerUltimosCommits: async (ahoraMs, contexto) => { pedidos.push([ahoraMs, contexto]); return { ok: true, valor: [ultimo('009', HACE_COMMIT_VIEJO)] }; } });
  assert.deepEqual(pedidos, [[AHORA, { punta: PUNTA }]]);
  assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_VIEJO });
});

test('(g2) sin punta conocida en la corrida, la compuerta pide el commit sin punta (el lector lee la suya)', async () => {
  const pedidos = [];
  await compuerta({ leerUltimosCommits: async (ahoraMs, contexto) => { pedidos.push(contexto); return { ok: true, valor: [] }; } }, { puntas: {} });
  assert.deepEqual(pedidos, [{ punta: null }]);
});

test('(g3) una falla, una excepcion, una forma rara o la ausencia del lector NO cortan el monitor: la etapa sale de la ventana de 24 h', async () => {
  const comunes = { commits: [ultimo('009', HACE_POSTERIOR)] };
  const lectores = [
    undefined, async () => ({ ok: false }), async () => { throw new Error('x'); }, async () => null, async () => ({ ok: true, valor: 'no es lista' }), async () => ({ ok: true }),
  ];
  for (const leerUltimosCommits of lectores) {
    const m = await compuerta({ leerUltimosCommits }, comunes);
    assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_POSTERIOR });
  }
});

test('(g4) un lector que da elementos con mala forma (no objetos, sin carpeta, ms no finito) no rompe la etapa de los demas', async () => {
  const valor = [null, 'x', 7, { repo: 'codigo' }, { repo: 'codigo', carpeta: CARPETA['009'], ms: 'ayer' }, ultimo('010', HACE_COMMIT_VIEJO)];
  const m = await compuerta({ leerUltimosCommits: async () => ({ ok: true, valor }) });
  assert.equal(fila(m, '010').etapa.valor, 'INTEGRA');
  assert.equal(fila(m, '009').etapa.valor, 'DESPLIEGUE', 'el elemento de mala forma de 009 no cuenta: queda el despliegue activo');
});
