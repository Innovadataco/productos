// Alcance de la ETAPA (cambio de Fabrica Cerebro): INTEGRA solo donde el despliegue se puede conocer (008 y 009) o se sabe que no existe (010).
//  - 002, 006 y 007 salen SIEMPRE SIN_DATO (el recolector no tiene fuente de despliegues de esos tres), aunque tengan commits en main.
//  - [009] sin despliegue conocido (plist ilegible, sin sha12, carpeta inexistente, sin --launchd o sin --ejecutables, o un activo futuro) es SIN_DATO, no INTEGRA.
//  - [008] sin dato de despliegue (la salud cayo y no hay valor guardado: desde_ms null) es SIN_DATO, no INTEGRA.
//  - Con despliegue conocido, la regla de siempre: commit posterior -> INTEGRA, si no -> DESPLIEGUE. [010] sin despliegue: SIN_DATO sin commit e INTEGRA con commit.
// Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { etapaDe, PROYECTOS_CON_ETAPA, PROYECTOS_CON_DESPLIEGUE_CONOCIBLE } from '../../recolector/monitor-etapas.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = Date.parse('2027-04-06T13:00:00Z');
const PUNTA = '9b2e6d4f81a37c05d1e8a4b2f60c3977e5d1a208';
const HACE_COMMIT = 7 * 60 + 19;
const HACE_DESPLIEGUE_VIEJO = 2 * 24 * 60 + 43;
const HACE_DESPLIEGUE_NUEVO = 3 * 60 + 11;
const CARPETA = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC', '010': '010-2026-VIGIA-SOCIAL',
};
const SIN_ETAPA = { valor: null, origen: 'sin_dato', hace_min: null };
const hace = (min) => AHORA - min * MINUTO_MS;
const ultimo = (id, min) => ({ repo: 'codigo', carpeta: CARPETA[id], ms: hace(min), autoSync: false });
const leidos = () => congelar({ bandeja: [], historial: [], commits: { commits: [], puntas: { codigo: PUNTA } }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } });
const monitor = (datos) => derivarMonitor({ leidos: leidos(), ahoraMs: AHORA, ...datos }).monitor;
const etapa = (m, id) => m.proyectos.find((p) => p.id === id).etapa;
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };
const todosConCommit = () => Object.keys(CARPETA).map((id) => ultimo(id, HACE_COMMIT));

test('las listas cerradas con nombre: etapa en 008, 009 y 010; despliegue conocible en 008 y 009', () => {
  assert.deepEqual([...PROYECTOS_CON_ETAPA], ['008', '009', '010']);
  assert.deepEqual([...PROYECTOS_CON_DESPLIEGUE_CONOCIBLE], ['008', '009']);
});

test('002, 006 y 007 con commits en main salen SIN_DATO (etapaDe y monitor), tambien con otros despliegues presentes', () => {
  for (const id of ['002', '006', '007']) {
    assert.deepEqual(etapaDe({ proyecto: id, commits: [ultimo(id, HACE_COMMIT)], despliegues: [], ahoraMs: AHORA }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null }, id);
  }
  const m = monitor({
    ultimosCommits: todosConCommit(), despliegueActivo: { ms: hace(HACE_DESPLIEGUE_VIEJO) }, version008: { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_DESPLIEGUE_VIEJO) },
  });
  for (const id of ['002', '006', '007']) assert.deepEqual(etapa(m, id), SIN_ETAPA, id);
  valida(m);
});

test('002, 006 y 007 salen SIN_DATO tambien con el commit solo en la ventana de 24 h (respaldo sin `ultimosCommits`)', () => {
  const m = derivarMonitor({ leidos: congelar({ ...leidos(), commits: { commits: ['002', '006', '007'].map((id) => ultimo(id, HACE_COMMIT)), puntas: {} } }), ahoraMs: AHORA }).monitor;
  for (const id of ['002', '006', '007']) assert.deepEqual(etapa(m, id), SIN_ETAPA, id);
});

test('010 (sin despliegue): SIN_DATO sin commit e INTEGRA con commit, con la antiguedad del commit', () => {
  assert.deepEqual(etapa(monitor({ ultimosCommits: [] }), '010'), SIN_ETAPA);
  assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('010', HACE_COMMIT)] }), '010'), { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT });
});

test('009 sin despliegue conocido (activo ausente, null o futuro) y con commit: SIN_DATO, no INTEGRA; sin commit tambien', () => {
  const futuro = { ms: AHORA + HORA_MS + 5 };
  for (const despliegueActivo of [undefined, null, futuro, 'x']) {
    assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('009', HACE_COMMIT)], despliegueActivo }), '009'), SIN_ETAPA, JSON.stringify(despliegueActivo));
    assert.deepEqual(etapa(monitor({ despliegueActivo }), '009'), SIN_ETAPA, `${JSON.stringify(despliegueActivo)} sin commit`);
  }
});

test('009 con despliegue conocido sigue como antes: commit posterior INTEGRA, si no DESPLIEGUE', () => {
  const activo = { ms: hace(HACE_DESPLIEGUE_VIEJO) };
  assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('009', HACE_COMMIT)], despliegueActivo: activo }), '009'), { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_COMMIT });
  assert.deepEqual(etapa(monitor({ despliegueActivo: activo }), '009'), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE_VIEJO });
  assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('009', HACE_DESPLIEGUE_VIEJO + 90)], despliegueActivo: activo }), '009'), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE_VIEJO });
});

test('008 sin dato de despliegue (sin salud, o desde_ms null) y con commit: SIN_DATO, no INTEGRA; sin commit tambien', () => {
  for (const version008 of [null, undefined, { version: '7f3a9c1d52be', desplegadoMs: null }]) {
    assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('008', HACE_COMMIT)], version008 }), '008'), SIN_ETAPA, JSON.stringify(version008));
    assert.deepEqual(etapa(monitor({ version008 }), '008'), SIN_ETAPA, `${JSON.stringify(version008)} sin commit`);
  }
});

test('008 con despliegue conocido sigue como antes: commit posterior INTEGRA, si no DESPLIEGUE', () => {
  const version008 = { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_DESPLIEGUE_NUEVO) };
  assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('008', HACE_DESPLIEGUE_NUEVO - 20)], version008 }), '008'), { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_DESPLIEGUE_NUEVO - 20 });
  assert.deepEqual(etapa(monitor({ ultimosCommits: [ultimo('008', HACE_DESPLIEGUE_NUEVO + 20)], version008 }), '008'), { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE_NUEVO });
  valida(monitor({ ultimosCommits: todosConCommit(), version008, despliegueActivo: { ms: hace(HACE_DESPLIEGUE_VIEJO) } }));
});

test('un despliegue de otro producto no da etapa a un proyecto fuera de la lista ni a 010', () => {
  const m = monitor({ despliegueActivo: { ms: hace(HACE_DESPLIEGUE_VIEJO) }, version008: { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_DESPLIEGUE_NUEVO) } });
  for (const id of ['002', '006', '007', '010']) assert.deepEqual(etapa(m, id), SIN_ETAPA, id);
});

test('un proyecto desconocido o sin lista no tiene etapa (etapaDe)', () => {
  for (const proyecto of ['001', '011', '', undefined, null]) {
    assert.deepEqual(etapaDe({ proyecto, commits: [ultimo('009', HACE_COMMIT)], despliegues: [{ ms: hace(HACE_DESPLIEGUE_VIEJO), producto: 'cerebro' }], ahoraMs: AHORA }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
  }
});
