// Monitor de trabajo: derivar `programadas` (app + launchd) de lo ya leido. Todo en memoria, datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarProgramadas, PROGRAMADAS_SIN_DATO } from '../../recolector/monitor-programadas.mjs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { validarMonitor, validarProgramada } from '../../sitio/esquema/validar-monitor.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { MONITOR_PROGRAMADAS_MAX, MONITOR_TOPE_HERRAMIENTA } from '../../sitio/esquema/monitor-esquema.mjs';

/** 2027-01-15 10:00 en Bogota (viernes). */
const AHORA = Date.parse('2027-01-15T15:00:00Z');
const CLAVES = ['activa', 'cron', 'estado', 'nombre', 'proxima', 'ultima'];

const app = (extra = {}) => ({ displayName: 'Tarea inventada', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: '2027-01-15T07:03:00-05:00', ...extra });
const fila = (extra = {}) => ({
  etiqueta: 'ejemplo-diaria', intervaloS: null, calendarios: [{ minuto: 30, hora: 6, dia: null, mes: null, semana: null }], deshabilitado: false, mtimeMs: 1, tamano: 1, ...extra,
});
const entrada = (extra = {}) => ({ minuto: null, hora: null, dia: null, mes: null, semana: null, ...extra });
const deApp = (...tareas) => derivarProgramadas({ app: tareas, launchd: { filas: [], estados: null } }, AHORA);
const deLaunchd = (filas, estados = null) => derivarProgramadas({ app: [], launchd: { filas, estados } }, AHORA);
/** Un UUID inventado, armado en tiempo de ejecucion. */
const uuid = (c) => [8, 4, 4, 4, 12].map((n) => c.repeat(n)).join('-');

test('app: una tarea con ultima corrida sale OK, con su proxima en hora de Bogota y solo las seis claves del contrato', () => {
  const [p, ...resto] = deApp(app());
  assert.equal(resto.length, 0);
  assert.deepEqual(Object.keys(p).sort(), CLAVES);
  assert.deepEqual({ ...p }, {
    nombre: 'Tarea inventada', cron: '0 7 * * 1-5', activa: true, ultima: '2027-01-15T07:03-05:00', proxima: '2027-01-18T07:00-05:00', estado: 'OK',
  });
});

test('app: sin ultima corrida el estado es SIN_DATO y la ultima es null (no hay fuente de FALLO)', () => {
  const [p] = deApp(app({ lastRunAt: null }));
  assert.deepEqual([p.estado, p.ultima, p.activa], ['SIN_DATO', null, true]);
});

test('app: una tarea inactiva no tiene proxima y su ultima corrida se conserva', () => {
  const [p] = deApp(app({ enabled: false }));
  assert.deepEqual([p.activa, p.proxima, p.estado, p.ultima], [false, null, 'OK', '2027-01-15T07:03-05:00']);
});

test('app: una expresion invalida deja la fila con la expresion tal cual y proxima null', () => {
  for (const malo of ['cada rato', '61 * * * *', '* * * *', '@daily', '']) {
    const r = deApp(app({ cronExpression: malo }));
    assert.equal(r.length, 1, malo);
    assert.deepEqual([r[0].cron, r[0].proxima, r[0].activa], [malo, null, true], malo);
  }
});

test('app: el nombre pasa por las mascaras (un UUID sale «[conector]») y por el tope de 80', () => {
  const [p] = deApp(app({ displayName: `Tarea ${uuid('a')} y ${uuid('b')}` }));
  assert.equal(p.nombre, 'Tarea [conector] y [conector]');
  const [largo] = deApp(app({ displayName: 'x'.repeat(200) }));
  assert.equal(largo.nombre.length, MONITOR_TOPE_HERRAMIENTA);
  assert.ok(largo.nombre.endsWith('…'));
  const [ruta] = deApp(app({ displayName: 'Respaldo de /Users/inventado/datos' }));
  assert.equal(ruta.nombre, 'Respaldo de [ruta]');
});

