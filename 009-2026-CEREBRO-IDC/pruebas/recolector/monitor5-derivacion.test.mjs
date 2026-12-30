// Monitor 5 · derivacion del recolector: «Trabajando» por rol (sin repetir), etapa con su antiguedad, en_revision solo con
// senal de sesion REVISION vigente, despliegue y version de [008] (version008), hito y version de las filas. Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { MINUTO_MS, SEGUNDO_MS, DIA_MS } from '../../recolector/constantes.mjs';
import { NOMBRE_ROL, ROLES } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_ENTERO_MAX, MONITOR_TRABAJANDO_ROLES_MAX, ETAPA_VIGENTE_MIN } from '../../sitio/esquema/monitor-esquema.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const RECIENTE_MS = 31 * SEGUNDO_MS;
const FUERA_MS = 3 * MINUTO_MS;
const VERSION_CORTA = '3f9d2c7a41be';

const registro = (proyecto, rol, edadMs, etapas = {}) => ({
  rol, proyecto, ms: AHORA - edadMs, etapas, ahora: { ms: AHORA - edadMs, herramienta: 'Edit', objetivo: null },
});
const leidos = (extra = {}) => congelar({
  bandeja: [], historial: [], commits: { commits: [] }, despliegues: [],
  sesiones: { registros: [], mensajes: [], actividad: {} }, ...extra,
});
const sesiones = (registros, actividad = {}) => ({ registros, mensajes: [], actividad });
const derivar = (extra = {}, opciones = {}) => derivarMonitor({ leidos: leidos(extra), ahoraMs: AHORA, ...opciones });
const monitor = (extra, opciones) => derivar(extra, opciones).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };

test('trabajando: un rol que trabaja en dos proyectos (y tambien en la actividad) cuenta una sola vez', () => {
  // Arrange
  const registros = [registro('002', 'desarrollo_pi', RECIENTE_MS), registro('006', 'desarrollo_pi', RECIENTE_MS)];
  // Act
  const m = monitor({ sesiones: sesiones(registros, { desarrollo_pi: AHORA - RECIENTE_MS }) });
  // Assert
  assert.equal(m.contadores.trabajando, 1);
  assert.deepEqual(m.contadores.trabajando_roles, [NOMBRE_ROL.desarrollo_pi]);
  valida(m);
});

test('trabajando_roles: los nombres visibles van en el orden de ROLES, no en el de llegada, y el limite de 2 minutos deja fuera al que lo cumple', () => {
  // Arrange: tres roles recientes, uno justo en el limite (no cuenta) y una clave de actividad que no es un rol
  const actividad = {
    desarrollo_cerebro: AHORA - RECIENTE_MS, ceo_idc: AHORA - RECIENTE_MS, fabrica_pi: AHORA - 2 * MINUTO_MS, lider: AHORA - FUERA_MS, rol_inventado: AHORA - RECIENTE_MS,
  };
  // Act
  const m = monitor({ sesiones: sesiones([], actividad) });
  // Assert
  assert.equal(m.contadores.trabajando, 2);
  assert.deepEqual(m.contadores.trabajando_roles, [NOMBRE_ROL.ceo_idc, NOMBRE_ROL.desarrollo_cerebro]);
  valida(m);
});

test('trabajando_roles: con los ocho roles activos son ocho nombres, sin repetir y con el largo exacto que exige el contrato', () => {
  const actividad = Object.fromEntries(ROLES.map((rol) => [rol, AHORA - RECIENTE_MS]));
  const m = monitor({ sesiones: sesiones([], actividad) });
  assert.equal(m.contadores.trabajando, ROLES.length);
  assert.equal(m.contadores.trabajando_roles.length, Math.min(ROLES.length, MONITOR_TRABAJANDO_ROLES_MAX));
  assert.deepEqual(m.contadores.trabajando_roles, ROLES.map((rol) => NOMBRE_ROL[rol]));
  valida(m);
});

test('trabajando: un registro de proyecto cuenta aunque la actividad del rol no lo traiga, y uno de hace 3 minutos no', () => {
  const m = monitor({ sesiones: sesiones([registro('009', 'fabrica_cerebro', RECIENTE_MS), registro('009', 'desarrollo_cerebro', FUERA_MS)]) });
  assert.deepEqual(m.contadores.trabajando_roles, [NOMBRE_ROL.fabrica_cerebro]);
  assert.equal(m.contadores.trabajando, 1);
});

