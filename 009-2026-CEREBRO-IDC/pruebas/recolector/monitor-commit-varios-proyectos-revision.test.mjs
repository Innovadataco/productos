// Orden 30-12-D · F2 etapa 2 (cambio aparte y quitable): el contador `en_revision` mira los proyectos que un commit TOCA (`proyectosDeCommit`), no solo su primera carpeta.
// La REGLA del contador no cambia (la senal mas reciente entre sesiones, commits y despliegues es REVISION y tiene a lo sumo 60 min); solo cambia el dato que recibe: un commit
// `.github` + 009 ahora es senal INTEGRA de 009, y uno en 002 y 009 lo es de los dos. Todo en memoria y con datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { enRevisionVigente } from '../../recolector/monitor-etapas.mjs';
import { CARPETA_PROYECTO_MONITOR, MINUTO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { ETAPA_VIGENTE_MIN } from '../../sitio/esquema/monitor-esquema.mjs';

const AHORA = Date.parse('2027-05-21T14:10:00Z');
const PUNTA = '7c1e3a5b9d2f4a6c8e0b1d3f5a7c9e2b4d6f8a10';
const C = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC', '010': '010-2026-VIGIA-SOCIAL',
};
const ORDEN = Object.keys(CARPETA_PROYECTO_MONITOR);
const MIN_REVISION = 31;
const MIN_COMMIT_NUEVO = 9;
const MIN_COMMIT_VIEJO = 43;
const MIN_FUERA_DE_VIGENCIA = ETAPA_VIGENTE_MIN + 1;
const VIGENTE_MS = ETAPA_VIGENTE_MIN * MINUTO_MS;
const hace = (min) => AHORA - min * MINUTO_MS;

const commit = (proyectos, min, extra = {}) => {
  const carpetas = congelar(ORDEN.filter((k) => proyectos.includes(CARPETA_PROYECTO_MONITOR[k])));
  return { repo: 'codigo', ms: hace(min), carpeta: carpetas[0] ?? null, carpetas, autoSync: false, asunto: 'cambio inventado', ...extra };
};
const viejo = (carpeta, min, extra = {}) => ({ repo: 'codigo', ms: hace(min), carpeta, autoSync: false, asunto: 'cambio inventado', ...extra });
/** Un rol de revision (tdd-guide, revisores...) en un proyecto: su senal REVISION mas reciente fue hace `min` minutos. */
const revision = (proyecto, min, rol = 'desarrollo_cerebro') => ({ rol, proyecto, ms: hace(min), etapas: { REVISION: hace(min) }, ahora: null });
const datos = (proyecto, commits, registros, despliegues = []) => ({ proyecto, registros, commits, despliegues, ahoraMs: AHORA });
const enRevision = (proyecto, commits, registros, despliegues) => enRevisionVigente(datos(proyecto, commits, registros, despliegues), VIGENTE_MS);
const monitorDe = (commits, registros) => derivarMonitor({
  leidos: congelar({ bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues: [], sesiones: { registros, mensajes: [], actividad: {} } }),
  tablero: [], ahoraMs: AHORA,
});

test('control: sin commits, la senal REVISION de un proyecto lo cuenta mientras tenga a lo sumo 60 min y deja de contarlo despues (la regla no cambia)', () => {
  assert.equal(enRevision('009', [], [revision('009', MIN_REVISION)]), true);
  assert.equal(enRevision('009', [], [revision('009', ETAPA_VIGENTE_MIN)]), true, 'justo 60 min: aun vigente');
  assert.equal(enRevision('009', [], [revision('009', MIN_FUERA_DE_VIGENCIA)]), false);
  assert.equal(enRevision('002', [], [revision('009', MIN_REVISION)]), false, 'la senal es de otro proyecto');
});

test('un commit `.github` + 009 (carpetas [009], carpeta null) POSTERIOR a la revision es senal INTEGRA de 009: 009 deja de estar en revision', () => {
  const c = { ...commit(['009'], MIN_COMMIT_NUEVO), carpeta: null };
  assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), false);
  assert.equal(enRevision('009', [], [revision('009', MIN_REVISION)]), true, 'sin el commit sigue en revision');
});

test('un commit en 002 y 009 posterior a la revision es senal INTEGRA de los DOS proyectos', () => {
  const c = commit(['002', '009'], MIN_COMMIT_NUEVO);
  assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), false, '009 es la segunda carpeta del commit');
  assert.equal(enRevision('002', [c], [revision('002', MIN_REVISION, 'desarrollo_pi')]), false, '002 es la primera');
});

