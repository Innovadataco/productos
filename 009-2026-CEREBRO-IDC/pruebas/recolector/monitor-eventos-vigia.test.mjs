// [010] Vigia Social en la tira de eventos de `monitor.json`: un commit de la carpeta `010-2026-VIGIA-SOCIAL` sale como evento COMMIT con proyecto «010»,
// con la forma de siempre (sin titulo, sin `de` ni `para`), tambien en el historial (sin titulo: el asunto del commit no sale). NO cambia nada mas: ni el pulso, ni los
// despliegues, ni `contadores.en_revision`, ni la etapa o el estado de cada proyecto, ni la foto `cerebro-2` (un commit suyo sigue sin producto). Todo en memoria y con datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { eventosCommit } from '../../recolector/derivar.mjs';
import { PROYECTO_DE_PRODUCTO, proyectoDeDespliegue } from '../../recolector/monitor-etapas.mjs';
import { CARPETA_PRODUCTO, PRODUCTOS, DIA_MS, MINUTO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor, validarEventoHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { MONITOR_EVENTOS_MAX } from '../../sitio/esquema/monitor-esquema.mjs';

const AHORA = Date.parse('2027-04-09T17:00:00Z');
const PUNTA = '9c2e4a6b8d0f1357a9c2e4a6b8d0f1357a9c2e4a';
const C002 = '002-2026-PROTECCION-INFANTIL';
const C009 = '009-2026-CEREBRO-IDC';
const C010 = '010-2026-VIGIA-SOCIAL';
const HACE_010 = 17;
const HACE_009 = 41;
const HACE_002 = 83;
const ASUNTO_HOSTIL = 'Pendiente de 008 en /Users/inventado/ruta con 7f3a9c1d52be y token';
const COMMITS_DE_MAS = 413;
const MIN_PULSO_009 = 7;
const MIN_PULSO_002 = 13;
const MIN_PULSO_010 = 5;
const hace = (min) => AHORA - min * MINUTO_MS;
const commit = (carpeta, min, extra = {}) => ({ repo: 'codigo', carpeta, ms: hace(min), autoSync: false, asunto: 'cambio inventado', ...extra });
const leidos = (commits, despliegues = []) => congelar({
  bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues,
  sesiones: { registros: [], mensajes: [], actividad: {} },
});
const derivar = (commits, despliegues) => derivarMonitor({ leidos: leidos(commits, despliegues), tablero: [], ahoraMs: AHORA });
const deCommit = (m) => m.eventos.filter((e) => e.tipo === 'COMMIT');
const fila = (m, id) => m.proyectos.find((p) => p.id === id);

test('un commit de [010] sale como evento COMMIT con proyecto «010», sin titulo, sin de ni para, origen dato y pasa el validador real', () => {
  const { monitor } = derivar([commit(C010, HACE_010)]);
  assert.deepEqual(monitor.eventos.map((e) => ({ ...e, id: undefined })), [
    { id: undefined, hace_min: HACE_010, proyecto: '010', tipo: 'COMMIT', titulo: null, de: null, para: null, origen: 'dato' },
  ]);
  const r = validarMonitor(JSON.stringify(monitor));
  assert.equal(r.ok, true, r.codigo);
});

test('mezclado con commits de 002 y 009: cada uno con su proyecto, del mas nuevo al mas viejo, y el de 010 con la misma forma que el de 009', () => {
  const { monitor } = derivar([commit(C002, HACE_002), commit(C010, HACE_010), commit(C009, HACE_009)]);
  assert.deepEqual(deCommit(monitor).map((e) => [e.proyecto, e.hace_min]), [['010', HACE_010], ['009', HACE_009], ['002', HACE_002]]);
  const forma = (e) => Object.keys(e).sort().join();
  assert.equal(forma(deCommit(monitor)[0]), forma(deCommit(monitor)[1]));
  const [e010, e009] = deCommit(monitor);
  assert.deepEqual([e010.titulo, e010.de, e010.para, e010.origen], [e009.titulo, e009.de, e009.para, e009.origen]);
});

test('en el historial sale con proyecto «010», tipo COMMIT, etapa INTEGRA, sin rol ni titulo, y valida como evento del historial', () => {
  const { historial } = derivar([commit(C010, HACE_010)]);
  assert.deepEqual(historial, [{ ms: hace(HACE_010), proyecto: '010', tipo: 'COMMIT', etapa: 'INTEGRA', rol: null, titulo: null }]);
  const r = validarEventoHistorial(historial[0]);
  assert.equal(r.ok, true, r.codigo);
});

test('el asunto de un commit de [010] NO sale: ni en la tira de monitor.json ni en el historial (aunque nombre 008, una ruta o un commit)', () => {
  const { monitor, historial } = derivar([commit(C010, HACE_010, { asunto: ASUNTO_HOSTIL })]);
  assert.equal(deCommit(monitor).length, 1, 'el evento sale igual: lo oculto no es el evento sino el texto');
  for (const salida of [JSON.stringify(monitor.eventos), JSON.stringify(historial)]) {
    for (const trozo of ['008', 'Users', 'inventado', '7f3a9c1d52be', 'token', 'Pendiente']) assert.equal(salida.includes(trozo), false, trozo);
  }
  assert.deepEqual(historial.map((e) => e.titulo), [null]);
});

test('el pulso NO cambia: un commit de [010] no suma a ningun intervalo (el de 009 y el de 002 siguen contando)', () => {
  // el pulso mira solo los ultimos 24 min (48 intervalos de 30 s): los commits de control van dentro de ese rango
  const sin = derivar([commit(C009, MIN_PULSO_009), commit(C002, MIN_PULSO_002)]).monitor.pulso;
  const con = derivar([commit(C009, MIN_PULSO_009), commit(C002, MIN_PULSO_002), commit(C010, MIN_PULSO_010), commit(C010, 0)]).monitor.pulso;
  assert.deepEqual(con, sin);
  assert.equal(sin.reduce((a, n) => a + n, 0), 2, 'el pulso de control cuenta los dos commits de 009 y 002');
});

test('no hay evento de [010] para auto-sync, repo distinto de codigo, hora futura ni mas de 24 h', () => {
  const casos = [
    commit(C010, HACE_010, { autoSync: true }), commit(C010, HACE_010, { repo: 'gestion' }), commit(C010, HACE_010, { repo: 'odin' }),
    { ...commit(C010, 0), ms: AHORA + MINUTO_MS }, { ...commit(C010, 0), ms: AHORA - DIA_MS - MINUTO_MS },
  ];
  for (const c of casos) {
    const { monitor, historial } = derivar([c]);
    assert.deepEqual(monitor.eventos, [], JSON.stringify(c));
    assert.deepEqual(historial, [], JSON.stringify(c));
  }
});

test('una carpeta casi igual a la de [010] (otro anio, otro nombre, mayusculas, prefijo) no es de [010] ni de nadie: no sale ningun evento', () => {
  for (const carpeta of ['010-2025-VIGIA-SOCIAL', '010-2026-VIGIA', '010-2026-vigia-social', `x${C010}`, `${C010}/sub`, '011-2026-OTRO', null, '']) {
    const { monitor } = derivar([commit(carpeta, HACE_010)]);
    assert.deepEqual(monitor.eventos, [], String(carpeta));
  }
});

test('la etapa y el estado de cada proyecto NO cambian por el evento: [010] sigue INTEGRA con su commit y SIN_DATO sin el; contadores.en_revision igual', () => {
  const sin = derivar([commit(C009, HACE_009)]).monitor;
  const con = derivar([commit(C009, HACE_009), commit(C010, HACE_010)]).monitor;
  assert.deepEqual(fila(sin, '010').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.deepEqual(fila(con, '010').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_010 });
  for (const id of ['002', '006', '007', '008', '009']) assert.deepEqual(fila(con, id), fila(sin, id), id);
  assert.deepEqual({ ...fila(con, '010'), etapa: null, estado: null }, { ...fila(sin, '010'), etapa: null, estado: null }, 'de la fila de [010] solo cambia lo que ya cambiaba: la etapa y el estado de respaldo');
  assert.deepEqual(con.contadores, sin.contadores);
  assert.deepEqual(con.programadas, sin.programadas);
  assert.deepEqual(con.ceo_idc, sin.ceo_idc);
});

test('los despliegues NO se atribuyen a [010]: ni un despliegue con producto «vigia» o «010» ni PROYECTO_DE_PRODUCTO lo traen', () => {
  assert.equal(Object.values(PROYECTO_DE_PRODUCTO).includes('010'), false);
  for (const producto of ['vigia', 'vigia-social', '010', 'social']) assert.equal(proyectoDeDespliegue({ ms: hace(HACE_010), producto }), null, producto);
  const { monitor } = derivar([], [{ ms: hace(HACE_010), texto: 'abc123abc123 · EN PRODUCCIÓN', producto: 'vigia' }]);
  assert.deepEqual(monitor.eventos.map((e) => [e.tipo, e.proyecto]), [['DESPLIEGUE', null]]);
});

test('la foto no cambia: la lista de la foto no trae 010 y un commit suyo sigue entrando a la foto como COMMIT sin producto', () => {
  assert.equal(PRODUCTOS.length, 5);
  assert.equal(Object.keys(CARPETA_PRODUCTO).some((c) => c.startsWith('010')), false);
  const eventos = eventosCommit({ commits: [commit(C010, HACE_010)], corteMs: null, ahoraMs: AHORA });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.repo, e.producto, e.de, e.cantidad]), [['COMMIT', 'codigo', null, null, 1]]);
});

test('el tope de 300 eventos sigue: con 413 commits de [010] la tira trae 300, validos, y no desplaza al de 009 mas nuevo', () => {
  const muchos = Array.from({ length: COMMITS_DE_MAS }, (_, i) => commit(C010, HACE_010 + 1, { ms: hace(HACE_010 + 1) - i * 997 }));
  const { monitor } = derivar([commit(C009, 1), ...muchos]);
  assert.equal(monitor.eventos.length, MONITOR_EVENTOS_MAX);
  assert.deepEqual([monitor.eventos[0].proyecto, monitor.eventos[0].hace_min], ['009', 1]);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

test('los ids de los eventos siguen siendo e001, e002... sin huecos ni repetidos con el de [010] en la lista', () => {
  const { monitor } = derivar([commit(C002, HACE_002), commit(C010, HACE_010), commit(C009, HACE_009)]);
  assert.deepEqual(monitor.eventos.map((e) => e.id), ['e001', 'e002', 'e003']);
});