test('en_revision: cuenta la senal de sesion REVISION de hasta 60 minutos; con 61 no cuenta, y en ningun caso la sesion da etapa a la fila', () => {
  // Arrange
  const vigente = registro('009', 'desarrollo_cerebro', MINUTO_MS, { REVISION: AHORA - ETAPA_VIGENTE_MIN * MINUTO_MS });
  const vieja = registro('002', 'desarrollo_pi', MINUTO_MS, { REVISION: AHORA - (ETAPA_VIGENTE_MIN + 1) * MINUTO_MS });
  // Act
  const m = monitor({ sesiones: sesiones([vigente, vieja]) });
  // Assert
  assert.equal(m.contadores.en_revision, 1, 'solo la de 60 minutos');
  const SIN_DATO = { valor: null, origen: 'sin_dato', hace_min: null };
  assert.deepEqual(fila(m, '009').etapa, SIN_DATO, 'REVISION ya no es una etapa: sin commit ni despliegue, sin dato');
  assert.deepEqual(fila(m, '002').etapa, SIN_DATO);
  valida(m);
});

test('etapa.hace_min: minutos enteros hacia abajo, 0 para una senal de este mismo instante y tope en el maximo de los enteros del contrato', () => {
  const casos = [
    { edadMs: 59 * SEGUNDO_MS + 999, esperado: 0 },
    { edadMs: 2 * MINUTO_MS + 59 * SEGUNDO_MS, esperado: 2 },
    { edadMs: 1100 * DIA_MS, esperado: MONITOR_ENTERO_MAX },
  ];
  for (const { edadMs, esperado } of casos) {
    const m = monitor({ despliegues: [{ ms: AHORA - edadMs, producto: 'cerebro' }] }, { despliegueActivo: { ms: AHORA - edadMs } });
    assert.equal(fila(m, '009').etapa.hace_min, esperado, `edad ${edadMs} ms`);
    valida(m);
  }
});

test('etapa: un despliegue de hace 3 dias sigue saliendo con su valor y su hace_min (ya no se pierde a los 60 minutos); una sesion de esa edad no da etapa', () => {
  const m = monitor({ despliegues: [{ ms: AHORA - 3 * DIA_MS, producto: 'cerebro' }] }, { despliegueActivo: { ms: AHORA - 3 * DIA_MS } });
  assert.deepEqual(fila(m, '009').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 3 * DIA_MS / MINUTO_MS });
  const soloSesion = monitor({ sesiones: sesiones([registro('009', 'desarrollo_cerebro', 3 * DIA_MS, { PLAN: AHORA - 3 * DIA_MS })]) });
  assert.deepEqual(fila(soloSesion, '009').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
});

test('un despliegue de 009 (sin producto o con producto cerebro) no enciende la fila de 008 ni las demas', () => {
  for (const despliegues of [[{ ms: AHORA - 5 * MINUTO_MS }], [{ ms: AHORA - 5 * MINUTO_MS, producto: 'cerebro' }]]) {
    const m = monitor({ despliegues }, { despliegueActivo: { ms: AHORA - 5 * MINUTO_MS } });
    assert.deepEqual(fila(m, '009').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 5 });
    for (const id of ['002', '006', '007', '008']) assert.deepEqual(fila(m, id).etapa, { valor: null, origen: 'sin_dato', hace_min: null }, id);
  }
});

test('version008: la version va a la fila 008 y el despliegue (dato) a su etapa; ni la version ni el despliegue llegan a otra fila ni a los eventos', () => {
  // Arrange
  const version008 = { version: VERSION_CORTA, desplegadoMs: AHORA - 7 * MINUTO_MS };
  // Act
  const r = derivar({}, { version008 });
  // Assert
  const m = r.monitor;
  assert.equal(fila(m, '008').version, VERSION_CORTA);
  assert.deepEqual(fila(m, '008').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 7 });
  for (const id of ['002', '006', '007', '009']) assert.equal(fila(m, id).version, null, id);
  assert.equal(fila(m, '009').etapa.valor, null);
  assert.deepEqual(m.eventos, [], 'el despliegue de 008 no es un evento de la tira');
  assert.deepEqual(r.historial, []);
  assert.equal(m.pulso.every((n) => n === 0), true, 'ni toca el pulso');
  valida(m);
});

