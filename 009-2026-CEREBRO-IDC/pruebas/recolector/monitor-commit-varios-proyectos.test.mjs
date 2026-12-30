// Orden 30-12-D · F2 (monitor): un commit que toca VARIOS proyectos del monitor sale como un evento COMMIT por proyecto (tira e historial), el pulso lo cuenta UNA vez,
// la foto `cerebro-2` lo sigue contando una vez y por su primera carpeta, y la etapa mira todas las carpetas que toca. El commit del lector trae `carpetas` (todas las
// carpetas de proyecto que toca, en el orden canonico de CARPETA_PROYECTO_MONITOR; puede ser []) y `carpeta` = carpetas[0] o null; un commit viejo trae solo `carpeta`.
// Todo en memoria y con datos inventados; los asuntos llevan una palabra unica (letras) para buscarla en cada salida.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { derivarFoto } from '../../recolector/compuerta.mjs';
import { eventosCommit, commitsHoy } from '../../recolector/derivar.mjs';
import { serializar } from '../../recolector/foto.mjs';
import { ESTADO_INICIAL } from '../../recolector/estado.mjs';
import { crearHistorial } from '../../recolector/historial-monitor.mjs';
import * as etapas from '../../recolector/monitor-etapas.mjs';
import { CARPETA_PROYECTO_MONITOR, MINUTO_MS, DIA_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { inicioDiaBogota } from '../../recolector/tiempo.mjs';
import { validarMonitor, validarEventoHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_EVENTOS_MAX } from '../../sitio/esquema/monitor-esquema.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-05-20T16:30:00Z');
const PUNTA = '4b7d1f3a5c8e0a2d4b6f8a1c3e5a7c9e1b3d5f70';
const C = {
  '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB',
  '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC', '010': '010-2026-VIGIA-SOCIAL',
};
const ORDEN = Object.keys(CARPETA_PROYECTO_MONITOR);
const PROYECTOS = Object.values(CARPETA_PROYECTO_MONITOR);
const PALABRA = 'zqmarcadora';
const MIN_A = 11;
const MIN_B = 29;
const MIN_PULSO = 7;
const ENTRADAS_AL_AZAR = 457;
const SEMILLA = 20270520;
const MAX_MIN_AZAR = 19;
const COMMITS_PARA_TOPE = 163;
const hace = (min) => AHORA - min * MINUTO_MS;

/** Un commit del lector nuevo: `carpetas` en el orden canonico y `carpeta` = la primera o null. */
const commit = (proyectos, min, extra = {}) => {
  const carpetas = congelar(ORDEN.filter((k) => proyectos.includes(CARPETA_PROYECTO_MONITOR[k])));
  return { repo: 'codigo', ms: hace(min), carpeta: carpetas[0] ?? null, carpetas, autoSync: false, asunto: `cambio ${PALABRA}`, ...extra };
};
/** Un commit con la forma vieja: solo `carpeta`. */
const viejo = (carpeta, min, extra = {}) => ({ repo: 'codigo', ms: hace(min), carpeta, autoSync: false, asunto: `cambio ${PALABRA}`, ...extra });

const leidos = (commits, despliegues = []) => congelar({
  bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues,
  sesiones: { registros: [], mensajes: [], actividad: {} },
});
const derivar = (commits, extra = {}) => derivarMonitor({ leidos: leidos(commits, extra.despliegues), tablero: [], ahoraMs: AHORA, ...extra.opciones });
const deCommit = (m) => m.eventos.filter((e) => e.tipo === 'COMMIT');
const suma = (v) => v.reduce((a, n) => a + n, 0);
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const esConocido = (v) => v !== null && v !== undefined;

// ---- el ayudante unico ----------------------------------------------------------------------------------------------
test('proyectosDeCommit: usa `carpetas` si es lista; si no, `[carpeta]`; sin repetidos, sin null y en orden estable', () => {
  assert.equal(typeof etapas.proyectosDeCommit, 'function');
  const p = etapas.proyectosDeCommit;
  assert.deepEqual(p({ carpetas: [C['002'], C['009']], carpeta: C['002'] }), ['002', '009']);
  assert.deepEqual(p({ carpetas: [C['009'], C['002']], carpeta: C['009'] }), ['009', '002'], 'el orden es el de la lista, no uno propio');
  assert.deepEqual(p({ carpetas: [C['009'], C['009'], C['010'], C['009']] }), ['009', '010']);
  assert.deepEqual(p({ carpetas: [], carpeta: C['009'] }), [], 'carpetas [] manda sobre `carpeta`: el commit no toca ningun proyecto');
  assert.deepEqual(p({ carpetas: [C['010']], carpeta: null }), ['010']);
  assert.deepEqual(p({ carpetas: [C['009']], carpeta: C['002'] }), ['009'], 'si discrepan, manda `carpetas`');
  assert.deepEqual(p({ carpeta: C['008'] }), ['008']);
  assert.deepEqual(p({ carpeta: null }), []);
  assert.deepEqual(p({}), []);
});

