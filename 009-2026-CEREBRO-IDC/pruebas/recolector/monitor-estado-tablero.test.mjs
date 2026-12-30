// Estado de las filas de DESARROLLO (002, 006, 007, 008, 009): manda la fila del TABLERO (EN_CURSO, ESPERA, EN_PAUSA, CERRADO) cuando existe;
// la regla de actividad (sesion de la ultima hora o commit de 24 h) queda SOLO como respaldo si no hay TABLERO o no esta la fila.
// La actividad sigue alimentando «ahora», `agentes` y los contadores. Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { nodoEtapa } from '../../sitio/app/monitor-modelo.mjs';

const AHORA = Date.parse('2027-03-09T18:00:00Z');
const HACE_SESION = 3;
const HACE_COMMIT = 421;
const HACE_DESPLIEGUE = 1733;
const PROYECTOS = ['002', '006', '007', '008', '009', '010'];
const CARPETA = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC',
};
const ROL = { '002': 'desarrollo_pi', '006': 'desarrollo_pi', '007': 'desarrollo_pi', '008': 'desarrollo_inv', '009': 'desarrollo_cerebro' };
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';

const hace = (min) => AHORA - min * MINUTO_MS;
const filaDe = (id, estado) => ({ codigo: `[${id}]`, titulo: 'Proyecto inventado', area: 'IDC', estado, fecha: null, hito: null });
const sesion = (id) => ({ rol: ROL[id], proyecto: id, ms: hace(HACE_SESION), etapas: {}, ahora: { ms: hace(HACE_SESION), herramienta: 'Edit', objetivo: null } });
const commit = (id, min) => ({ repo: 'codigo', carpeta: CARPETA[id], ms: hace(min), autoSync: false });
const leidos = ({ commits = [], despliegues = [], registros = [] } = {}) => congelar({
  bandeja: [], historial: [], commits: { commits }, despliegues,
  sesiones: { registros, mensajes: [], actividad: {} },
});
// `despliegueActivo`: el despliegue ACTIVO de [009]; `version008`: el de [008] (la salud). Sin ellos la etapa de 008 y 009 es SIN_DATO.
const monitor = ({ tablero = [], version008 = null, despliegueActivo = null, ...datos } = {}) => derivarMonitor({ leidos: leidos(datos), tablero, version008, despliegueActivo, ahoraMs: AHORA }).monitor;
const DESPLEGADO = { despliegueActivo: { ms: hace(HACE_DESPLIEGUE) }, version008: { version: '7f3a9c1d52be', desplegadoMs: hace(HACE_DESPLIEGUE) } };
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };

test('(1) sin sesiones ni commits recientes, 008 y 009 con fila EN_CURSO del TABLERO salen EN_CURSO y su etapa de despliegue les da ficha', () => {
  const tablero = [filaDe('008', 'EN_CURSO'), filaDe('009', 'EN_CURSO')];
  const m = monitor({
    tablero, despliegues: [{ ms: hace(HACE_DESPLIEGUE), producto: 'cerebro' }], ...DESPLEGADO,
  });
  for (const id of ['008', '009']) {
    assert.equal(fila(m, id).estado, 'EN_CURSO', id);
    assert.equal(fila(m, id).agentes, 0, `${id} · sin sesiones`);
    const nodo = nodoEtapa({ estado: fila(m, id).estado, etapa: fila(m, id).etapa });
    assert.equal(nodo.ficha, true, `${id} · ficha, no SIN DATO`);
    assert.equal(nodo.clase, 'dato', id);
  }
  valida(m);
});

test('(1b) 008 y 009 EN_CURSO por el TABLERO con una etapa INTEGRA de un commit viejo tambien tienen ficha', () => {
  const m = monitor({ tablero: [filaDe('008', 'EN_CURSO'), filaDe('009', 'EN_CURSO')], commits: [commit('008', HACE_COMMIT), commit('009', HACE_COMMIT)], ...DESPLEGADO });
  for (const id of ['008', '009']) {
    assert.equal(fila(m, id).estado, 'EN_CURSO', id);
    assert.equal(nodoEtapa({ estado: fila(m, id).estado, etapa: fila(m, id).etapa }).ficha, true, id);
  }
});

test('(2) 002, 006 y 007 con fila EN_PAUSA salen EN_PAUSA aunque haya una sesion activa y un commit de hoy', () => {
  for (const id of ['002', '006', '007']) {
    const m = monitor({ tablero: [filaDe(id, 'EN_PAUSA')], registros: [sesion(id)], commits: [commit(id, HACE_SESION)] });
    assert.equal(fila(m, id).estado, 'EN_PAUSA', id);
    valida(m);
  }
});

