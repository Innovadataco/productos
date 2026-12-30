// Etapa REAL (monitor-5, sin cambio de contrato; decision del Lider, igual para 008 y 009):
//  - INTEGRA (dato): hay un commit en main (repo de codigo, carpeta del proyecto, sin auto-sync) POSTERIOR al ultimo despliegue; su edad es la del commit.
//  - Sin ese commit: DESPLIEGUE (dato) con la edad del ultimo despliegue.
//  - Sin despliegue conocido ([008] sin valor de salud, [009] sin despliegue activo): SIN_DATO, con o sin commit (cambio de Fabrica Cerebro: no INTEGRA).
//  - 002, 006 y 007 (sin fuente de despliegues): SIEMPRE SIN_DATO, aunque tengan commits (el detalle esta en monitor-etapa-alcance.test.mjs).
//  - El despliegue de [009] es el ACTIVO (`despliegueActivo`, la carpeta del plist del recolector), no el mas nuevo de la lista de despliegues.
//  - PLAN, CONSTRUYE y REVISION ya no se emiten (no hay fuente de PRs ni de ramas); las sesiones siguen alimentando «ahora», `agentes`, el estado y
//    `en_revision` (conducta de siempre, sin cambio: proyectos cuya senal MAS RECIENTE es REVISION vigente). Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { etapaDe } from '../../recolector/monitor-etapas.mjs';
import { MINUTO_MS, ACTIVO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const MS = 1;
const VERSION_008 = '7f3a9c1d52be';
const HACE_DESPLIEGUE = 41;
const HACE_COMMIT = 13;
const HACE_POSTERIOR = 5;
const HACE_COMMIT_VIEJO = 67;
const HACE_DESPLIEGUE_VIEJO = 97;
const PROYECTOS = ['002', '006', '007', '008', '009'];
const CARPETA = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC',
};
const ROL = { '008': 'desarrollo_inv', '009': 'desarrollo_cerebro', '002': 'desarrollo_pi' };
/** Todas las senales de etapa que una sesion inventada puede traer (planner, tdd-guide, git commit, reviewers, gh pr). */
const TODAS_LAS_SENALES = (min) => ({ PLAN: hace(min + 1), CONSTRUYE: hace(min), REVISION: hace(min) });

const hace = (min) => AHORA - min * MINUTO_MS;
const commit = (proyecto, min, extra = {}) => ({ repo: 'codigo', carpeta: CARPETA[proyecto], ms: hace(min), autoSync: false, ...extra });
/** Una sesion con rol, activa hace poco, con las senales de etapa dadas y la ultima llamada un `git commit` por herramienta. */
const sesionActiva = (proyecto, etapas) => ({
  rol: ROL[proyecto], proyecto, ms: hace(1), etapas, ahora: { ms: hace(1), herramienta: 'git commit', objetivo: null },
});
const leidos = ({ commits = [], despliegues = [], registros = [] } = {}) => congelar({
  bandeja: [], historial: [], commits: { commits }, despliegues,
  sesiones: { registros, mensajes: [], actividad: {} },
});
const monitor = (datos, version008 = null, despliegueActivo = null) => derivarMonitor({ leidos: leidos(datos), version008, despliegueActivo, ahoraMs: AHORA }).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };
const desplegado008 = (min) => ({ version: VERSION_008, desplegadoMs: hace(min) });
const despliegue009 = (min) => ({ ms: hace(min), producto: 'cerebro' });
/** Los datos de despliegue de 008 (por la salud) o de 009 (el ACTIVO; y ademas la lista de eventos, que alimenta el contador), para correr la misma prueba en los dos. */
const conDespliegue = (id, min, datos = {}) => (id === '008'
  ? { datos, version008: desplegado008(min), activo: null }
  : { datos: { ...datos, despliegues: [despliegue009(min)] }, version008: null, activo: { ms: hace(min) } });
const correr = (id, min, datos) => { const c = conDespliegue(id, min, datos); return monitor(c.datos, c.version008, c.activo); };