test('proyectosDeCommit: lo que no es carpeta del monitor se ignora (otras carpetas, no-textos, `carpetas` que no es lista)', () => {
  const p = etapas.proyectosDeCommit;
  assert.deepEqual(p({ carpetas: ['.github', C['009'], null, 7, {}, '', `${C['009']}/x`, '010-2026-vigia-social', C['002']] }), ['009', '002']);
  assert.deepEqual(p({ carpetas: C['009'], carpeta: C['002'] }), ['002'], '`carpetas` de otra forma que lista: se usa `carpeta`');
  assert.deepEqual(p({ carpetas: null, carpeta: C['006'] }), ['006']);
  assert.deepEqual(p({ carpetas: { 0: C['009'], length: 1 }, carpeta: null }), []);
  assert.deepEqual(p({ carpeta: 5 }), []);
  assert.deepEqual(p({ carpeta: '.github' }), []);
  assert.deepEqual(p({ carpeta: 'constructor' }), []);
  assert.deepEqual(p({ carpetas: ['__proto__', 'toString', 'hasOwnProperty'] }), []);
  const dado = congelar({ carpetas: congelar([C['009']]), carpeta: C['009'] });
  assert.deepEqual(p(dado), ['009']);
  assert.equal(p(dado) === p(dado), false, 'una lista nueva en cada llamada: nadie comparte estado');
});

// ---- #2 · un commit en 002 y 009 ----------------------------------------------------------------------------------------
test('#2 un commit en 002 y 009: DOS eventos COMMIT (uno por proyecto) en la tira, con la misma hora, ids distintos y monitor valido', () => {
  const { monitor } = derivar([commit(['002', '009'], MIN_A)]);
  const eventos = deCommit(monitor);
  assert.deepEqual(eventos.map((e) => [e.proyecto, e.hace_min, e.titulo, e.de, e.para, e.origen]), [['002', MIN_A, null, null, null, 'dato'], ['009', MIN_A, null, null, null, 'dato']]);
  assert.deepEqual(monitor.eventos.map((e) => e.id), ['e001', 'e002']);
  const r = validarMonitor(JSON.stringify(monitor));
  assert.equal(r.ok, true, r.codigo);
});

test('#2 en el historial salen los dos, cada uno con el rol de Desarrollo de SU producto y el titulo de siempre; los dos validan', () => {
  const { historial } = derivar([commit(['002', '009'], MIN_A)]);
  assert.deepEqual(
    historial.map((e) => [e.proyecto, e.rol, e.titulo, e.tipo, e.etapa]),
    [['002', 'desarrollo_pi', `cambio ${PALABRA}`, 'COMMIT', 'INTEGRA'], ['009', 'desarrollo_cerebro', `cambio ${PALABRA}`, 'COMMIT', 'INTEGRA']],
  );
  for (const e of historial) assert.equal(validarEventoHistorial(e).ok, true);
});

test('#2 la foto cuenta el commit UNA vez y con el producto de su primera carpeta (pi); commits_hoy lo cuenta una vez', () => {
  const c = commit(['002', '009'], MIN_A);
  const eventos = eventosCommit({ commits: [c], corteMs: null, ahoraMs: AHORA });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.repo, e.producto, e.cantidad]), [['COMMIT', 'codigo', 'pi', 1]]);
  assert.equal(commitsHoy({ commits: [c], inicioDiaMs: inicioDiaBogota(AHORA) }), 1);
});

test('#2 el pulso cuenta el commit UNA vez aunque toque dos proyectos: igual que el de un solo proyecto a la misma hora', () => {
  const sin = derivar([]).monitor.pulso;
  const uno = derivar([viejo(C['002'], MIN_PULSO)]).monitor.pulso;
  const dos = derivar([commit(['002', '009'], MIN_PULSO)]).monitor.pulso;
  assert.equal(suma(sin), 0);
  assert.equal(suma(uno), 1);
  assert.deepEqual(dos, uno);
  const tres = derivar([commit(['002', '006', '007', '008', '009'], MIN_PULSO)]).monitor.pulso;
  assert.deepEqual(tres, uno, 'cinco proyectos, una cuenta');
});

test('#2 los dos proyectos pasan a tener evento: el filtro por cada proyecto de la pagina lo encuentra (proyecto del evento = ese proyecto)', () => {
  const { monitor } = derivar([commit(['006', '007'], MIN_A)]);
  assert.deepEqual(new Set(monitor.eventos.map((e) => e.proyecto)), new Set(['006', '007']));
  assert.equal(monitor.eventos.length, 2);
});