test('(2b) una sesion activa NO saca de pausa a 008 ni a 009 si el TABLERO los pone EN_PAUSA, y la actividad sigue contando', () => {
  for (const id of ['008', '009']) {
    const m = monitor({ tablero: [filaDe(id, 'EN_PAUSA')], registros: [sesion(id)] });
    assert.equal(fila(m, id).estado, 'EN_PAUSA', id);
    assert.equal(fila(m, id).agentes, 1, `${id} · la sesion sigue siendo un agente`);
    assert.notEqual(fila(m, id).ahora, null, `${id} · sigue alimentando «ahora»`);
    assert.equal(m.contadores.trabajando, 0, 'estar hace 3 min no es TRABAJANDO (menos de 2 min)');
    assert.equal(m.contadores.agentes, 1, id);
  }
});

test('(2c) la actividad que alimenta los contadores no cambia: una sesion de hace menos de 2 min cuenta como trabajando aunque el proyecto este EN_PAUSA', () => {
  const reciente = { ...sesion('009'), ms: hace(1), ahora: { ms: hace(1), herramienta: 'Edit', objetivo: null } };
  const m = monitor({ tablero: [filaDe('009', 'EN_PAUSA')], registros: [reciente] });
  assert.equal(fila(m, '009').estado, 'EN_PAUSA');
  assert.equal(m.contadores.trabajando, 1);
  assert.deepEqual(m.contadores.trabajando_roles, ['Desarrollo Cerebro']);
});

test('(3) ESPERA y CERRADO del TABLERO salen tal cual en una fila de desarrollo y el validador real los acepta', () => {
  for (const estado of ['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']) {
    const m = monitor({ tablero: PROYECTOS.map((id) => filaDe(id, estado)), registros: [sesion('009')] });
    for (const id of PROYECTOS) assert.equal(fila(m, id).estado, estado, `${id} · ${estado}`);
    valida(m);
  }
});

test('(3b) un proyecto CERRADO o EN_PAUSA va tenue y sin ficha aunque tenga etapa', () => {
  const m = monitor({ tablero: [filaDe('009', 'CERRADO')], commits: [commit('009', HACE_COMMIT)], ...DESPLEGADO });
  assert.equal(fila(m, '009').etapa.valor, 'INTEGRA');
  assert.equal(nodoEtapa({ estado: fila(m, '009').estado, etapa: fila(m, '009').etapa }).ficha, false);
});

test('(4) respaldo SIN TABLERO: sesion de la ultima hora o commit de 24 h = EN_CURSO; sin ninguna de las dos, EN_PAUSA', () => {
  const conSesion = monitor({ registros: [sesion('009')] });
  assert.equal(fila(conSesion, '009').estado, 'EN_CURSO');
  const conCommit = monitor({ commits: [commit('002', HACE_COMMIT)] });
  assert.equal(fila(conCommit, '002').estado, 'EN_CURSO');
  const nada = monitor({});
  for (const id of PROYECTOS) assert.equal(fila(nada, id).estado, 'EN_PAUSA', id);
  valida(conSesion);
});

test('(4b) respaldo con TABLERO que NO trae la fila del proyecto: manda la actividad, y las demas filas siguen su camino', () => {
  const tablero = [filaDe('002', 'EN_PAUSA')];
  const m = monitor({ tablero, registros: [sesion('009')], commits: [commit('006', HACE_COMMIT)] });
  assert.equal(fila(m, '002').estado, 'EN_PAUSA');
  assert.equal(fila(m, '009').estado, 'EN_CURSO', 'sin fila 009: respaldo por actividad');
  assert.equal(fila(m, '006').estado, 'EN_CURSO', 'sin fila 006: respaldo por commit');
  assert.equal(fila(m, '007').estado, 'EN_PAUSA', 'sin fila 007 ni actividad: EN_PAUSA');
});

test('(4c) una fila INV con el codigo de un proyecto no manda sobre el estado de la fila de desarrollo (B-5)', () => {
  const tablero = [{ ...filaDe('008', 'EN_PAUSA'), area: 'INV', titulo: 'Ahorro' }];
  const m = monitor({ tablero, registros: [sesion('008')] });
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
});

test('(4d) una fila con un estado fuera de la lista cerrada (o sin estado) cae al respaldo por actividad, nunca se publica', () => {
  for (const estado of ['TRABAJANDO', 'en curso', '', null, undefined, 7]) {
    const m = monitor({ tablero: [filaDe('009', estado)], registros: [sesion('009')] });
    assert.equal(fila(m, '009').estado, 'EN_CURSO', String(estado));
    assert.equal(fila(monitor({ tablero: [filaDe('009', estado)] }), '009').estado, 'EN_PAUSA', `${String(estado)} sin actividad`);
    valida(m);
  }
});

test('(5) de punta a punta con un TABLERO inventado: «Arranque» (008) y «En pausa» (002) mandan sobre la actividad', () => {
  const texto = `${CABECERA}| IDC | [008] Inversiones inventada | Arranque 07-03 08:15, plan aprobado | — | — | — | x |\n| IDC | [002] Proteccion inventada | En pausa (04-03) | — | — | — | x |\n`;
  const tablero = parsearTablero(texto, { ahoraMs: AHORA });
  const m = monitor({ tablero, registros: [sesion('002')] });
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
  assert.equal(fila(m, '002').estado, 'EN_PAUSA');
  valida(m);
});