const DESPLIEGUE = { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE };
const INTEGRA = { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT };
const SIN_DATO = { valor: null, origen: 'sin_dato', hace_min: null };

for (const id of ['008', '009']) {
  test(`(a) [${id}] con despliegue y SIN commit: DESPLIEGUE, origen dato, hace_min desde el despliegue`, () => {
    const m = correr(id, HACE_DESPLIEGUE);
    assert.deepEqual(fila(m, id).etapa, DESPLIEGUE);
    valida(m);
  });

  test(`(b) [${id}] con un commit en main DESPUES del despliegue: INTEGRA (dato) con hace_min desde el commit, no desde el despliegue`, () => {
    const m = correr(id, HACE_DESPLIEGUE, { commits: [commit(id, HACE_COMMIT)] });
    assert.deepEqual(fila(m, id).etapa, INTEGRA);
    valida(m);
  });

  test(`(b2) [${id}] con varios commits posteriores manda el MAS RECIENTE; uno anterior al despliegue no lo mueve`, () => {
    const commits = [commit(id, HACE_DESPLIEGUE - 3), commit(id, HACE_COMMIT), commit(id, HACE_COMMIT_VIEJO)];
    assert.equal(fila(correr(id, HACE_DESPLIEGUE, { commits }), id).etapa.hace_min, HACE_COMMIT);
  });

  test(`(c) [${id}] con una sesion activa (tdd-guide, reviewers, git commit por herramienta, gh pr) y SIN commit: sigue DESPLIEGUE`, () => {
    const registros = [sesionActiva(id, TODAS_LAS_SENALES(1))];
    const m = correr(id, HACE_DESPLIEGUE, { registros });
    assert.deepEqual(fila(m, id).etapa, DESPLIEGUE);
    assert.equal(fila(m, id).agentes, 1, 'la sesion sigue contando como agente');
    assert.notEqual(fila(m, id).ahora, null, 'y sigue alimentando la linea «ahora»');
    valida(m);
  });

  test(`(d) [${id}] un commit ANTERIOR al despliegue no cuenta; a la misma hora tampoco, y 1 ms despues si`, () => {
    const antes = correr(id, HACE_DESPLIEGUE, { commits: [commit(id, HACE_COMMIT_VIEJO)] });
    assert.deepEqual(fila(antes, id).etapa, DESPLIEGUE);
    const misma = correr(id, HACE_DESPLIEGUE, { commits: [commit(id, HACE_DESPLIEGUE)] });
    assert.deepEqual(fila(misma, id).etapa, DESPLIEGUE, 'un commit a la misma hora del despliegue no es posterior');
    const despliegues = [{ ms: hace(HACE_DESPLIEGUE), producto: id === '008' ? 'inversiones' : 'cerebro' }];
    const justo = etapaDe({ proyecto: id, registros: [], commits: [{ ...commit(id, 0), ms: hace(HACE_DESPLIEGUE) + MS }], despliegues, ahoraMs: AHORA });
    assert.equal(justo.etapa, 'INTEGRA');
    const antesJusto = etapaDe({ proyecto: id, registros: [], commits: [{ ...commit(id, 0), ms: hace(HACE_DESPLIEGUE) - MS }], despliegues, ahoraMs: AHORA });
    assert.equal(antesJusto.etapa, 'DESPLIEGUE');
  });

  test(`(e) [${id}] sin despliegue conocido y con commit: SIN_DATO (no INTEGRA: no se sabe si ya esta desplegado); sin commit tambien`, () => {
    const con = monitor({ commits: [commit(id, HACE_COMMIT)] });
    assert.deepEqual(fila(con, id).etapa, SIN_DATO);
    const sin = monitor({});
    assert.deepEqual(fila(sin, id).etapa, SIN_DATO);
    valida(con);
    valida(sin);
  });

  test(`(f) [${id}] una sesion con senales PLAN/CONSTRUYE/REVISION y sin commit no cambia la etapa (SIN_DATO ni DESPLIEGUE se mueven)`, () => {
    const registros = [sesionActiva(id, TODAS_LAS_SENALES(1))];
    assert.deepEqual(fila(monitor({ registros }), id).etapa, SIN_DATO);
    assert.deepEqual(fila(correr(id, HACE_DESPLIEGUE, { registros }), id).etapa, DESPLIEGUE);
  });

  test(`(h) [${id}] un commit de auto-sync, de otra carpeta, de otro repo o del futuro no cuenta`, () => {
    const otra = id === '009' ? '008' : '009';
    const malos = [
      commit(id, HACE_COMMIT, { autoSync: true }), commit(otra, HACE_COMMIT), commit(id, HACE_COMMIT, { repo: 'gestion' }),
      commit(id, HACE_COMMIT, { carpeta: null }), { ...commit(id, 0), ms: AHORA + MINUTO_MS },
    ];
    for (const c of malos) {
      assert.deepEqual(fila(correr(id, HACE_DESPLIEGUE, { commits: [c] }), id).etapa, DESPLIEGUE, JSON.stringify(c));
      assert.equal(fila(monitor({ commits: [c] }), id).etapa.valor, null, `sin despliegue: ${JSON.stringify(c)}`);
    }
  });
}