// ---- #3 · 008 con otro proyecto: privacidad -------------------------------------------------------------------------------
const salidasDe = (d) => [JSON.stringify(d.monitor.eventos), JSON.stringify(d.historial)];

test('#3 un commit en 008 y 009: dos eventos en la tira y NINGUN trozo del asunto en la tira ni en el historial', () => {
  const asunto = `ajuste ${PALABRA} en 008 con /Users/inventado/ruta y 7f3a9c1d52be`;
  const d = derivar([commit(['008', '009'], MIN_A, { asunto })]);
  assert.deepEqual(deCommit(d.monitor).map((e) => [e.proyecto, e.titulo]), [['008', null], ['009', null]]);
  for (const salida of salidasDe(d)) for (const trozo of [PALABRA, 'ajuste', 'Users', 'inventado', '7f3a9c1d52be']) assert.equal(salida.includes(trozo), false, trozo);
  assert.deepEqual(d.historial.map((e) => [e.proyecto, e.titulo]), [['009', null]], 'el de 009 sale sin titulo y el de 008 no sale del historial');
  assert.equal(validarMonitor(JSON.stringify(d.monitor)).ok, true);
});

test('#3 el evento del otro proyecto sale sin titulo con CUALQUIER otro proyecto y con tres proyectos; el asunto jamas llega por la fila de otro', () => {
  for (const otros of [['002'], ['006'], ['007'], ['009'], ['010'], ['002', '009'], ['002', '006', '007', '009', '010']]) {
    const d = derivar([commit(['008', ...otros], MIN_A)]);
    for (const salida of salidasDe(d)) assert.equal(salida.includes(PALABRA), false, otros.join());
    assert.deepEqual(d.historial.map((e) => e.titulo).filter((t) => t !== null), [], otros.join());
    assert.deepEqual(deCommit(d.monitor).map((e) => e.proyecto), ['008', ...otros].sort(), otros.join());
  }
});

test('#3 sin 008 el titulo del historial se conserva (la privacidad es solo de 008): 002 con 009 y 009 con 010', () => {
  assert.deepEqual(derivar([commit(['002', '009'], MIN_A)]).historial.map((e) => e.titulo), [`cambio ${PALABRA}`, `cambio ${PALABRA}`]);
  assert.deepEqual(derivar([commit(['009', '010'], MIN_A)]).historial.map((e) => [e.proyecto, e.titulo]), [['009', `cambio ${PALABRA}`], ['010', null]]);
});

test('#3 un commit SOLO de 008 sigue igual: un evento 008 sin titulo y fuera del historial', () => {
  const d = derivar([commit(['008'], MIN_A)]);
  assert.deepEqual(deCommit(d.monitor).map((e) => [e.proyecto, e.titulo]), [['008', null]]);
  assert.deepEqual(d.historial, []);
});

// ---- #4 · 009 con 010 -------------------------------------------------------------------------------------------------
test('#4 un commit en 009 y 010: dos eventos; el de 009 conserva su titulo de historial y el de 010 va sin titulo ni rol', () => {
  const d = derivar([commit(['009', '010'], MIN_A)]);
  assert.deepEqual(deCommit(d.monitor).map((e) => [e.proyecto, e.hace_min]), [['009', MIN_A], ['010', MIN_A]]);
  assert.deepEqual(d.historial, [
    { ms: hace(MIN_A), proyecto: '009', tipo: 'COMMIT', etapa: 'INTEGRA', rol: 'desarrollo_cerebro', titulo: `cambio ${PALABRA}` },
    { ms: hace(MIN_A), proyecto: '010', tipo: 'COMMIT', etapa: 'INTEGRA', rol: null, titulo: null },
  ]);
  assert.equal(validarMonitor(JSON.stringify(d.monitor)).ok, true);
});

test('#4 [010] sigue FUERA del pulso: 009+010 suma 1 (el de 009); 010+002 suma 1 (el de 002); 010 solo suma 0', () => {
  const n = (commits) => suma(derivar(commits).monitor.pulso);
  assert.equal(n([commit(['009', '010'], MIN_PULSO)]), 1);
  assert.equal(n([commit(['002', '010'], MIN_PULSO)]), 1);
  assert.equal(n([commit(['010'], MIN_PULSO)]), 0);
  assert.equal(n([commit(['009', '010'], MIN_PULSO), commit(['010'], MIN_PULSO), commit(['002'], MIN_PULSO)]), 2);
});

test('#4 el pulso no depende del orden de `carpetas`: con [010, 002] (fuera del orden canonico) el commit sigue sumando 1, por el de 002, y los eventos salen en el orden de la lista', () => {
  const alReves = { ...commit(['002', '010'], MIN_PULSO), carpetas: congelar([C['010'], C['002']]), carpeta: C['010'] };
  const { monitor, historial } = derivar([alReves]);
  assert.equal(suma(monitor.pulso), 1);
  assert.deepEqual(deCommit(monitor).map((e) => e.proyecto), ['010', '002']);
  assert.deepEqual(historial.map((e) => e.proyecto), ['010', '002']);
});

