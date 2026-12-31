// La etapa de 009 usa el despliegue ACTIVO (el que da `deps.leerDespliegueActivo`, de `despliegues.mjs`) y NO el mas nuevo de `leidos.despliegues`:
//  - `derivarMonitor({despliegueActivo})`: el activo alimenta SOLO la etapa de [009]; sin el (ausente, null o de forma rara) [009] queda SIN despliegue
//    (nunca el mas nuevo de la lista de eventos); un activo con hora futura no cuenta.
//  - Los eventos, el pulso, el historial, la foto y `contadores.en_revision` siguen con `leidos.despliegues` (sin cambio).
//  - `compuertaMonitor` llama a `deps.leerDespliegueActivo(ahoraMs)`; sin la funcion, o ante una falla, un lanzamiento o una forma rara: sin dato.
// Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = Date.parse('2027-03-18T16:00:00Z');
const PUNTA = '1d4f8a2c6e90b3175d2a9c48f6e01b73a5c9d824';
const HACE_ACTIVA = 3 * 24 * 60 + 11; // la activa: la carpeta vieja, de unos 3 dias
const HACE_NUEVA = 37; // otra carpeta, mas nueva, sin activar
const HACE_COMMIT_ENTRE = 17 * 60 + 23; // posterior a la activa y anterior a la nueva
const HACE_COMMIT_ANTES = 5 * 24 * 60 + 29; // anterior a la activa
const HACE_REVISION = 13;
const CARPETA_009 = '009-2026-CEREBRO-IDC';
const SHA_ACTIVA = '3c9e7a1d5b42';

const hace = (min) => AHORA - min * MINUTO_MS;
const ultimo = (min, carpeta = CARPETA_009) => ({ repo: 'codigo', carpeta, ms: hace(min), autoSync: false });
const activo = (min) => ({ ms: hace(min), producto: 'cerebro', sha12: SHA_ACTIVA });
const eventoDespliegue = (min) => ({ ms: hace(min), producto: 'cerebro', tipo: 'DESPLIEGUE', texto: '8d0f2b6e91a7' });
const leidos = ({ commits = [], despliegues = [], registros = [] } = {}) => congelar({
  bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues,
  sesiones: { registros, mensajes: [], actividad: {} },
});
const monitor = ({ despliegueActivo, ultimosCommits, version008 = null, ...datos } = {}) => derivarMonitor({
  leidos: leidos(datos), ultimosCommits, version008, ...(despliegueActivo === undefined ? {} : { despliegueActivo }), ahoraMs: AHORA,
}).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };

test('PRUEBA CLAVE: activa vieja y una carpeta mas nueva sin activar: un commit posterior a la vieja y anterior a la nueva da INTEGRA', () => {
  const m = monitor({
    despliegueActivo: activo(HACE_ACTIVA), despliegues: [eventoDespliegue(HACE_NUEVA)], ultimosCommits: [ultimo(HACE_COMMIT_ENTRE)],
  });
  assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_ENTRE });
  valida(m);
});

test('con la activa vieja y la mas nueva sin activar, sin commit posterior la etapa es DESPLIEGUE con la antiguedad de la ACTIVA', () => {
  const m = monitor({ despliegueActivo: activo(HACE_ACTIVA), despliegues: [eventoDespliegue(HACE_NUEVA)], ultimosCommits: [ultimo(HACE_COMMIT_ANTES)] });
  assert.deepEqual(fila(m, '009').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_ACTIVA });
  valida(m);
});