test('(d2) 009 con varios despliegues en la lista: manda el ACTIVO (aqui el mas nuevo); un commit entre el viejo y el activo no cuenta', () => {
  const despliegues = [despliegue009(HACE_DESPLIEGUE_VIEJO), despliegue009(HACE_DESPLIEGUE)];
  const activo = { ms: hace(HACE_DESPLIEGUE) };
  const m = monitor({ despliegues, commits: [commit('009', HACE_COMMIT_VIEJO)] }, null, activo);
  assert.deepEqual(fila(m, '009').etapa, DESPLIEGUE);
  const conCommitNuevo = monitor({ despliegues, commits: [commit('009', HACE_COMMIT_VIEJO), commit('009', HACE_COMMIT)] }, null, activo);
  assert.deepEqual(fila(conCommitNuevo, '009').etapa, INTEGRA);
});

test('(d3) un despliegue de 009 no enciende a 008 ni al reves, y un despliegue sin hora valida no cuenta', () => {
  const m = monitor({ despliegues: [despliegue009(HACE_DESPLIEGUE)] }, desplegado008(HACE_DESPLIEGUE_VIEJO), { ms: hace(HACE_DESPLIEGUE) });
  assert.deepEqual(fila(m, '009').etapa, DESPLIEGUE);
  assert.equal(fila(m, '008').etapa.hace_min, HACE_DESPLIEGUE_VIEJO);
  assert.equal(fila(m, '002').etapa.valor, null);
  assert.deepEqual(fila(monitor({}, null, { ms: Number.NaN }), '009').etapa, SIN_DATO, 'un activo sin hora valida no cuenta');
});

test('(d4) 008 con despliegue desconocido (desde_ms null) y un commit: SIN_DATO (no INTEGRA); sin commit: SIN_DATO', () => {
  const sinHora = { version: VERSION_008, desplegadoMs: null };
  assert.deepEqual(fila(monitor({ commits: [commit('008', HACE_COMMIT)] }, sinHora), '008').etapa, SIN_DATO);
  assert.deepEqual(fila(monitor({}, sinHora), '008').etapa, SIN_DATO);
});

test('(i) 002, 006 y 007 con un commit: SIEMPRE SIN_DATO (el recolector no tiene fuente de sus despliegues); sin commit, SIN_DATO', () => {
  for (const id of ['002', '006', '007']) {
    const con = monitor({ commits: [commit(id, HACE_COMMIT)] });
    assert.deepEqual(fila(con, id).etapa, SIN_DATO, id);
    assert.deepEqual(fila(monitor({}), id).etapa, SIN_DATO, id);
    valida(con);
  }
});

// `en_revision` = proyectos con una sesion en revision en la ultima hora: CONDUCTA DE la base (#1176), sin cambio (se corren tambien contra ese codigo).
// Cuenta el proyecto cuando la senal MAS RECIENTE entre sus sesiones, commits en main y despliegues (con la misma hora, la etapa mas avanzada) es REVISION y tiene <= 60 min.
const ROL_OTRO = { '008': 'fabrica_inv', '009': 'fabrica_cerebro' };

