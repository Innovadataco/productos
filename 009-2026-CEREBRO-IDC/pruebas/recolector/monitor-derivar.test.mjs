// Monitor de trabajo: derivar `monitor.json` desde lo ya leido (datos inventados, todo en memoria).
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS, HORA_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const C009 = '009-2026-CEREBRO-IDC';
const C008 = '008-2026-INVERSIONES';
const C002 = '002-2026-PROTECCION-INFANTIL';

const registro = (proyecto, rol, edadMs, extra = {}) => ({
  rol, proyecto, ms: AHORA - edadMs, etapas: {}, ahora: { ms: AHORA - edadMs, herramienta: 'Edit', objetivo: null }, ...extra,
});
const commit = (carpeta, edadMs, extra = {}) => ({ repo: 'codigo', carpeta, ms: AHORA - edadMs, autoSync: false, asunto: 'cambio inventado', ...extra });
const item = (titulo, extra = {}) => ({ de: 'lider', para: 'fabrica_cerebro', fecha: '15-01 09:00', titulo, cuerpo: 'texto privado del cuerpo', clave: 'k', ...extra });

/** Lo leido por las fuentes, con valores por omision vacios. */
const leidos = (extra = {}) => congelar({
  bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} }, ...extra,
});
const derivarTodo = (extra = {}, tablero = []) => derivarMonitor({ leidos: leidos(extra), tablero, ahoraMs: AHORA });
const derivar = (extra = {}, tablero = []) => derivarTodo(extra, tablero).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const sesiones = (registros, extra = {}) => ({ registros, mensajes: [], actividad: {}, ...extra });
const TABLERO = [
  { codigo: '[009]', titulo: 'Cerebro de la fila', area: 'IDC', estado: 'EN_CURSO', fecha: '2027-01-10' },
  { codigo: '', titulo: 'Negocio inventado A', area: 'IDC', estado: 'CERRADO', fecha: '2027-01-05' },
  { codigo: '', titulo: 'Estudio inventado 1', area: 'CGR', estado: 'ESPERA', fecha: null },
  { codigo: '', titulo: 'Estudio inventado 2', area: 'CGR', estado: 'EN_CURSO', fecha: '2027-01-12' },
  { codigo: '', titulo: 'Ahorro inventado', area: 'INV', estado: 'EN_PAUSA', fecha: '2027-01-02' },
  { codigo: '', titulo: 'Fila de [008] inventada', area: 'IDC', estado: 'EN_CURSO', fecha: null },
];