test('app: una expresion de mas de 80 caracteres se corta a 80 y no tiene proxima', () => {
  const [p] = deApp(app({ cronExpression: `${Array.from({ length: 70 }, (_, i) => i % 60).join(',')} * * * *` }));
  assert.equal(p.cron.length, 80);
  assert.equal(p.proxima, null);
});

test('app: las filas que nombran a Inversiones (008, Inv, Inversiones) no salen, y las demas si', () => {
  const nombres = ['Revision 008 diaria', 'Cierre inv semanal', 'Reporte de Inversiones', 'inversion nocturna', 'Respaldo investigacion'];
  const r = deApp(...nombres.map((displayName) => app({ displayName })));
  assert.deepEqual(r.map((p) => p.nombre), ['Respaldo investigacion']);
});

test('app: una tarea con datos que no son de la forma no tumba a las demas', () => {
  const r = deApp(app({ displayName: 'Buena A' }), null, 5, app({ displayName: 123 }), app({ displayName: '\u200b' }), app({ displayName: 'Buena B' }));
  assert.deepEqual(r.map((p) => p.nombre), ['Buena A', 'Buena B']);
});

test('orden y tope: primero las de la app, luego las de launchd, cada grupo por nombre, y a lo sumo 100', () => {
  const r = derivarProgramadas({
    app: [app({ displayName: 'Zeta' }), app({ displayName: 'Alfa' })],
    launchd: { filas: [fila({ etiqueta: 'omega' }), fila({ etiqueta: 'beta' })], estados: null },
  }, AHORA);
  assert.deepEqual(r.map((p) => p.nombre), ['Alfa', 'Zeta', 'beta', 'omega']);
  const sufijo = (i) => `${String.fromCharCode(97 + Math.floor(i / 10))}${i % 10}`; // a0..h9, sin «008»
  const muchas = derivarProgramadas({
    app: Array.from({ length: 80 }, (_, i) => app({ displayName: `App ${sufijo(i)}` })),
    launchd: { filas: Array.from({ length: 80 }, (_, i) => fila({ etiqueta: `l-${sufijo(i)}` })), estados: null },
  }, AHORA);
  assert.equal(muchas.length, MONITOR_PROGRAMADAS_MAX);
  assert.equal(muchas[0].nombre, 'App a0');
  assert.equal(muchas[79].nombre, 'App h9');
  assert.equal(muchas[80].nombre, 'l-a0');
  assert.equal(muchas[99].nombre, 'l-b9');
});

test('la salida va congelada, no cambia la entrada y es determinista', () => {
  const entradaCongelada = congelar({ app: [app()], launchd: { filas: [fila()], estados: new Map([['ejemplo-diaria', 0]]) } });
  const a = derivarProgramadas(entradaCongelada, AHORA);
  assert.ok(Object.isFrozen(a));
  assert.ok(a.every((p) => Object.isFrozen(p)));
  assert.deepEqual(derivarProgramadas(entradaCongelada, AHORA), a);
});

test('SIN DATO: PROGRAMADAS_SIN_DATO es exactamente {sinDato: true}, congelado, y deriva null (no una lista vacia)', () => {
  assert.deepEqual({ ...PROGRAMADAS_SIN_DATO }, { sinDato: true });
  assert.ok(Object.isFrozen(PROGRAMADAS_SIN_DATO));
  assert.equal(derivarProgramadas(PROGRAMADAS_SIN_DATO, AHORA), null);
  assert.equal(derivarProgramadas({ sinDato: true, app: [app()], launchd: { filas: [fila()], estados: null } }, AHORA), null, 'sinDato manda sobre lo demas');
});