test('version008: sin el parametro (o null) la fila 008 queda sin version ni despliegue; una version mal formada o un desplegadoMs que no es numero se descartan', () => {
  for (const version008 of [undefined, null, { version: null, desplegadoMs: null }, { version: 'ABC', desplegadoMs: 'ayer' }, { version: `${VERSION_CORTA}0`, desplegadoMs: Number.NaN }]) {
    const m = monitor({}, { version008 });
    assert.equal(fila(m, '008').version, null, JSON.stringify(version008));
    assert.deepEqual(fila(m, '008').etapa, { valor: null, origen: 'sin_dato', hace_min: null }, JSON.stringify(version008));
    valida(m);
  }
});

test('version008: con version pero sin hora de despliegue (primera observacion) la fila lleva la version; la etapa es SIN_DATO (la sesion no da etapa) y tambien con un commit (sin despliegue conocido no se sabe si ya esta desplegado)', () => {
  const sesion = registro('008', 'desarrollo_inv', MINUTO_MS, { CONSTRUYE: AHORA - 4 * MINUTO_MS });
  const sinHora = { version008: { version: VERSION_CORTA, desplegadoMs: null } };
  const m = monitor({ sesiones: sesiones([sesion]) }, sinHora);
  assert.equal(fila(m, '008').version, VERSION_CORTA);
  assert.deepEqual(fila(m, '008').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  const conCommit = monitor({ sesiones: sesiones([sesion]), commits: { commits: [{ repo: 'codigo', carpeta: '008-2026-INVERSIONES', ms: AHORA - 4 * MINUTO_MS, autoSync: false }] } }, sinHora);
  assert.deepEqual(fila(conCommit, '008').etapa, { valor: null, origen: 'sin_dato', hace_min: null }, 'con commit pero sin despliegue conocido: SIN_DATO, no INTEGRA');
});

test('version008: un despliegue de 008 mas viejo que una senal de sesion NO pierde frente a ella (la sesion no da etapa); un commit posterior si lo pasa a INTEGRA', () => {
  const sesion = registro('008', 'desarrollo_inv', MINUTO_MS, { PLAN: AHORA - 2 * MINUTO_MS });
  const version008 = { version: VERSION_CORTA, desplegadoMs: AHORA - 30 * MINUTO_MS };
  const m = monitor({ sesiones: sesiones([sesion]) }, { version008 });
  assert.deepEqual(fila(m, '008').etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: 30 });
  const conCommit = monitor({ sesiones: sesiones([sesion]), commits: { commits: [{ repo: 'codigo', carpeta: '008-2026-INVERSIONES', ms: AHORA - 2 * MINUTO_MS, autoSync: false }] } }, { version008 });
  assert.deepEqual(fila(conCommit, '008').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: 2 });
});

test('filas del TABLERO: fecha y hito pasan tal cual a las de desarrollo y a las demas; version es solo de 008 y las que no son de desarrollo la llevan en null', () => {
  // Arrange
  const tablero = [
    { codigo: '[009]', titulo: 'Cerebro de la fila', area: 'IDC', estado: 'EN_CURSO', fecha: '2027-01-10', hito: '2027-01-20' },
    { codigo: '', titulo: 'Negocio inventado A', area: 'IDC', estado: 'CERRADO', fecha: '2027-01-05', hito: '2027-01-06' },
    { codigo: '', titulo: 'Estudio inventado', area: 'CGR', estado: 'ESPERA', fecha: null, hito: null },
  ];
  // Act
  const m = monitor({}, { tablero, version008: { version: VERSION_CORTA, desplegadoMs: null } });
  // Assert
  assert.deepEqual([fila(m, '009').fecha, fila(m, '009').hito, fila(m, '009').version], ['2027-01-10', '2027-01-20', null]);
  assert.deepEqual([fila(m, 'i1').fecha, fila(m, 'i1').hito, fila(m, 'i1').version], ['2027-01-05', '2027-01-06', null]);
  assert.deepEqual(fila(m, 'i1').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.deepEqual([fila(m, 'c1').fecha, fila(m, 'c1').hito], [null, null]);
  assert.equal(fila(m, '002').hito, null, 'sin fila en el TABLERO no hay hito');
  valida(m);
});

test('compatibilidad: una fila del TABLERO sin el campo hito (forma anterior) deja hito en null y el monitor valida', () => {
  const m = monitor({}, { tablero: [{ codigo: '[009]', titulo: 'Cerebro', area: 'IDC', estado: 'EN_CURSO', fecha: '2027-01-10' }] });
  assert.equal(fila(m, '009').hito, null);
  valida(m);
});
