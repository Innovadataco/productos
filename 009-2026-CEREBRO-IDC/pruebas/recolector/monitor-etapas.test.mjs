import test from 'node:test';
import assert from 'node:assert/strict';
import { subagenteDeLlamada, herramientasDeBash, accionDeLlamada } from '../../recolector/integraciones.mjs';
import {
  proyectoDeRuta, senalesDeLlamada, ahoraDeLlamada, registrosDeSesiones, etapaDe,
} from '../../recolector/monitor-etapas.mjs';
import { MINUTO_MS, DIA_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const llamada = (nombre, entrada) => ({ nombre, entrada });
const CARPETA_009 = '009-2026-CEREBRO-IDC';

test('subagenteDeLlamada: un agente de la lista cerrada sale por su nombre (con o sin el prefijo ecc:)', () => {
  assert.equal(subagenteDeLlamada(llamada('Agent', { subagent_type: 'planner' })), 'planner');
  assert.equal(subagenteDeLlamada(llamada('Agent', { subagent_type: 'ecc:tdd-guide' })), 'tdd-guide');
  assert.equal(subagenteDeLlamada(llamada('Agent', { subagent_type: 'python-reviewer' })), 'python-reviewer');
});

test('subagenteDeLlamada: un valor fuera de la lista, de otra herramienta o con mala forma es null', () => {
  for (const malo of ['general-purpose', 'inventado-x', '', 'planner ', 'ecc:', '../planner', 'local_abcdef123456', 7, null, {}]) {
    assert.equal(subagenteDeLlamada(llamada('Agent', { subagent_type: malo })), null, JSON.stringify(malo));
  }
  assert.equal(subagenteDeLlamada(llamada('Edit', { subagent_type: 'planner' })), null);
  assert.equal(subagenteDeLlamada(llamada('Agent', 'planner')), null);
  assert.equal(subagenteDeLlamada(null), null);
});

test('accionDeLlamada: la accion de un Agent sigue siendo solo «Agent» (la foto no cambia)', () => {
  assert.equal(accionDeLlamada(llamada('Agent', { subagent_type: 'planner' })), 'Agent');
});

test('herramientasDeBash: una por cada tramo, con su subcomando de lista cerrada', () => {
  assert.deepEqual(herramientasDeBash('git add a.txt && git commit -m "x"'), ['git add', 'git commit']);
  assert.deepEqual(herramientasDeBash('gh pr create --title t'), ['gh pr create']);
  assert.deepEqual(herramientasDeBash('echo hola | wc'), ['echo', 'Bash']);
  assert.deepEqual(herramientasDeBash(''), []);
});

test('proyectoDeRuta: solo las cinco carpetas NNN-AAAA-NOMBRE de la lista cerrada', () => {
  assert.equal(proyectoDeRuta(`/x/${CARPETA_009}/recolector/a.mjs`), '009');
  assert.equal(proyectoDeRuta('/x/002-2026-PROTECCION-INFANTIL/src/a.ts'), '002');
  assert.equal(proyectoDeRuta('productos/007-2026-PIWEB/index.html'), '007');
  assert.equal(proyectoDeRuta('/x/008-2026-INVERSIONES'), '008');
  for (const mala of ['/x/010-2026-OTRO/a', '/x/0090-2026-X/a', '/x/a009-2026-X/a', '/x/009-26-X/a', '/x/otra/a.txt', '', null, 5]) {
    assert.equal(proyectoDeRuta(mala), null, String(mala));
  }
});

test('senalesDeLlamada: PLAN por planner, architect y code-architect', () => {
  for (const a of ['planner', 'architect', 'code-architect', 'ecc:planner']) {
    assert.deepEqual(senalesDeLlamada(llamada('Agent', { subagent_type: a })), [{ etapa: 'PLAN', proyecto: null }], a);
  }
});

test('senalesDeLlamada: CONSTRUYE por tdd-guide, build-error-resolver, Edit/Write en carpeta de proyecto y git commit/push', () => {
  const construye = (proyecto) => [{ etapa: 'CONSTRUYE', proyecto }];
  assert.deepEqual(senalesDeLlamada(llamada('Agent', { subagent_type: 'tdd-guide' })), construye(null));
  assert.deepEqual(senalesDeLlamada(llamada('Agent', { subagent_type: 'build-error-resolver' })), construye(null));
  assert.deepEqual(senalesDeLlamada(llamada('Edit', { file_path: `/x/${CARPETA_009}/a.mjs` })), construye('009'));
  assert.deepEqual(senalesDeLlamada(llamada('Write', { file_path: '/x/002-2026-PROTECCION-INFANTIL/a.ts' })), construye('002'));
  assert.deepEqual(senalesDeLlamada(llamada('Bash', { command: 'git commit -m "x"' })), construye(null));
  assert.deepEqual(senalesDeLlamada(llamada('Bash', { command: 'git add . && git push origin rama' })), construye(null));
});

test('senalesDeLlamada: REVISION por los revisores, e2e-runner, verification-loop y gh pr create|checks|view', () => {
  const revision = [{ etapa: 'REVISION', proyecto: null }];
  for (const a of ['code-reviewer', 'security-reviewer', 'typescript-reviewer', 'e2e-runner', 'rust-reviewer']) {
    assert.deepEqual(senalesDeLlamada(llamada('Agent', { subagent_type: a })), revision, a);
  }
  assert.deepEqual(senalesDeLlamada(llamada('Skill', { skill: 'verification-loop' })), revision);
  assert.deepEqual(senalesDeLlamada(llamada('Skill', { skill: 'ecc:verification-loop' })), revision);
  for (const c of ['gh pr create --title t', 'gh pr checks 12', 'gh pr view 12']) {
    assert.deepEqual(senalesDeLlamada(llamada('Bash', { command: c })), revision, c);
  }
});

test('senalesDeLlamada: sin senal para lo que no es una etapa (ruta sin proyecto, fuera de lista, gh pr merge, ls)', () => {
  const sin = [
    llamada('Edit', { file_path: '/x/otra/a.mjs' }), llamada('Agent', { subagent_type: 'general-purpose' }),
    llamada('Agent', { subagent_type: 'doc-updater' }), llamada('Bash', { command: 'gh pr merge 3' }),
    llamada('Bash', { command: 'ls -la' }), llamada('Read', { file_path: `/x/${CARPETA_009}/a.mjs` }), llamada('Edit', {}), null, 'x',
  ];
  for (const l of sin) assert.deepEqual(senalesDeLlamada(l), [], JSON.stringify(l));
});

test('ahoraDeLlamada: herramienta y objetivo cerrados, sin rutas ni argumentos', () => {
  assert.deepEqual(ahoraDeLlamada(llamada('Agent', { subagent_type: 'planner', description: 'texto libre' })), { herramienta: 'Agent', objetivo: 'planner', proyecto: null });
  const edit = ahoraDeLlamada(llamada('Edit', { file_path: `/x/${CARPETA_009}/recolector/a.mjs` }));
  assert.deepEqual(edit, { herramienta: 'Edit', objetivo: null, proyecto: '009' });
  assert.deepEqual(ahoraDeLlamada(llamada('Bash', { command: 'gh pr view 12' })), { herramienta: 'gh pr view', objetivo: '12', proyecto: null });
  assert.deepEqual(ahoraDeLlamada(llamada('Bash', { command: 'git commit -m "secreto"' })), { herramienta: 'git commit', objetivo: null, proyecto: null });
  assert.equal(ahoraDeLlamada(llamada('', {})), null);
  assert.equal(ahoraDeLlamada(null), null);
});

/** Estado de sesiones inventado: cada sesion con sus senales guardadas como `etapa|proyecto` -> ms. */
const sesion = (ms, extra = {}) => ({ ms, accion: null, carpeta: null, tarea: null, titulo: null, ...extra });

test('registrosDeSesiones: un registro por proyecto atribuido, con el rol resuelto', () => {
  const estado = {
    sesiones: {
      a: sesion(AHORA - MINUTO_MS, { etapas: { 'PLAN|-': AHORA - 5 * MINUTO_MS, 'CONSTRUYE|-': AHORA - MINUTO_MS }, ultima: { ms: AHORA - MINUTO_MS, herramienta: 'Edit', objetivo: null, proyecto: null } }),
      b: sesion(AHORA - 2 * MINUTO_MS, { etapas: { 'CONSTRUYE|002': AHORA - 2 * MINUTO_MS }, ultima: { ms: AHORA - 2 * MINUTO_MS, herramienta: 'Edit', objetivo: null, proyecto: '002' } }),
    },
    nombres: {},
  };
  const roles = new Map([['a', 'desarrollo_cerebro'], ['b', 'desarrollo_pi']]);
  const r = registrosDeSesiones(estado, { roles });
  const de = (p) => r.filter((x) => x.proyecto === p);
  assert.equal(r.length, 2);
  assert.deepEqual(de('009')[0], {
    rol: 'desarrollo_cerebro', proyecto: '009', ms: AHORA - MINUTO_MS, etapas: { PLAN: AHORA - 5 * MINUTO_MS, CONSTRUYE: AHORA - MINUTO_MS },
    ahora: { ms: AHORA - MINUTO_MS, herramienta: 'Edit', objetivo: null },
  });
  assert.deepEqual(de('002')[0].etapas, { CONSTRUYE: AHORA - 2 * MINUTO_MS });
  assert.equal(de('002')[0].rol, 'desarrollo_pi');
});

test('registrosDeSesiones: la actividad de desarrollo_pi y fabrica_pi SIN ruta NNN no se atribuye a ningun proyecto', () => {
  const estado = {
    sesiones: {
      a: sesion(AHORA, { etapas: { 'CONSTRUYE|-': AHORA }, ultima: { ms: AHORA, herramienta: 'Bash', objetivo: null, proyecto: null } }),
      b: sesion(AHORA, { etapas: { 'PLAN|-': AHORA } }),
      c: sesion(AHORA, { etapas: { 'PLAN|-': AHORA } }),
    },
    nombres: {},
  };
  const roles = new Map([['a', 'desarrollo_pi'], ['b', 'fabrica_pi'], ['c', 'lider']]);
  assert.deepEqual(registrosDeSesiones(estado, { roles }), []);
});

test('registrosDeSesiones: sin rol, tarea programada o sin actividad no hay registro; un estado viejo sin senales carga', () => {
  const estado = {
    sesiones: { a: sesion(AHORA), b: sesion(AHORA, { tarea: 'parte-diario-fabrica' }), c: sesion(0), d: sesion(AHORA) },
    nombres: {},
  };
  const roles = new Map([['b', 'desarrollo_cerebro'], ['c', 'desarrollo_cerebro'], ['d', 'desarrollo_cerebro']]);
  const r = registrosDeSesiones(estado, { roles });
  assert.deepEqual(r.map((x) => x.proyecto), ['009']);
  assert.deepEqual(r[0].etapas, {});
  assert.equal(r[0].ahora, null);
});

test('registrosDeSesiones: los roles de Inversiones se atribuyen a 008', () => {
  const estado = { sesiones: { a: sesion(AHORA - MINUTO_MS) }, nombres: {} };
  const r = registrosDeSesiones(estado, { roles: new Map([['a', 'desarrollo_inv']]) });
  assert.deepEqual(r.map((x) => [x.proyecto, x.rol]), [['008', 'desarrollo_inv']]);
});

const registro = (proyecto, etapas, rol = 'desarrollo_cerebro') => ({ rol, proyecto, ms: AHORA, etapas, ahora: null });
const SIN_SENAL = { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null };
const commit = (extra = {}) => ({ repo: 'codigo', carpeta: CARPETA_009, ms: AHORA - 10 * MINUTO_MS, autoSync: false, ...extra });

test('etapaDe: las senales de sesion PLAN, CONSTRUYE y REVISION ya no son una etapa (sin fuente de PRs ni de ramas): sin commit ni despliegue, SIN_DATO', () => {
  for (const etapa of ['PLAN', 'CONSTRUYE', 'REVISION']) {
    const r = etapaDe({ proyecto: '009', registros: [registro('009', { [etapa]: AHORA - 5 * MINUTO_MS })], commits: [], despliegues: [], ahoraMs: AHORA });
    assert.deepEqual(r, SIN_SENAL, etapa);
  }
});

test('etapaDe: con senales de sesion mandan los datos: el despliegue, y un commit posterior a el da INTEGRA', () => {
  const registros = [registro('009', { PLAN: AHORA - 30 * MINUTO_MS, REVISION: AHORA - 5 * MINUTO_MS, CONSTRUYE: AHORA - MINUTO_MS })];
  const despliegues = [{ ms: AHORA - 20 * MINUTO_MS, producto: 'cerebro' }];
  assert.deepEqual(etapaDe({ proyecto: '009', registros, commits: [], despliegues, ahoraMs: AHORA }), { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: 20 * MINUTO_MS });
  assert.deepEqual(etapaDe({ proyecto: '009', registros, commits: [commit()], despliegues, ahoraMs: AHORA }), { etapa: 'INTEGRA', origen: 'dato', edadMs: 10 * MINUTO_MS });
  assert.equal(etapaDe({ proyecto: '009', registros, commits: [commit({ ms: AHORA - 25 * MINUTO_MS })], despliegues, ahoraMs: AHORA }).etapa, 'DESPLIEGUE', 'un commit anterior al despliegue no cuenta');
});

test('etapaDe: INTEGRA es un DATO: commit en origin/main del repo de codigo que toca la carpeta del proyecto', () => {
  // [009] con un despliegue conocido anterior a sus commits (sin despliegue conocido su etapa es SIN_DATO: ver monitor-etapa-alcance.test.mjs)
  const base = { proyecto: '009', registros: [], despliegues: [{ ms: AHORA - 5 * 60 * MINUTO_MS, producto: 'cerebro' }], ahoraMs: AHORA };
  assert.deepEqual(etapaDe({ ...base, commits: [commit()] }), { etapa: 'INTEGRA', origen: 'dato', edadMs: 10 * MINUTO_MS });
  const sin = [commit({ repo: 'gestion' }), commit({ carpeta: '002-2026-PROTECCION-INFANTIL' }), commit({ carpeta: null }), commit({ autoSync: true }), commit({ ms: AHORA + MINUTO_MS })];
  // un commit que no cuenta deja la etapa en el despliegue conocido (antes: SIN_SENAL, porque no habia despliegue)
  for (const c of sin) assert.deepEqual(etapaDe({ ...base, commits: [c] }), { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: 5 * 60 * MINUTO_MS }, JSON.stringify(c));
  // monitor-5: un commit de mas de 60 minutos ya no se descarta, se devuelve con su antiguedad
  assert.deepEqual(etapaDe({ ...base, commits: [commit({ ms: AHORA - 61 * MINUTO_MS })] }), { etapa: 'INTEGRA', origen: 'dato', edadMs: 61 * MINUTO_MS });
});

test('etapaDe: DESPLIEGUE se atribuye por producto (ausente = cerebro) y es un DATO; un despliegue de 009 NO enciende los otros proyectos', () => {
  const sinProducto = [{ ms: AHORA - 3 * MINUTO_MS }];
  assert.deepEqual(etapaDe({ proyecto: '009', registros: [], commits: [], despliegues: sinProducto, ahoraMs: AHORA }), { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: 3 * MINUTO_MS });
  const deCerebro = [{ ms: AHORA - 3 * MINUTO_MS, producto: 'cerebro' }];
  for (const p of ['002', '006', '007', '008']) {
    assert.deepEqual(etapaDe({ proyecto: p, registros: [], commits: [], despliegues: sinProducto, ahoraMs: AHORA }), SIN_SENAL, `${p} sin producto`);
    assert.deepEqual(etapaDe({ proyecto: p, registros: [], commits: [], despliegues: deCerebro, ahoraMs: AHORA }), SIN_SENAL, `${p} con producto cerebro`);
  }
});

test('etapaDe: un despliegue con producto inversiones enciende solo a 008, y uno con un producto fuera de la lista (o heredado del prototipo) no enciende a nadie', () => {
  const deInversiones = [{ ms: AHORA - 3 * MINUTO_MS, producto: 'inversiones' }];
  assert.deepEqual(etapaDe({ proyecto: '008', registros: [], commits: [], despliegues: deInversiones, ahoraMs: AHORA }), { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: 3 * MINUTO_MS });
  for (const p of ['002', '006', '007', '009']) assert.deepEqual(etapaDe({ proyecto: p, registros: [], commits: [], despliegues: deInversiones, ahoraMs: AHORA }), SIN_SENAL, p);
  for (const producto of ['otro', 'toString', '__proto__', 7, null]) {
    const raros = [{ ms: AHORA - MINUTO_MS, producto }];
    for (const p of ['002', '006', '007', '008', '009']) {
      const esperado = producto === null && p === '009' ? 'DESPLIEGUE' : 'SIN_DATO'; // null se lee como ausente (cerebro)
      assert.equal(etapaDe({ proyecto: p, registros: [], commits: [], despliegues: raros, ahoraMs: AHORA }).etapa, esperado, `${p} · ${String(producto)}`);
    }
  }
});

test('etapaDe: sin dato es SIN_DATO con edadMs null; una sesion de mas de 60 minutos sola tampoco da etapa, y para 006/007 sin commit sigue sin dato', () => {
  const viejo = registro('009', { CONSTRUYE: AHORA - 61 * MINUTO_MS });
  assert.deepEqual(etapaDe({ proyecto: '009', registros: [viejo], commits: [], despliegues: [], ahoraMs: AHORA }), SIN_SENAL);
  assert.deepEqual(etapaDe({ proyecto: '009', registros: [], commits: [], despliegues: [], ahoraMs: AHORA }), SIN_SENAL);
  for (const p of ['006', '007']) {
    const otro = registro('002', { CONSTRUYE: AHORA - MINUTO_MS }, 'desarrollo_pi');
    assert.deepEqual(etapaDe({ proyecto: p, registros: [otro], commits: [], despliegues: [], ahoraMs: AHORA }), SIN_SENAL, p);
  }
});

test('etapaDe: gana el dato mas reciente de cualquier antiguedad: un commit de 2 dias posterior a un despliegue de 3 dias da INTEGRA', () => {
  const despliegues = [{ ms: AHORA - 3 * DIA_MS, producto: 'cerebro' }];
  const r = etapaDe({ proyecto: '009', registros: [], commits: [commit({ ms: AHORA - 2 * DIA_MS })], despliegues, ahoraMs: AHORA });
  assert.deepEqual(r, { etapa: 'INTEGRA', origen: 'dato', edadMs: 2 * DIA_MS });
});

test('etapaDe: un despliegue o un commit con hora posterior a la corrida NO cuentan (2c: antes el despliegue futuro daba edad 0); a la hora exacta, edad 0', () => {
  const futuro = etapaDe({ proyecto: '009', registros: [], commits: [commit({ ms: AHORA + 5 * MINUTO_MS })], despliegues: [{ ms: AHORA + 5 * MINUTO_MS, producto: 'cerebro' }], ahoraMs: AHORA });
  assert.deepEqual(futuro, SIN_SENAL);
  const exacto = etapaDe({ proyecto: '009', registros: [], commits: [], despliegues: [{ ms: AHORA, producto: 'cerebro' }], ahoraMs: AHORA });
  assert.deepEqual(exacto, { etapa: 'DESPLIEGUE', origen: 'dato', edadMs: 0 });
});

test('etapaDe: CI y PR abiertos sin llamada gh no dan etapa (solo cuentan los commits y los despliegues)', () => {
  const r = etapaDe({ proyecto: '009', registros: [{ ...registro('009', {}), ahora: { ms: AHORA, herramienta: 'Bash', objetivo: null } }], commits: [], despliegues: [], ahoraMs: AHORA });
  assert.deepEqual(r, SIN_SENAL);
});

test('ahoraDeLlamada: una herramienta MCP sale por su familia (lista cerrada), sin operacion ni argumentos', () => {
  const h = (nombre) => ahoraDeLlamada(llamada(nombre, { texto: 'Zzcentinela', url: 'https://ejemplo.invalido/x' })).herramienta;
  assert.equal(h('mcp__Claude_Browser__browser_batch'), 'Browser');
  assert.equal(h('mcp__Claude_Browser__navigate'), 'Browser');
  assert.equal(h('mcp__claude-artifacts__publish_version'), 'claude-artifacts');
  assert.equal(h('mcp__ccd_session__x'), 'ccd_session');
  assert.equal(h('mcp__2d4875dc-8d93-478e-8f6e-ecc672c64fd0__op'), 'MCP');
  assert.equal(h('mcp__2d4875dc8d93478e8f6e0ecc672c64fd__op'), 'MCP');
  assert.equal(h('mcp__servidor_con_un_nombre_larguisimo__op'), 'MCP');
  for (const raro of ['mcp__', 'mcp____op', 'mcp__a b__x', 'mcp__ñandú__x', 'mcp__a/b__x', 'mcp__a.b']) assert.equal(h(raro), 'MCP', raro);
  for (const nombre of ['mcp__Claude_Browser__browser_batch', 'mcp__claude-artifacts__publish_version', 'mcp__x__y']) {
    const r = JSON.stringify(ahoraDeLlamada(llamada(nombre, { texto: 'Zzcentinela' })));
    for (const crudo of ['browser_batch', 'publish_version', 'Zzcentinela', 'mcp__']) assert.ok(!r.includes(crudo), crudo);
  }
  assert.equal(h('Read'), 'Read');
  assert.equal(h('SendMessage'), 'SendMessage');
});

test('ahoraDeLlamada: lista blanca de servidores MCP; todo lo demas, y todo nombre con 008/inv/inversion, sale «MCP»', () => {
  const h = (nombre) => ahoraDeLlamada(llamada(nombre, {})).herramienta;
  for (const ok of ['ccd_session', 'ccd_session_mgmt', 'ccd_view', 'ccd_window', 'ccd_pr', 'ccd_settings', 'ccd_host', 'ccd_sidebar', 'ccd_directory', 'ccd_connectors', 'computer-use', 'scheduled-tasks', 'terminal', 'visualize', 'easel', 'headroom', 'mcp-registry', 'claude-artifacts']) assert.equal(h(`mcp__${ok}__op`), ok, ok);
  assert.equal(h('mcp__plugin_claude-platform_docs__search'), 'claude-platform-docs');
  assert.equal(h('mcp__hostinger-hosting__x'), 'hostinger-hosting');
  for (const raro of ['acme-bank', 'claude_ai_Gmail', 'abc123def456', 'inv-008', 'Inversiones', 'mi-INV', 'hostinger-inv', 'hostinger-008', 'hostinger-', 'Terminal', 'hostinger-un-sufijo-largo-x']) assert.equal(h(`mcp__${raro}__op`), 'MCP', raro);
});