test('una entrada que no es un objeto (o un arreglo) es sin dato: null; un objeto de otra forma o sin tareas es una lista vacia', () => {
  for (const raro of [undefined, null, 5, 'x', true, [], [app()]]) {
    assert.equal(derivarProgramadas(raro, AHORA), null, JSON.stringify(raro));
  }
  for (const vacio of [{}, { app: [], launchd: { filas: [], estados: null } }, { app: 'x', launchd: 3 }, { app: null, launchd: { filas: 'x', estados: 'y' } }, { sinDato: false }]) {
    const r = derivarProgramadas(vacio, AHORA);
    assert.deepEqual([Array.isArray(r), r?.length], [true, 0], JSON.stringify(vacio));
    assert.ok(Object.isFrozen(r));
  }
});

test('launchd: un calendario de las 06:30 sale «30 6 * * *» y su proxima es la de manana a esa hora', () => {
  const [p] = deLaunchd([fila()], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual(Object.keys(p).sort(), CLAVES);
  assert.deepEqual({ ...p }, {
    nombre: 'ejemplo-diaria', cron: '30 6 * * *', activa: true, ultima: null, proxima: '2027-01-16T06:30-05:00', estado: 'OK',
  });
});

test('launchd: un intervalo sale legible (h, min o s) y no tiene proxima', () => {
  const casos = [[10800, 'cada 3 h'], [14400, 'cada 4 h'], [900, 'cada 15 min'], [60, 'cada 1 min'], [90, 'cada 90 s'], [4260, 'cada 71 min']];
  for (const [intervaloS, esperado] of casos) {
    const [p] = deLaunchd([fila({ intervaloS, calendarios: [] })], new Map([['ejemplo-diaria', 0]]));
    assert.deepEqual([p.cron, p.proxima, p.ultima], [esperado, null, null], esperado);
  }
});

test('launchd: el estado sale del codigo de launchctl (0 OK; otro, incluido negativo, FALLO; ausente o sin mapa, SIN_DATO)', () => {
  const estados = new Map([['a-cero', 0], ['b-uno', 1], ['c-senal', -9], ['d-grande', 78]]);
  const filas = ['a-cero', 'b-uno', 'c-senal', 'd-grande', 'e-ausente'].map((etiqueta) => fila({ etiqueta }));
  assert.deepEqual(deLaunchd(filas, estados).map((p) => [p.nombre, p.estado, p.activa]), [
    ['a-cero', 'OK', true], ['b-uno', 'FALLO', true], ['c-senal', 'FALLO', true], ['d-grande', 'FALLO', true], ['e-ausente', 'SIN_DATO', false],
  ]);
  assert.deepEqual(deLaunchd(filas.slice(0, 2), null).map((p) => [p.estado, p.activa]), [['SIN_DATO', true], ['SIN_DATO', true]]);
});

test('launchd: una tarea deshabilitada, o que launchctl no tiene cargada, esta inactiva y no tiene proxima', () => {
  const [d] = deLaunchd([fila({ deshabilitado: true })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([d.activa, d.proxima], [false, null]);
  const [d2] = deLaunchd([fila({ deshabilitado: true })], null);
  assert.deepEqual([d2.activa, d2.proxima], [false, null]);
  const [a] = deLaunchd([fila()], new Map());
  assert.deepEqual([a.activa, a.proxima, a.estado], [false, null, 'SIN_DATO']);
});

test('launchd: varias entradas se unen con « · », la proxima es la menor y lo que no cabe en 80 se corta', () => {
  const dos = [entrada({ minuto: 0, hora: 6 }), entrada({ minuto: 0, hora: 18 })];
  const [p] = deLaunchd([fila({ calendarios: dos })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([p.cron, p.proxima], ['0 6 * * * · 0 18 * * *', '2027-01-15T18:00-05:00']);
  const veinte = Array.from({ length: 20 }, (_, i) => entrada({ minuto: i, hora: 23, dia: 15, mes: 12 }));
  const [largo] = deLaunchd([fila({ calendarios: veinte })], new Map([['ejemplo-diaria', 0]]));
  assert.ok(largo.cron.length <= 80, String(largo.cron.length));
  assert.ok(largo.cron.startsWith('0 23 15 12 * · 1 23 15 12 *'));
  assert.ok(!largo.cron.endsWith(' · ') && !largo.cron.endsWith('…'));
  assert.equal(largo.proxima, '2027-12-15T23:00-05:00');
});

test('launchd: dia y semana a la vez (launchd las exige juntas, cron las toma como O) no calculan proxima', () => {
  const [p] = deLaunchd([fila({ calendarios: [entrada({ minuto: 0, hora: 6, dia: 15, semana: 1 })] })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([p.cron, p.proxima], ['0 6 15 * 1', null]);
  const [mixta] = deLaunchd([fila({ calendarios: [entrada({ minuto: 0, hora: 6 }), entrada({ minuto: 0, hora: 7, dia: 15, semana: 1 })] })], new Map([['ejemplo-diaria', 0]]));
  assert.equal(mixta.proxima, null, 'con una entrada incalculable, la menor de las demas seria engañosa');
});

test('launchd: dia de la semana, mes y domingo como 7 salen como cron y calculan', () => {
  const [lunes] = deLaunchd([fila({ calendarios: [entrada({ minuto: 0, hora: 9, semana: 1 })] })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([lunes.cron, lunes.proxima], ['0 9 * * 1', '2027-01-18T09:00-05:00']);
  const [domingo] = deLaunchd([fila({ calendarios: [entrada({ minuto: 0, hora: 9, semana: 7 })] })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([domingo.cron, domingo.proxima], ['0 9 * * 7', '2027-01-17T09:00-05:00']);
  const [mes] = deLaunchd([fila({ calendarios: [entrada({ minuto: 0, hora: 0, dia: 1, mes: 2 })] })], new Map([['ejemplo-diaria', 0]]));
  assert.deepEqual([mes.cron, mes.proxima], ['0 0 1 2 *', '2027-02-01T00:00-05:00']);
});

test('launchd: una etiqueta que nombra a Inversiones no sale', () => {
  const filas = ['inv-reporte', 'cierre-008', 'ejemplo-diaria'].map((etiqueta) => fila({ etiqueta }));
  assert.deepEqual(deLaunchd(filas).map((p) => p.nombre), ['ejemplo-diaria']);
});

test('la salida completa dentro de monitor.json pasa validarMonitor y ninguna fila trae id', () => {
  const programadas = {
    app: [app(), app({ displayName: `Con ${uuid('c')}`, enabled: false, lastRunAt: null }), app({ displayName: 'Rara', cronExpression: 'cada rato' })],
    launchd: { filas: [fila(), fila({ etiqueta: 'ejemplo-cada-hora', intervaloS: 3600, calendarios: [] }), fila({ etiqueta: 'falla' })], estados: new Map([['ejemplo-diaria', 0], ['falla', 1]]) },
  };
  const leidos = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };
  const { monitor } = derivarMonitor({ leidos: congelar(leidos), programadas, ahoraMs: AHORA });
  assert.equal(monitor.programadas.length, 6);
  for (const p of monitor.programadas) assert.deepEqual(Object.keys(p).sort(), CLAVES);
  const v = validarMonitor(JSON.stringify(monitor));
  assert.equal(v.ok, true, v.codigo);
  assert.equal(JSON.stringify(monitor.programadas).includes('"id"'), false);
});

test('derivarMonitor sin programadas las deja sin dato (null) y con fuentes leidas sin tareas las deja en []', () => {
  const leidos = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };
  const sin = derivarMonitor({ leidos: congelar(leidos), ahoraMs: AHORA }).monitor;
  assert.equal(sin.programadas, null);
  assert.equal(validarMonitor(JSON.stringify(sin)).monitor.programadas, null);
  const explicito = derivarMonitor({ leidos: congelar(leidos), programadas: PROGRAMADAS_SIN_DATO, ahoraMs: AHORA }).monitor;
  assert.equal(explicito.programadas, null);
  const leidas = derivarMonitor({ leidos: congelar(leidos), programadas: { app: [], launchd: { filas: [], estados: null } }, ahoraMs: AHORA }).monitor;
  assert.deepEqual([...leidas.programadas], []);
  assert.equal(validarMonitor(JSON.stringify(leidas)).ok, true);
});

test('el validador es la ultima guarda: una fila que el filtro del nombre deja pasar pero el validador rechaza (008 pegado a una letra) no sale, y la buena si', () => {
  const r = derivarProgramadas({
    app: [app({ displayName: 'Tarea a008' }), app({ displayName: 'Tarea buena' })],
    launchd: { filas: [fila({ etiqueta: 'job008' }), fila({ etiqueta: 'ejemplo-buena' })], estados: null },
  }, AHORA);
  assert.deepEqual(r.map((p) => p.nombre), ['Tarea buena', 'ejemplo-buena']);
  for (const p of r) assert.equal(validarProgramada(p).ok, true, p.nombre);
  const leidos = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };
  const { monitor } = derivarMonitor({ leidos: congelar(leidos), programadas: { app: [app({ displayName: 'Tarea a008' }), app({ displayName: 'Tarea buena' })], launchd: { filas: [], estados: null } }, ahoraMs: AHORA });
  assert.deepEqual(monitor.programadas.map((p) => p.nombre), ['Tarea buena']);
  assert.equal(validarMonitor(JSON.stringify(monitor)).ok, true);
});

test('nombraReservado mira el nombre ORIGINAL: un «inv» o «Inversiones» que el tope de 80 cortaria no deja salir la fila (app y launchd)', () => {
  // El validador solo ve el nombre ya cortado: sin nombraReservado la fila saldria. Es defensa doble documentada, no redundante.
  const cola = (palabra) => `${'x'.repeat(100)} ${palabra}`;
  const r = derivarProgramadas({
    app: [app({ displayName: cola('inv') }), app({ displayName: cola('Inversiones') }), app({ displayName: cola('008') }), app({ displayName: 'Tarea buena' })],
    launchd: { filas: [fila({ etiqueta: cola('inv') }), fila({ etiqueta: cola('008') }), fila({ etiqueta: 'ejemplo-buena' })], estados: null },
  }, AHORA);
  assert.deepEqual(r.map((p) => p.nombre), ['Tarea buena', 'ejemplo-buena']);
  // el validador por si solo NO las rechaza una vez cortadas: por eso nombraReservado hace falta
  const cortado = `${'x'.repeat(79)}…`;
  assert.equal(validarProgramada({ nombre: cortado, cron: '0 7 * * *', activa: true, ultima: null, proxima: null, estado: 'SIN_DATO' }).ok, true);
});

test('launchd: una fila truncada (el plist traia mas de 20 entradas) no calcula proxima, pero conserva el resto', () => {
  const veinte = Array.from({ length: 20 }, (_, i) => entrada({ minuto: i, hora: 23 }));
  const estados = new Map([['ejemplo-diaria', 0]]);
  const [completa] = deLaunchd([fila({ calendarios: veinte, truncado: false })], estados);
  assert.equal(completa.proxima, '2027-01-15T23:00-05:00');
  const [truncada] = deLaunchd([fila({ calendarios: veinte, truncado: true })], estados);
  assert.deepEqual(Object.keys(truncada).sort(), CLAVES);
  assert.deepEqual([truncada.proxima, truncada.activa, truncada.estado, truncada.cron], [null, true, 'OK', completa.cron]);
  const [sinMarca] = deLaunchd([fila({ calendarios: veinte })], estados);
  assert.equal(sinMarca.proxima, '2027-01-15T23:00-05:00', 'sin la marca se calcula como siempre');
});