// ---- #5 y #6 · commits que no tocan ningun proyecto ---------------------------------------------------------------------
test('#5 y #6 un commit que solo toca `.github` o la raiz (carpetas []): ningun evento, ni historial ni pulso; commits_hoy lo cuenta', () => {
  const vacios = [commit([], MIN_A), { ...commit([], MIN_A), carpeta: '.github' }, viejo('.github', MIN_A), viejo(null, MIN_A), viejo('', MIN_A), viejo('README.md', MIN_A)];
  for (const c of vacios) {
    const d = derivar([c]);
    assert.deepEqual(d.monitor.eventos, [], JSON.stringify(c.carpeta));
    assert.deepEqual(d.historial, []);
    assert.equal(suma(d.monitor.pulso), 0);
    assert.equal(commitsHoy({ commits: [c], inicioDiaMs: inicioDiaBogota(AHORA) }), 1);
  }
});

test('#5 un commit sin proyecto no cambia NADA del monitor respecto de no tener el commit (contadores, filas, etapas)', () => {
  const sin = derivar([]).monitor;
  const con = derivar([commit([], MIN_A)]).monitor;
  assert.deepEqual({ ...con, generado: null }, { ...sin, generado: null });
});

test('#5 el commit vacio no mezcla a los demas: junto a uno de 009 solo sale el de 009', () => {
  const { monitor } = derivar([commit([], MIN_B), commit(['009'], MIN_A)]);
  assert.deepEqual(deCommit(monitor).map((e) => [e.proyecto, e.hace_min]), [['009', MIN_A]]);
});

// ---- #7 · el evento sale de `carpetas`, no de `carpeta` --------------------------------------------------------------------
test('#7 (a4e4937e6: `.github` + 010) con carpetas [010] y `carpeta` null el evento de 010 sale igual; con `carpeta` de otro proyecto NO se usa', () => {
  const sinCarpeta = { ...commit(['010'], MIN_A), carpeta: null };
  assert.deepEqual(deCommit(derivar([sinCarpeta]).monitor).map((e) => e.proyecto), ['010']);
  const discrepa = { ...commit(['009'], MIN_A), carpeta: C['002'] };
  assert.deepEqual(deCommit(derivar([discrepa]).monitor).map((e) => e.proyecto), ['009']);
  const vacioConCarpeta = { ...commit([], MIN_A), carpeta: C['009'] };
  assert.deepEqual(derivar([vacioConCarpeta]).monitor.eventos, [], 'carpetas [] manda: no hay evento aunque `carpeta` diga 009');
  const tres = [commit(['010'], MIN_A), commit(['010'], MIN_A + 1), commit(['010'], MIN_A + 2)];
  assert.equal(deCommit(derivar(tres).monitor).length, 3, 'la tira trae 3 eventos de 010, no 2');
});

// ---- commits viejos (solo `carpeta`) y commits nuevos con una sola carpeta: misma salida -----------------------------------------
test('un commit con la forma vieja (solo `carpeta`) y uno nuevo con la misma carpeta dan el MISMO monitor, historial y foto, para cada carpeta de proyecto y para las que no lo son', () => {
  for (const carpeta of [...Object.values(C), '.github', null, 'otra-cosa']) {
    const nuevo = commit(PROYECTOS.filter((p) => carpeta === C[p]), MIN_A);
    assert.equal(nuevo.carpeta, carpeta !== null && Object.values(C).includes(carpeta) ? carpeta : null);
    const a = derivar([viejo(nuevo.carpeta, MIN_A)]);
    const b = derivar([nuevo]);
    assert.deepEqual(b.monitor, a.monitor, String(carpeta));
    assert.deepEqual(b.historial, a.historial, String(carpeta));
  }
});

test('commits viejos y nuevos mezclados en la misma corrida: cada uno aporta sus eventos y todo valida', () => {
  const { monitor, historial } = derivar([viejo(C['002'], 41), commit(['006', '010'], 31), viejo(C['009'], 21), commit(['007', '008'], MIN_A)]);
  assert.deepEqual(deCommit(monitor).map((e) => [e.proyecto, e.hace_min]), [['007', MIN_A], ['008', MIN_A], ['009', 21], ['006', 31], ['010', 31], ['002', 41]]);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
  for (const e of historial) assert.equal(validarEventoHistorial(e).ok, true);
});