test('sin datos: los cinco proyectos de desarrollo en pausa, sin etapa ni linea ahora, contadores en cero y listas vacias', () => {
  const m = derivar();
  assert.equal(m.esquema, 'monitor-1');
  assert.deepEqual(m.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009']);
  for (const p of m.proyectos) {
    assert.deepEqual([p.estado, p.etapa, p.ahora, p.agentes, p.area], ['EN_PAUSA', { valor: null, origen: 'sin_dato' }, null, 0, 'IDC'], p.id);
  }
  assert.deepEqual(m.contadores, { trabajando: 0, en_revision: 0, decide_jelk: 0, agentes: 0 });
  assert.deepEqual(m.ceo_idc, { estado: 'SIN_DATO', origen: 'sin_dato', ultimo_item_bandeja_hace_min: null, abiertos: 0 });
  assert.deepEqual([m.eventos, m.programadas, m.pulso.length, m.pulso.every((n) => n === 0)], [[], [], 48, true]);
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('estado: EN_CURSO con un rol activo en 60 min o con commits de 24 h; si no EN_PAUSA; TRABAJANDO cuenta solo <2 min; agentes los roles activos', () => {
  const m = derivar({
    sesiones: sesiones([registro('009', 'desarrollo_cerebro', 30 * SEGUNDO_MS), registro('002', 'desarrollo_pi', 30 * MINUTO_MS), registro('006', 'desarrollo_pi', 61 * MINUTO_MS)]),
    commits: { commits: [commit('007-2026-PIWEB', 5 * HORA_MS)] },
  });
  assert.deepEqual(['002', '006', '007', '009'].map((id) => fila(m, id).estado), ['EN_CURSO', 'EN_PAUSA', 'EN_CURSO', 'EN_CURSO']);
  assert.deepEqual(['002', '006', '007', '009'].map((id) => fila(m, id).agentes), [1, 0, 0, 1]);
  assert.deepEqual([m.contadores.trabajando, m.contadores.agentes], [1, 2]);
});

test('linea ahora: rol (nombre visible), herramienta y objetivo del rol mas reciente en 60 min, origen dato; vencida no sale', () => {
  const m = derivar({
    sesiones: sesiones([
      registro('009', 'desarrollo_cerebro', 10 * MINUTO_MS, { ahora: { ms: AHORA - 10 * MINUTO_MS, herramienta: 'Agent', objetivo: 'planner' } }),
      registro('009', 'fabrica_cerebro', 3 * MINUTO_MS, { ahora: { ms: AHORA - 3 * MINUTO_MS, herramienta: 'gh pr view', objetivo: '12' } }),
      registro('002', 'desarrollo_pi', 70 * MINUTO_MS),
    ]),
  });
  assert.deepEqual(fila(m, '009').ahora, { rol: 'Fábrica Cerebro', herramienta: 'gh pr view', objetivo: '12', origen: 'dato' });
  assert.equal(fila(m, '002').ahora, null);
});

test('contadores: EN_REVISION son los proyectos en REVISION; DECIDE_JELK, los items abiertos con la marca · DECIDE', () => {
  const m = derivar({
    sesiones: sesiones([registro('009', 'desarrollo_cerebro', MINUTO_MS, { etapas: { REVISION: AHORA - MINUTO_MS } }), registro('002', 'desarrollo_pi', MINUTO_MS, { etapas: { REVISION: AHORA - 2 * MINUTO_MS } })]),
    bandeja: [item('Pantalla · DECIDE JELK'), item('Otro · DECIDE CEO'), item('Sin marca'), item('Decide sin punto medio DECIDE'), item('Cerebro · decide JELK')],
  });
  assert.deepEqual([m.contadores.en_revision, m.contadores.decide_jelk], [2, 2]);
  assert.deepEqual(fila(m, '009').etapa, { valor: 'REVISION', origen: 'inferido' });
});

test('TABLERO: las filas de desarrollo toman titulo y fecha de su fila; las demas llevan id por area, sin etapa; las de [008] se descartan', () => {
  const m = derivar({}, TABLERO);
  assert.deepEqual(m.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009', 'i1', 'c1', 'c2', 'v1']);
  assert.deepEqual([fila(m, '009').titulo, fila(m, '009').fecha, fila(m, '002').titulo, fila(m, '008').titulo], ['Cerebro de la fila', '2027-01-10', 'Protección Infantil', 'Inversiones']);
  assert.deepEqual([fila(m, 'c2').area, fila(m, 'c2').estado, fila(m, 'c2').codigo, fila(m, 'c2').etapa, fila(m, 'c2').ahora], ['CGR', 'EN_CURSO', '', { valor: null, origen: 'sin_dato' }, null]);
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('[008]: objetivo siempre null y titulo fijo; la etapa y el rol si salen; ni sus titulos ni los de roles de Inversiones salen en eventos', () => {
  const r = derivarTodo({
    sesiones: sesiones([registro('008', 'desarrollo_inv', MINUTO_MS, { etapas: { PLAN: AHORA - MINUTO_MS }, ahora: { ms: AHORA - MINUTO_MS, herramienta: 'Agent', objetivo: 'planner' } })], {
      mensajes: [{ ms: AHORA - 3 * MINUTO_MS, de: 'fabrica_inv', para: 'lider' }],
    }),
    commits: { commits: [commit(C008, 5 * MINUTO_MS, { asunto: 'cambio de inversiones' }), commit(C009, 6 * MINUTO_MS)] },
    bandeja: [item('Algo de [008] inventado · DECIDE JELK')],
    historial: [
      { tipo: 'MENSAJE', de: 'fabrica_inv', para: 'lider', texto: 'Mensaje de Inversiones', detalle: null, ms: AHORA - MINUTO_MS },
      { tipo: 'CIERRE', de: 'lider', para: 'desarrollo_inv', texto: 'Cierre hacia Inversiones', detalle: null, ms: AHORA - MINUTO_MS },
      { tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: 'Habla de 008 en el titulo', detalle: null, ms: AHORA - MINUTO_MS },
      { tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: 'Mensaje limpio', detalle: null, ms: AHORA - MINUTO_MS },
    ],
  });
  const p = fila(r.monitor, '008');
  assert.deepEqual([p.ahora, p.etapa], [{ rol: 'Desarrollo Inv', herramienta: 'Agent', objetivo: null, origen: 'dato' }, { valor: 'PLAN', origen: 'inferido' }]);
  const de008 = r.monitor.eventos.filter((e) => e.proyecto === '008');
  assert.deepEqual(de008.map((e) => [e.tipo, e.titulo, e.de, e.para]), [['SESION_MSG', null, 'Fábrica Inv', 'Líder de Fábrica'], ['COMMIT', null, null, null]]);
  const titulos = r.monitor.eventos.map((e) => e.titulo).filter((t) => t !== null).sort();
  assert.deepEqual(titulos, ['Mensaje limpio', 'cambio inventado']);
  assert.ok(r.historial.every((e) => e.proyecto !== '008' && e.rol !== 'fabrica_inv' && e.rol !== 'desarrollo_inv'));
  assert.equal(r.monitor.contadores.decide_jelk, 1);
  assert.equal(validarMonitor(JSON.stringify(r.monitor)).ok, true);
});

test('eventos del contrato: COMMIT, DESPLIEGUE, MENSAJE, DECISION, TAREA y SESION_MSG de 24 h, del mas nuevo al mas viejo, con id propio, sin sha ni rutas', () => {
  const m = derivar({
    commits: { commits: [commit(C009, 20 * MINUTO_MS), commit(C002, 30 * MINUTO_MS), commit(C009, 25 * HORA_MS), commit(C009, MINUTO_MS, { autoSync: true }), commit(C009, MINUTO_MS, { repo: 'gestion' }), commit(null, MINUTO_MS)] },
    sesiones: sesiones([registro('009', 'desarrollo_cerebro', 5 * MINUTO_MS, { etapas: { CONSTRUYE: AHORA - 5 * MINUTO_MS } })], { mensajes: [{ ms: AHORA - 8 * MINUTO_MS, de: 'desarrollo_cerebro', para: 'fabrica_cerebro' }] }),
    despliegues: [{ ms: AHORA - 15 * MINUTO_MS, texto: 'abc123abc123 · EN PRODUCCIÓN' }],
    historial: [
      { tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: 'Mensaje 009 inventado', detalle: 'cuerpo', ms: AHORA - 50 * MINUTO_MS },
      { tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: 'Pantalla [009] · DECIDE JELK', detalle: null, ms: AHORA - 55 * MINUTO_MS },
      { tipo: 'CIERRE', de: null, para: 'lider', texto: 'Cierre inventado', detalle: null, ms: AHORA - 60 * MINUTO_MS },
    ],
  });
  assert.deepEqual(m.eventos.map((e) => [e.id, e.hace_min, e.tipo, e.proyecto, e.titulo, e.de, e.para, e.origen]), [
    ['e001', 8, 'SESION_MSG', '009', null, 'Desarrollo Cerebro', 'Fábrica Cerebro', 'dato'],
    ['e002', 15, 'DESPLIEGUE', '009', 'Despliegue verificado', null, null, 'dato'],
    ['e003', 20, 'COMMIT', '009', 'cambio inventado', null, null, 'dato'],
    ['e004', 30, 'COMMIT', '002', 'cambio inventado', null, null, 'dato'],
    ['e005', 50, 'MENSAJE', '009', 'Mensaje 009 inventado', 'Líder de Fábrica', 'Fábrica Cerebro', 'dato'],
    ['e006', 55, 'DECISION', '009', 'Pantalla [009] · DECIDE JELK', 'Líder de Fábrica', 'Fábrica Cerebro', 'dato'],
    ['e007', 60, 'TAREA', null, 'Cierre inventado', null, 'Líder de Fábrica', 'dato'],
  ]);
  assert.ok(!JSON.stringify(m.eventos).includes('abc123'));
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('el historial: los mismos eventos con hora exacta y rol, mas la ACTIVIDAD de las senales; sin SESION_MSG', () => {
  const { historial } = derivarTodo({
    sesiones: sesiones([registro('009', 'desarrollo_cerebro', 5 * MINUTO_MS, { etapas: { PLAN: AHORA - 40 * MINUTO_MS } })], { mensajes: [{ ms: AHORA - MINUTO_MS, de: 'lider', para: null }] }),
    commits: { commits: [commit(C009, 20 * MINUTO_MS)] },
  });
  assert.deepEqual(historial.map((e) => [e.tipo, e.proyecto, e.etapa, e.rol, e.titulo]), [
    ['COMMIT', '009', 'INTEGRA', 'desarrollo_cerebro', 'cambio inventado'],
    ['ACTIVIDAD', '009', 'PLAN', 'desarrollo_cerebro', null],
  ]);
  assert.deepEqual(Object.keys(historial[0]), ['ms', 'proyecto', 'tipo', 'etapa', 'rol', 'titulo']);
});

test('CEO IDC: TRABAJANDO con actividad de menos de 2 min; ESPERANDO con items abiertos para el; minutos desde el ultimo item', () => {
  const abiertos = derivar({ bandeja: [item('Para el CEO', { para: 'ceo_idc' }), item('Otro', { para: 'lider' })], historial: [{ tipo: 'MENSAJE', de: 'lider', para: 'ceo_idc', texto: 'x', detalle: null, ms: AHORA - 90 * MINUTO_MS }] });
  assert.deepEqual(abiertos.ceo_idc, { estado: 'ESPERANDO', origen: 'dato', ultimo_item_bandeja_hace_min: 90, abiertos: 1 });
  const activo = derivar({ sesiones: sesiones([], { actividad: { ceo_idc: AHORA - 30 * SEGUNDO_MS } }) });
  assert.equal(activo.ceo_idc.estado, 'TRABAJANDO');
});

test('pulso: 48 intervalos de 30 s con el ultimo a la derecha; los eventos fuera de los 24 min no cuentan', () => {
  const m = derivar({ commits: { commits: [commit(C009, 5 * SEGUNDO_MS), commit(C009, 20 * SEGUNDO_MS), commit(C009, 40 * SEGUNDO_MS), commit(C009, 23 * MINUTO_MS), commit(C009, 25 * MINUTO_MS)] } });
  assert.equal(m.pulso.length, 48);
  assert.deepEqual([m.pulso[47], m.pulso[46], m.pulso[1], m.pulso[0]], [2, 1, 1, 0]);
  assert.equal(m.pulso.reduce((a, n) => a + n, 0), 4);
});

test('eventos: a lo sumo 300, los mas nuevos; los titulos se cortan a 300 y lo leido no se modifica', () => {
  const muchos = Array.from({ length: 350 }, (_, i) => commit(C009, (i + 1) * SEGUNDO_MS));
  const m = derivar({ commits: { commits: muchos } });
  assert.equal(m.eventos.length, 300);
  assert.equal(m.eventos[0].hace_min, 0);
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
  const largo = 'x'.repeat(400);
  const entrada = leidos({ historial: [{ tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: largo, detalle: null, ms: AHORA - MINUTO_MS }] });
  const antes = JSON.stringify(entrada);
  const { monitor } = derivarMonitor({ leidos: entrada, tablero: [{ ...TABLERO[1], titulo: largo }], ahoraMs: AHORA });
  assert.equal(monitor.eventos[0].titulo.length, 300);
  assert.equal(fila(monitor, 'i1').titulo.length, 300);
  assert.equal(JSON.stringify(entrada), antes);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

test('las mascaras se aplican a titulos, mensajes y filas del TABLERO: sesion local_, socket y UUID inventados no salen', () => {
  const sucio = 'ver local_abcdef123456 en /tmp/cc-socks/x.sock id 123e4567-e89b-12d3-a456-426614174000';
  const m = derivar({ historial: [{ tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: sucio, detalle: null, ms: AHORA - MINUTO_MS }] }, [{ ...TABLERO[1], titulo: sucio }]);
  const texto = JSON.stringify(m);
  for (const crudo of ['local_abcdef', 'cc-socks', '123e4567']) assert.ok(!texto.includes(crudo), crudo);
});

test('M1: ruta absoluta y sha se enmascaran en titulos de commits, mensajes y TABLERO; controles y bidi se quitan', () => {
  const sucio = 'fix (a1b2c3d4e5f6) en /Users/inventado/secreto y ~/otra/ruta o /private/tmp/x \u202e\u200bfin\u0007';
  const r = derivarTodo({
    commits: { commits: [commit(C009, 5 * MINUTO_MS, { asunto: sucio })] },
    historial: [{ tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: sucio, detalle: null, ms: AHORA - MINUTO_MS }],
  }, [{ ...TABLERO[1], titulo: sucio }]);
  const texto = JSON.stringify([r.monitor, r.historial]);
  for (const crudo of ['a1b2c3d4e5f6', '/Users', 'secreto', '~/otra', '/private', '\\u202e', '\\u200b', '\\u0007']) assert.ok(!texto.includes(crudo), crudo);
  assert.ok(r.monitor.eventos.some((e) => e.tipo === 'COMMIT' && e.titulo.includes('fix (') && e.titulo.includes('fin')));
  assert.equal(validarMonitor(JSON.stringify(r.monitor)).ok, true);
});

test('M1: un titulo con Inversiones, Inv, Fabrica Inv, Desarrollo Inv o 008 se descarta del monitor y del historial', () => {
  const palabras = ['Cierre de Fábrica Inversiones: rebalanceo 123456 USD', 'Algo de Inv hoy', 'Mensaje de Fábrica Inv', 'Nota de Desarrollo Inv', 'Tema INV', 'ver 008', 'Inversión nueva'];
  const r = derivarTodo({
    commits: { commits: palabras.map((t, i) => commit(C009, (i + 1) * MINUTO_MS, { asunto: t })) },
    historial: palabras.map((t, i) => ({ tipo: 'CIERRE', de: 'lider', para: 'fabrica_cerebro', texto: t, detalle: null, ms: AHORA - (i + 20) * MINUTO_MS })),
  }, palabras.map((t) => ({ ...TABLERO[1], titulo: t })));
  const texto = JSON.stringify([r.monitor.eventos, r.historial]);
  for (const crudo of ['Inversiones', 'rebalanceo', 'Inv', 'INV', '008', 'Inversión']) assert.ok(!texto.includes(crudo), crudo);
  assert.deepEqual(r.monitor.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009']);
  assert.equal(r.monitor.eventos.length + r.historial.length, 0);
});

test('M1: una fila INV del TABLERO no emite su titulo: va fija como Inversiones, sin montos', () => {
  const m = derivar({}, [{ codigo: '', titulo: 'Bono ficticio 50.000 USD', area: 'INV', estado: 'EN_CURSO', fecha: null }]);
  const f = fila(m, 'v1');
  assert.deepEqual([f.titulo, f.area], ['Inversiones', 'INV']);
  const etiquetada = fila(derivar({}, [{ codigo: '', titulo: 'Inmueble', area: 'INV', estado: 'EN_CURSO', fecha: null }]), 'v1');
  assert.equal(etiquetada.titulo, 'Inmueble');
  const conCodigo = derivar({}, [{ codigo: '[SECRETO1]', titulo: 'Inmueble', area: 'INV', estado: 'EN_CURSO', fecha: null }]);
  assert.equal(fila(conCodigo, 'v1').codigo, '');
  assert.ok(!JSON.stringify(conCodigo).includes('SECRETO1'));
  assert.equal(validarMonitor(JSON.stringify(conCodigo)).ok, true);
  assert.ok(!JSON.stringify(m).includes('50.000'));
  assert.equal(validarMonitor(JSON.stringify(m)).ok, true);
});

test('numero-ano de contrato: se quita de titulos de commits, mensajes y filas; los rangos de anos quedan', () => {
  const r = derivarTodo({
    commits: { commits: [commit(C009, 5 * MINUTO_MS, { asunto: 'Contrato 453-2025 de ejemplo' })] },
    historial: [{ tipo: 'MENSAJE', de: 'lider', para: 'fabrica_cerebro', texto: 'Plan 2026-2030 y estudio 12-2026', detalle: null, ms: AHORA - MINUTO_MS }],
  }, [{ ...TABLERO[1], titulo: 'A 7-2025 y B 99-2024' }]);
  const titulos = r.monitor.eventos.map((e) => e.titulo).sort();
  assert.deepEqual(titulos, ['Contrato de ejemplo', 'Plan 2026-2030 y estudio']);
  assert.equal(fila(r.monitor, 'i1').titulo, 'A y B');
  assert.deepEqual(r.historial.map((e) => e.titulo).sort(), ['Contrato de ejemplo', 'Plan 2026-2030 y estudio']);
});