test('(g) en_revision: REVISION como ultima senal, vigente: 1', () => {
  for (const id of ['008', '009']) {
    const registros = [sesionActiva(id, { REVISION: hace(HACE_COMMIT) })];
    const m = correr(id, HACE_DESPLIEGUE_VIEJO, { registros });
    assert.equal(m.contadores.en_revision, 1, id);
    valida(m);
  }
});

test('(g1) en_revision: REVISION vigente con una senal POSTERIOR de otra clase (sesion, commit o despliegue): 0', () => {
  for (const id of ['008', '009']) {
    const sesionPosterior = [sesionActiva(id, { REVISION: hace(HACE_COMMIT), CONSTRUYE: hace(HACE_POSTERIOR) })];
    assert.equal(correr(id, HACE_DESPLIEGUE_VIEJO, { registros: sesionPosterior }).contadores.en_revision, 0, `${id} · sesion`);
    const registros = [sesionActiva(id, { REVISION: hace(HACE_COMMIT) })];
    assert.equal(correr(id, HACE_DESPLIEGUE_VIEJO, { registros, commits: [commit(id, HACE_POSTERIOR)] }).contadores.en_revision, 0, `${id} · commit`);
    assert.equal(correr(id, HACE_POSTERIOR, { registros }).contadores.en_revision, 0, `${id} · despliegue`);
  }
});

test('(g2) en_revision: dos roles del mismo proyecto en revision cuentan 1, no 2', () => {
  for (const id of ['008', '009']) {
    const registros = [sesionActiva(id, { REVISION: hace(HACE_POSTERIOR) }), { ...sesionActiva(id, { REVISION: hace(HACE_COMMIT) }), rol: ROL_OTRO[id] }];
    const m = correr(id, HACE_DESPLIEGUE_VIEJO, { registros });
    assert.equal(m.contadores.en_revision, 1, id);
    assert.equal(fila(m, id).agentes, 2, `${id} · los dos roles siguen contando como agentes`);
  }
});

test('(g3) en_revision: borde de 60 min en ms (a 60 min cuenta, a 60 min + 1 ms no); con la misma hora que un despliegue o un commit, la etapa mas avanzada manda: 0', () => {
  const casos = [{ edadMs: ACTIVO_MS - MS, cuenta: 1 }, { edadMs: ACTIVO_MS, cuenta: 1 }, { edadMs: ACTIVO_MS + MS, cuenta: 0 }];
  for (const id of ['008', '009']) {
    for (const { edadMs, cuenta } of casos) {
      const registro = { rol: ROL[id], proyecto: id, ms: AHORA - edadMs, etapas: { REVISION: AHORA - edadMs }, ahora: null };
      const m = correr(id, HACE_DESPLIEGUE_VIEJO, { registros: [registro] });
      assert.equal(m.contadores.en_revision, cuenta, `${id} · edad ${edadMs} ms`);
    }
    const mismaHoraDespliegue = [sesionActiva(id, { REVISION: hace(HACE_COMMIT) })];
    assert.equal(correr(id, HACE_COMMIT, { registros: mismaHoraDespliegue }).contadores.en_revision, 0, `${id} · misma hora que el despliegue`);
    assert.equal(correr(id, HACE_DESPLIEGUE_VIEJO, { registros: mismaHoraDespliegue, commits: [commit(id, HACE_COMMIT)] }).contadores.en_revision, 0, `${id} · misma hora que un commit`);
    const sinRevision = monitor({ registros: [sesionActiva(id, { PLAN: hace(2), CONSTRUYE: hace(1) })] });
    assert.equal(sinRevision.contadores.en_revision, 0, `${id} · sin senal REVISION`);
  }
});