test('la regla del contador no cambia: un commit ANTERIOR a la revision no la desplaza, aunque toque al proyecto como segunda carpeta', () => {
  const c = commit(['002', '009'], MIN_COMMIT_VIEJO);
  assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), true);
});

test('con la misma hora gana la etapa mas avanzada (INTEGRA sobre REVISION), tambien para el proyecto de la segunda carpeta', () => {
  const c = commit(['006', '009'], MIN_REVISION);
  assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), false);
  assert.equal(enRevision('006', [c], [revision('006', MIN_REVISION, 'desarrollo_pi')]), false);
});

test('un commit que NO toca al proyecto no lo saca de revision (ni siquiera con otros proyectos del mismo commit)', () => {
  const c = commit(['002', '006', '010'], MIN_COMMIT_NUEVO);
  assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), true);
  assert.equal(enRevision('009', [commit([], MIN_COMMIT_NUEVO)], [revision('009', MIN_REVISION)]), true, 'carpetas [] no toca a nadie');
});

test('no cuentan como senal los auto-sync, los commits de otro repo ni los de hora futura, aunque toquen al proyecto', () => {
  const casos = [
    commit(['002', '009'], MIN_COMMIT_NUEVO, { autoSync: true }), commit(['002', '009'], MIN_COMMIT_NUEVO, { repo: 'gestion' }), commit(['002', '009'], MIN_COMMIT_NUEVO, { repo: 'odin' }),
    { ...commit(['002', '009'], 0), ms: AHORA + MINUTO_MS },
  ];
  for (const c of casos) assert.equal(enRevision('009', [c], [revision('009', MIN_REVISION)]), true, JSON.stringify([c.repo, c.autoSync, c.ms - AHORA]));
});

test('un commit de la forma vieja (solo `carpeta`) sigue siendo senal de su proyecto, y `carpetas` manda sobre `carpeta` cuando discrepan', () => {
  assert.equal(enRevision('009', [viejo(C['009'], MIN_COMMIT_NUEVO)], [revision('009', MIN_REVISION)]), false);
  assert.equal(enRevision('009', [viejo(C['002'], MIN_COMMIT_NUEVO)], [revision('009', MIN_REVISION)]), true);
  const discrepa = { ...commit(['009'], MIN_COMMIT_NUEVO), carpeta: C['002'] };
  assert.equal(enRevision('009', [discrepa], [revision('009', MIN_REVISION)]), false);
  assert.equal(enRevision('002', [discrepa], [revision('002', MIN_REVISION, 'desarrollo_pi')]), true);
});

test('el contador de monitor.json cuenta PROYECTOS: el commit `.github` + 009 lo baja de 2 a 1 y el de 002 + 009 lo baja a 0', () => {
  const registros = [revision('009', MIN_REVISION), revision('002', MIN_REVISION, 'desarrollo_pi'), revision('009', MIN_REVISION + 2, 'fabrica_cerebro')];
  assert.equal(monitorDe([], registros).monitor.contadores.en_revision, 2, 'dos proyectos en revision (dos roles de 009 cuentan una vez)');
  const soloGithub = { ...commit(['009'], MIN_COMMIT_NUEVO), carpeta: null };
  const a = monitorDe([soloGithub], registros).monitor;
  assert.equal(a.contadores.en_revision, 1);
  const dos = monitorDe([commit(['002', '009'], MIN_COMMIT_NUEVO)], registros).monitor;
  assert.equal(dos.contadores.en_revision, 0);
  for (const m of [a, dos]) assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('el cambio es solo del contador: el commit de varios proyectos no mueve ningun otro campo que ya no moviera la etapa 1 (misma salida con `carpeta` solo en la primera)', () => {
  const registros = [revision('009', MIN_REVISION)];
  const nuevo = monitorDe([commit(['002', '009'], MIN_COMMIT_NUEVO)], registros).monitor;
  const soloPrimera = monitorDe([viejo(C['002'], MIN_COMMIT_NUEVO)], registros).monitor;
  const { contadores: cn, proyectos: pn, eventos: en, ...restoN } = nuevo;
  const { contadores: cs, proyectos: ps, eventos: es, ...restoS } = soloPrimera;
  assert.deepEqual(restoN, restoS);
  assert.deepEqual({ ...cn, en_revision: 0 }, { ...cs, en_revision: 0 });
  assert.equal(cs.en_revision, 1);
  assert.equal(cn.en_revision, 0);
  assert.equal(pn.length, ps.length);
  assert.equal(en.length, es.length + 1, 'solo el evento del segundo proyecto de la etapa 1');
});