test('sin despliegue activo (ausente, null o de forma rara) [009] queda SIN despliegue aunque la lista de eventos traiga uno: nunca el mas nuevo; con commit tambien SIN_DATO (no INTEGRA)', () => {
  const formas = [undefined, null, 'no es objeto', 7, [], {}, { ms: Number.NaN, producto: 'cerebro' }, { ms: 'ayer', producto: 'cerebro' }, { producto: 'cerebro' }];
  for (const despliegueActivo of formas) {
    const sinCommit = monitor({ despliegueActivo, despliegues: [eventoDespliegue(HACE_NUEVA)] });
    assert.deepEqual(fila(sinCommit, '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null }, JSON.stringify(despliegueActivo));
    const conCommit = monitor({ despliegueActivo, despliegues: [eventoDespliegue(HACE_NUEVA)], ultimosCommits: [ultimo(HACE_COMMIT_ANTES)] });
    assert.deepEqual(fila(conCommit, '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null }, `${JSON.stringify(despliegueActivo)} con commit`);
  }
});

test('un despliegue activo con hora futura no cuenta (igual que un commit futuro): sin otro dato SIN_DATO; con commit, tambien SIN_DATO (un activo futuro es sin despliegue conocido)', () => {
  const futuro = { ms: AHORA + HORA_MS + 7, producto: 'cerebro', sha12: SHA_ACTIVA };
  assert.deepEqual(fila(monitor({ despliegueActivo: futuro }), '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.deepEqual(fila(monitor({ despliegueActivo: futuro, ultimosCommits: [ultimo(HACE_COMMIT_ANTES)] }), '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
});

test('el activo solo da etapa a [009]: [002], [006], [007] y [008] no lo ven (008 sigue con la salud)', () => {
  const m = monitor({ despliegueActivo: activo(HACE_ACTIVA), version008: { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_NUEVA) } });
  for (const id of ['002', '006', '007']) assert.deepEqual(fila(m, id).etapa, { valor: null, origen: 'sin_dato', hace_min: null }, id);
  assert.deepEqual(fila(m, '008').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_NUEVA });
  assert.deepEqual(fila(m, '009').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_ACTIVA });
  valida(m);
});

test('los eventos, el pulso y el historial NO cambian: siguen saliendo de `leidos.despliegues`, con o sin activo', () => {
  const base = derivarMonitor({ leidos: leidos({ despliegues: [eventoDespliegue(HACE_REVISION)] }), ahoraMs: AHORA });
  const con = derivarMonitor({ leidos: leidos({ despliegues: [eventoDespliegue(HACE_REVISION)] }), despliegueActivo: activo(HACE_ACTIVA), ahoraMs: AHORA });
  assert.ok(base.monitor.eventos.some((e) => e.tipo === 'DESPLIEGUE'), 'el evento del despliegue mas nuevo sale en la tira');
  assert.deepEqual(con.monitor.eventos, base.monitor.eventos);
  assert.deepEqual(con.monitor.pulso, base.monitor.pulso);
  assert.deepEqual(con.monitor.contadores, base.monitor.contadores);
  assert.deepEqual(con.historial, base.historial);
});

test('`en_revision` no cambia: sigue contando la lista de eventos (tambien un despliegue futuro) y no mira el activo', () => {
  const registros = [{ rol: 'desarrollo_cerebro', proyecto: '009', ms: hace(HACE_REVISION), etapas: { REVISION: hace(HACE_REVISION) }, ahora: null }];
  assert.equal(monitor({ registros }).contadores.en_revision, 1);
  assert.equal(monitor({ registros, despliegueActivo: activo(1) }).contadores.en_revision, 1, 'un activo posterior a la REVISION no la apaga');
  assert.equal(monitor({ registros, despliegues: [eventoDespliegue(1)] }).contadores.en_revision, 0, 'un despliegue posterior de la lista de eventos si (conducta de la base)');
  const futuro = { ms: AHORA + MINUTO_MS, producto: 'cerebro', tipo: 'DESPLIEGUE', texto: '8d0f2b6e91a7' };
  assert.equal(monitor({ registros, despliegues: [futuro] }).contadores.en_revision, 0, 'un despliegue futuro de la lista sigue contando para el contador');
});

// ---- el cableado de la compuerta ----

const entregas = () => { const e = []; return { e, entregarMonitor: async (bytes) => { e.push(JSON.parse(bytes.toString('utf8'))); return { ok: true }; } }; };
const compuerta = async (deps, datos = {}) => {
  const { e, entregarMonitor } = entregas();
  const r = await compuertaMonitor({ leidos: leidos(datos), ahoraMs: AHORA, deps: { entregarMonitor, ...deps } });
  assert.equal(r.ok, true);
  return e[0];
};
const etapa009 = (m) => fila(m, '009').etapa;
const SIN_ETAPA = { valor: null, origen: 'sin_dato', hace_min: null };

test('la compuerta pide el activo con ahoraMs y la etapa lo usa; la lista de eventos no la mueve', async () => {
  const pedidos = [];
  const m = await compuerta({
    leerDespliegueActivo: async (ahoraMs) => { pedidos.push(ahoraMs); return { ok: true, valor: activo(HACE_ACTIVA) }; },
  }, { despliegues: [eventoDespliegue(HACE_NUEVA)] });
  assert.deepEqual(pedidos, [AHORA]);
  assert.deepEqual(etapa009(m), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_ACTIVA });
});

test('la compuerta: sin la funcion, con valor null, con {ok:false}, con una excepcion o con otra forma: sin dato de despliegue (nunca la mas nueva)', async () => {
  const datos = { despliegues: [eventoDespliegue(HACE_NUEVA)] };
  const casos = [
    {}, { leerDespliegueActivo: async () => ({ ok: true, valor: null }) }, { leerDespliegueActivo: async () => ({ ok: false }) },
    { leerDespliegueActivo: async () => { throw new Error('boom'); } }, { leerDespliegueActivo: () => { throw new Error('boom'); } },
    { leerDespliegueActivo: async () => null }, { leerDespliegueActivo: async () => 'x' }, { leerDespliegueActivo: async () => ({ ok: true, valor: 'x' }) },
    { leerDespliegueActivo: async () => ({ ok: true, valor: { ms: Number.NaN, producto: 'cerebro' } }) },
    { leerDespliegueActivo: async () => ({ ok: true, valor: { ms: -5, producto: 'cerebro' } }) },
    { leerDespliegueActivo: 'no es funcion' },
  ];
  for (const deps of casos) assert.deepEqual(etapa009(await compuerta(deps, datos)), SIN_ETAPA, String(Object.keys(deps)));
});

test('la compuerta: una falla del lector del activo no corta el monitor ni cambia lo demas', async () => {
  const datos = { despliegues: [eventoDespliegue(HACE_REVISION)] };
  const con = await compuerta({ leerDespliegueActivo: async () => { throw new Error('boom'); } }, datos);
  const sin = await compuerta({ leerDespliegueActivo: async () => ({ ok: true, valor: activo(HACE_ACTIVA) }) }, datos);
  assert.deepEqual(con.eventos, sin.eventos);
  assert.deepEqual(con.contadores, sin.contadores);
  assert.deepEqual(con.pulso, sin.pulso);
});