test('(g4) en_revision cuenta proyectos: dos proyectos con REVISION vigente suman 2; no depende de los commits ni de varios roles', () => {
  const registros = [
    sesionActiva('009', { REVISION: hace(HACE_POSTERIOR) }), { ...sesionActiva('009', { REVISION: hace(3) }), rol: 'fabrica_cerebro' },
    sesionActiva('008', { REVISION: hace(HACE_POSTERIOR) }),
  ];
  assert.equal(monitor({ registros }).contadores.en_revision, 2);
  assert.equal(monitor({ registros, commits: [commit('002', HACE_COMMIT)] }).contadores.en_revision, 2);
});

// Lo NUEVO (no corre contra la base (#1176)): el contador `en_revision` no mueve la etapa publicada, y la etapa publicada no mueve el contador.
test('(g5) la etapa publicada sigue la regla nueva aunque el contador cuente la sesion en revision: DESPLIEGUE, no REVISION', () => {
  for (const id of ['008', '009']) {
    const registros = [sesionActiva(id, { REVISION: hace(HACE_COMMIT) })];
    const m = correr(id, HACE_DESPLIEGUE_VIEJO, { registros });
    assert.equal(m.contadores.en_revision, 1, id);
    assert.deepEqual(fila(m, id).etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE_VIEJO }, id);
    valida(m);
  }
});

test('PLAN, CONSTRUYE y REVISION no se emiten nunca como etapa, con cualquier mezcla de sesiones, commits y despliegues', () => {
  const emitidas = new Set();
  const sesiones = [[], [sesionActiva('009', { PLAN: hace(3) })], [sesionActiva('009', { REVISION: hace(3), CONSTRUYE: hace(3) })]];
  const commits = [[], [commit('009', HACE_COMMIT)], [commit('009', HACE_COMMIT_VIEJO)]];
  const despliegues = [[], [despliegue009(HACE_DESPLIEGUE)]];
  for (const registros of sesiones) for (const c of commits) for (const d of despliegues) {
    emitidas.add(etapaDe({ proyecto: '009', registros, commits: c, despliegues: d, ahoraMs: AHORA }).etapa);
  }
  assert.deepEqual([...emitidas].sort(), ['DESPLIEGUE', 'INTEGRA', 'SIN_DATO']);
  for (const id of PROYECTOS) {
    const r = etapaDe({ proyecto: id, registros: [sesionActiva(id, TODAS_LAS_SENALES(1))], commits: [], despliegues: [], ahoraMs: AHORA });
    assert.equal(r.etapa, 'SIN_DATO', id);
  }
});

test('etapaDe: la edad de INTEGRA es la del commit y la de DESPLIEGUE la del despliegue; nunca es negativa', () => {
  const base = { proyecto: '009', registros: [], ahoraMs: AHORA };
  assert.deepEqual(etapaDe({ ...base, commits: [commit('009', HACE_COMMIT)], despliegues: [despliegue009(HACE_DESPLIEGUE)] }), { etapa: 'INTEGRA', origen: 'dato', edadMs: HACE_COMMIT * MINUTO_MS });
  assert.deepEqual(etapaDe({ ...base, commits: [], despliegues: [despliegue009(HACE_DESPLIEGUE)] }), { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: HACE_DESPLIEGUE * MINUTO_MS });
  assert.equal(etapaDe({ ...base, commits: [], despliegues: [{ ms: AHORA, producto: 'cerebro' }] }).edadMs, 0, 'un despliegue a la hora exacta tiene edad 0');
  // Antes un despliegue con hora futura contaba con edad 0; ahora se ignora (2c, BAJO-2 de seguridad): el detalle esta en monitor-etapa-ultimo-commit.test.mjs.
  assert.deepEqual(etapaDe({ ...base, commits: [], despliegues: [{ ms: AHORA + MINUTO_MS, producto: 'cerebro' }] }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
  assert.deepEqual(etapaDe({ ...base, commits: [], despliegues: [] }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
});

test('un commit de mas de 60 minutos posterior al despliegue sigue dando INTEGRA con su antiguedad (monitor-5: nada se descarta por vieja)', () => {
  const m = monitor({ commits: [commit('009', HACE_COMMIT_VIEJO)] }, null, { ms: hace(HACE_DESPLIEGUE_VIEJO) });
  assert.deepEqual(fila(m, '009').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT_VIEJO });
});