// ---- foto.json: igual byte a byte ---------------------------------------------------------------------------------------------
const aleatorio = (semilla) => {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const elegir = (azar, lista) => lista[Math.floor(azar() * lista.length)];
const sinOrden = (azar, lista) => lista.filter(() => azar() < 0.4);

const fuentesDeFoto = (commits) => ({
  estado: ESTADO_INICIAL, vigia: { pi: 0, bi: 0, piweb: 0, inversiones: 0 }, bandeja: [], historial: [], despliegues: [],
  commits: { commits, puntas: { codigo: null, gestion: null, odin: null } },
  sesiones: { actividad: {}, acciones: {}, deducidos: {}, integraciones: {}, tareas: {}, mensajes: [], llamadas: [], estado: {} },
  odin: { syncs: [], masViejoSinSubirMs: null, sincronizado: true, pendientes: '0', ultimaSyncMs: hace(5) },
});

test('foto.json queda IGUAL byte a byte (y el estado que se guarda) con commits que solo traen `carpeta` y con commits que traen ademas `carpetas` (carpeta = carpetas[0])', () => {
  const azar = aleatorio(SEMILLA);
  for (let i = 0; i < ENTRADAS_AL_AZAR; i += 1) {
    const n = 1 + Math.floor(azar() * 5);
    const nuevos = Array.from({ length: n }, (_, k) => commit(sinOrden(azar, PROYECTOS), 1 + k * 3 + Math.floor(azar() * 3), { autoSync: azar() < 0.1, asunto: `cambio ${PALABRA}${k}` }));
    const viejos = nuevos.map(({ carpetas, ...resto }) => resto);
    const a = derivarFoto(fuentesDeFoto(viejos), AHORA);
    const b = derivarFoto(fuentesDeFoto(nuevos), AHORA);
    assert.ok(serializar(b.foto).valor.equals(serializar(a.foto).valor), `entrada ${i}`);
    assert.deepEqual(JSON.parse(JSON.stringify(b.siguiente)), JSON.parse(JSON.stringify(a.siguiente)), `estado ${i}`);
  }
});

test('foto.json: un commit de 002 y 009 sigue siendo UN evento del producto pi, y uno de `.github` + 010 un COMMIT sin producto (como siempre)', () => {
  const dos = derivarFoto(fuentesDeFoto([commit(['002', '009'], MIN_A)]), AHORA).foto;
  assert.deepEqual(dos.eventos.map((e) => [e.tipo, e.producto, e.cantidad]), [['COMMIT', 'pi', 1]]);
  const vigia = derivarFoto(fuentesDeFoto([commit(['010'], MIN_A)]), AHORA).foto;
  assert.deepEqual(vigia.eventos.map((e) => [e.tipo, e.producto, e.cantidad]), [['COMMIT', null, 1]]);
  assert.equal(vigia.nodos.github.commits_hoy, 1);
});

// ---- lo que no cambia: filtros ---------------------------------------------------------------------------------------------
test('no hay evento para auto-sync, repo distinto de codigo, hora futura ni mas de 24 h, en ninguno de los proyectos del commit', () => {
  const casos = [
    commit(['002', '009'], MIN_A, { autoSync: true }), commit(['002', '009'], MIN_A, { repo: 'gestion' }), commit(['002', '009'], MIN_A, { repo: 'odin' }),
    { ...commit(['002', '009'], 0), ms: AHORA + MINUTO_MS }, { ...commit(['002', '009'], 0), ms: AHORA - DIA_MS - MINUTO_MS },
  ];
  for (const c of casos) {
    const d = derivar([c]);
    assert.deepEqual(d.monitor.eventos, [], JSON.stringify([c.repo, c.autoSync, c.ms - AHORA]));
    assert.deepEqual(d.historial, []);
    assert.equal(suma(d.monitor.pulso), 0);
  }
});

test('los ids de la tira siguen siendo e001, e002... sin huecos ni repetidos con un commit de cinco proyectos, y valida', () => {
  const { monitor } = derivar([commit(['002', '006', '007', '008', '009', '010'], MIN_A), viejo(C['009'], MIN_B)]);
  assert.equal(monitor.eventos.length, 7);
  assert.deepEqual(monitor.eventos.map((e) => e.id), ['e001', 'e002', 'e003', 'e004', 'e005', 'e006', 'e007']);
  assert.equal(new Set(monitor.eventos.map((e) => e.id)).size, 7);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

test('el tope de 300 eventos se mantiene: con commits de dos proyectos la tira trae 300 (los mas nuevos), valida, y no desplaza al mas nuevo', () => {
  const muchos = Array.from({ length: COMMITS_PARA_TOPE }, (_, i) => commit(['002', '009'], MIN_A, { ms: hace(MIN_A) - i * 997 }));
  const { monitor } = derivar([commit(['006'], 1), ...muchos]);
  assert.equal(monitor.eventos.length, MONITOR_EVENTOS_MAX);
  assert.deepEqual([monitor.eventos[0].proyecto, monitor.eventos[0].hace_min], ['006', 1]);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
  assert.equal(new Set(monitor.eventos.map((e) => e.id)).size, MONITOR_EVENTOS_MAX);
});

// ---- historial: la clave de deduplicacion no los junta --------------------------------------------------------------------------
test('el historial NO junta los dos eventos de un commit (misma hora, tipo, etapa, rol y titulo; solo cambia el proyecto) ni al guardarlos dos veces', async () => {
  await conTemporal(async (d) => {
    const estado = path.join(d, 'estado');
    fs.mkdirSync(estado, { mode: 0o700 });
    const almacen = crearHistorial({ dir: estado });
    const { historial } = derivar([commit(['006', '007'], MIN_A)]);
    assert.deepEqual(historial.map((e) => [e.proyecto, e.rol, e.titulo]), [['006', 'desarrollo_pi', `cambio ${PALABRA}`], ['007', 'desarrollo_pi', `cambio ${PALABRA}`]]);
    assert.deepEqual((await almacen.guardar({ eventos: historial, ahoraMs: AHORA })), { ok: true, escrito: true });
    const dia = fs.readdirSync(path.join(estado, 'historial'))[0];
    const leer = () => JSON.parse(fs.readFileSync(path.join(estado, 'historial', dia), 'utf8')).eventos;
    assert.deepEqual(leer().map((e) => e.proyecto).sort(), ['006', '007']);
    assert.deepEqual((await almacen.guardar({ eventos: historial, ahoraMs: AHORA })), { ok: true, escrito: false });
    assert.equal(leer().length, 2);
    const otra = crearHistorial({ dir: estado });
    assert.deepEqual((await otra.guardar({ eventos: historial, ahoraMs: AHORA })), { ok: true, escrito: false }, 'tras un reinicio (otra memoria) tampoco se duplican');
    assert.equal(leer().length, 2);
  });
});

// ---- la etapa y el estado de respaldo miran todas las carpetas -----------------------------------------------------------------
test('commitsDeProyecto: un commit cuenta para CADA proyecto que toca; el de otro proyecto, auto-sync o de otro repo, no', () => {
  const commits = [commit(['002', '009'], MIN_A), commit(['006'], MIN_A, { autoSync: true }), commit(['007'], MIN_A, { repo: 'gestion' }), viejo(C['008'], MIN_A), commit([], MIN_A)];
  assert.equal(etapas.commitsDeProyecto(commits, '002').length, 1);
  assert.equal(etapas.commitsDeProyecto(commits, '009').length, 1);
  assert.equal(etapas.commitsDeProyecto(commits, '008').length, 1);
  for (const p of ['006', '007', '010']) assert.equal(etapas.commitsDeProyecto(commits, p).length, 0, p);
});

test('etapaDe: INTEGRA de [010] por un commit que lo toca como SEGUNDA carpeta o con `carpeta` null; sin ese commit, SIN_DATO', () => {
  const datos = (commits) => etapas.etapaDe({ proyecto: '010', commits, despliegues: [], ahoraMs: AHORA });
  assert.deepEqual(datos([commit(['002', '010'], MIN_A)]), { etapa: 'INTEGRA', origen: 'dato', edadMs: MIN_A * MINUTO_MS });
  assert.deepEqual(datos([{ ...commit(['010'], MIN_A), carpeta: null }]), { etapa: 'INTEGRA', origen: 'dato', edadMs: MIN_A * MINUTO_MS });
  assert.equal(datos([commit(['002', '009'], MIN_A)]).etapa, 'SIN_DATO');
  assert.equal(datos([commit([], MIN_A)]).etapa, 'SIN_DATO');
});

test('etapaDe de [009] con despliegue conocido: un commit en 002 y 009 posterior al despliegue es INTEGRA; uno anterior, DESPLIEGUE', () => {
  const despliegues = [{ ms: hace(MIN_B), producto: 'cerebro' }];
  const de = (commits) => etapas.etapaDe({ proyecto: '009', commits, despliegues, ahoraMs: AHORA });
  assert.deepEqual(de([commit(['002', '009'], MIN_A)]), { etapa: 'INTEGRA', origen: 'dato', edadMs: MIN_A * MINUTO_MS });
  assert.equal(de([commit(['002', '009'], MIN_B + 5)]).etapa, 'DESPLIEGUE');
});

test('el estado de respaldo de una fila (sin TABLERO): un commit que toca a [010] como segunda carpeta la pone EN_CURSO; sin el, EN_PAUSA', () => {
  const sin = derivar([commit(['002'], MIN_A)]).monitor;
  const con = derivar([commit(['002', '010'], MIN_A)]).monitor;
  assert.equal(fila(sin, '010').estado, 'EN_PAUSA');
  assert.equal(fila(con, '010').estado, 'EN_CURSO');
  assert.equal(fila(con, '002').estado, 'EN_CURSO');
});

// ---- cruce con la etapa (10): la tira y la etapa dicen los mismos proyectos para la misma historia -----------------------------------
test('#10 cruce: los proyectos con evento COMMIT en la tira son los de commitsDeProyecto, y la etapa INTEGRA de 008, 009 y 010 sale de los mismos', () => {
  const azar = aleatorio(SEMILLA + 10);
  const antes = hace(MAX_MIN_AZAR + 60);
  const opciones = { despliegueActivo: { ms: antes }, version008: { version: 'a1b2c3d4e5f6', desplegadoMs: antes } };
  for (let i = 0; i < ENTRADAS_AL_AZAR; i += 1) {
    const n = Math.floor(azar() * 6);
    const commits = Array.from({ length: n }, () => commit(sinOrden(azar, PROYECTOS), 1 + Math.floor(azar() * MAX_MIN_AZAR), { autoSync: azar() < 0.15 }));
    const { monitor } = derivar(commits, { opciones });
    const tira = new Set(deCommit(monitor).map((e) => e.proyecto));
    // el oraculo sale de `carpetas` (lo que el commit TOCA), sin usar ninguno de los dos consumidores que se cruzan
    const tocados = new Set(commits.filter((c) => !c.autoSync).flatMap((c) => c.carpetas.map((k) => CARPETA_PROYECTO_MONITOR[k])));
    for (const p of PROYECTOS) {
      const propios = etapas.commitsDeProyecto(commits, p);
      assert.equal(tira.has(p), tocados.has(p), `entrada ${i} · tira ${p}`);
      assert.equal(propios.length > 0, tocados.has(p), `entrada ${i} · commitsDeProyecto ${p}`);
      if (!['008', '009', '010'].includes(p)) continue;
      const f = fila(monitor, p);
      assert.equal(f.etapa.valor, propios.length > 0 ? 'INTEGRA' : (p === '010' ? null : 'DESPLIEGUE'), `entrada ${i} · etapa ${p}`);
      const masNuevo = propios.length > 0 ? Math.min(...deCommit(monitor).filter((e) => e.proyecto === p).map((e) => e.hace_min)) : null;
      if (propios.length > 0) assert.equal(f.etapa.hace_min, masNuevo, `entrada ${i} · hace_min ${p}`);
    }
  }
});

// ---- propiedades sobre entradas al azar --------------------------------------------------------------------------------------
test('al azar (commits de 0, 1 y 2 o mas proyectos): un evento por proyecto, el pulso cuenta cada commit una vez, 008 nunca filtra su asunto y todo valida', () => {
  const azar = aleatorio(SEMILLA + 1);
  let con008 = 0;
  let multiples = 0;
  for (let i = 0; i < ENTRADAS_AL_AZAR; i += 1) {
    const n = Math.floor(azar() * 7);
    const proyectosDe = Array.from({ length: n }, () => (azar() < 0.2 ? [] : (azar() < 0.5 ? [elegir(azar, PROYECTOS)] : sinOrden(azar, PROYECTOS))));
    const commits = proyectosDe.map((ps, k) => commit(ps, 1 + Math.floor(azar() * MAX_MIN_AZAR), { asunto: `cambio ${PALABRA}${String.fromCharCode(97 + k)}${String.fromCharCode(97 + (i % 26))}` }));
    const d = derivar(commits);
    const esperados = suma(proyectosDe.map((ps) => ps.length));
    assert.equal(deCommit(d.monitor).length, esperados, `entrada ${i}`);
    assert.equal(suma(d.monitor.pulso), proyectosDe.filter((ps) => ps.some((p) => p !== '010')).length, `pulso ${i}`);
    assert.equal(new Set(d.monitor.eventos.map((e) => e.id)).size, d.monitor.eventos.length);
    const r = validarMonitor(JSON.stringify(d.monitor));
    assert.equal(r.ok, true, `${r.codigo} ${i}`);
    for (const e of d.historial) assert.equal(validarEventoHistorial(e).ok, true);
    proyectosDe.forEach((ps, k) => {
      if (ps.length > 1) multiples += 1;
      if (!ps.includes('008')) return;
      con008 += 1;
      const marca = `${PALABRA}${String.fromCharCode(97 + k)}${String.fromCharCode(97 + (i % 26))}`;
      for (const salida of salidasDe(d)) assert.equal(salida.includes(marca), false, `entrada ${i} commit ${k}`);
    });
  }
  assert.ok(con008 > 50 && multiples > 50, `la entrada ejerce los casos (${con008}, ${multiples})`);
});

test('el orden de los commits en la entrada no cambia la tira (se ordena por hora; el empate de los dos eventos de un commit conserva el orden de `carpetas`)', () => {
  const a = commit(['002', '009'], MIN_A);
  const b = commit(['006', '010'], MIN_B);
  const x = derivar([a, b]).monitor.eventos.map((e) => [e.proyecto, e.hace_min]);
  const y = derivar([b, a]).monitor.eventos.map((e) => [e.proyecto, e.hace_min]);
  assert.deepEqual(x, y);
  assert.ok(x.every(esConocido));
});

// ---- el pulso de los eventos que NO son COMMIT (M1 del revisor: el valor por omision de `sinPulso` y la exclusion de [010]); el pulso cubre solo los ultimos 24 min ----
const MIN_ACTIVIDAD = 17;
const MIN_MENSAJE = 23;
const MIN_CIERRE = 3;
const MIN_DESPLIEGUE = 13;
const registroDe = (proyecto, min) => ({ rol: 'desarrollo_cerebro', proyecto, ms: hace(min), etapas: { CONSTRUYE: hace(min) }, ahora: null });
const derivarConSesiones = ({ commits = [], registros = [], mensajes = [], historial = [], despliegues = [] }) => derivarMonitor({
  leidos: congelar({
    bandeja: [], historial, commits: { commits, puntas: { codigo: PUNTA } }, despliegues,
    sesiones: { registros, mensajes, actividad: {} },
  }),
  tablero: [], ahoraMs: AHORA,
}).monitor.pulso;
const sumaPulsos = (a, b) => a.map((n, i) => n + b[i]);

test('#5 pulso: una ACTIVIDAD de [009] suma 1 junto a un commit de dos proyectos que suma 1: el pulso junto es la suma de los dos, cada uno en su intervalo', () => {
  const soloCommit = derivarConSesiones({ commits: [commit(['002', '009'], MIN_PULSO)] });
  const soloActividad = derivarConSesiones({ registros: [registroDe('009', MIN_ACTIVIDAD)] });
  const juntos = derivarConSesiones({ commits: [commit(['002', '009'], MIN_PULSO)], registros: [registroDe('009', MIN_ACTIVIDAD)] });
  assert.equal(suma(soloCommit), 1);
  assert.equal(suma(soloActividad), 1, 'una actividad de 009 cuenta en el pulso');
  assert.equal(suma(juntos), 2);
  assert.deepEqual(juntos, sumaPulsos(soloCommit, soloActividad));
});

test('#5 pulso: cada tipo de evento que no es COMMIT (ACTIVIDAD, SESION_MSG, MENSAJE, CIERRE, DESPLIEGUE) suma 1 por si solo, aunque haya un commit de varios proyectos', () => {
  const casos = [
    ['ACTIVIDAD', { registros: [registroDe('009', MIN_ACTIVIDAD)] }],
    ['SESION_MSG', { mensajes: [{ ms: hace(MIN_MENSAJE), de: 'desarrollo_cerebro', para: 'fabrica_cerebro' }] }],
    ['MENSAJE', { historial: [{ tipo: 'MENSAJE', ms: hace(MIN_MENSAJE), texto: 'revision de 009 lista', de: 'fabrica_cerebro', para: 'desarrollo_cerebro' }] }],
    ['CIERRE', { historial: [{ tipo: 'CIERRE', ms: hace(MIN_CIERRE), texto: 'cierre de 009', de: 'fabrica_cerebro', para: null }] }],
    ['DESPLIEGUE', { despliegues: [{ ms: hace(MIN_DESPLIEGUE), producto: 'cerebro' }] }],
  ];
  for (const [tipo, entrada] of casos) {
    assert.equal(suma(derivarConSesiones(entrada)), 1, `${tipo} solo`);
    const conCommit = derivarConSesiones({ ...entrada, commits: [commit(['002', '009'], MIN_PULSO)] });
    assert.equal(suma(conCommit), 2, `${tipo} con un commit de dos proyectos`);
  }
});

test('#5 pulso: una ACTIVIDAD de [010] suma 0 (como su commit); la de [009] a la misma hora sigue sumando 1', () => {
  const de010 = derivarConSesiones({ registros: [registroDe('010', MIN_ACTIVIDAD)] });
  assert.equal(suma(de010), 0, 'la actividad de 010 no entra al pulso');
  assert.equal(suma(derivarConSesiones({ commits: [commit(['010'], MIN_PULSO)] })), 0, 'su commit tampoco');
  assert.equal(suma(derivarConSesiones({ commits: [commit(['010'], MIN_PULSO)], registros: [registroDe('010', MIN_ACTIVIDAD)] })), 0);
  const mezcla = derivarConSesiones({ registros: [registroDe('010', MIN_ACTIVIDAD), registroDe('009', MIN_ACTIVIDAD)] });
  assert.equal(suma(mezcla), 1, 'solo cuenta la de 009');
  assert.deepEqual(mezcla, derivarConSesiones({ registros: [registroDe('009', MIN_ACTIVIDAD)] }));
});
