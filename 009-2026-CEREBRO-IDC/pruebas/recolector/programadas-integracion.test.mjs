// Programadas del Monitor de punta a punta: opciones de config, lector con cache, compuerta y `recolectar`,
// con fuentes inventadas en carpetas temporales y `execFile` falso (nunca el scheduled-tasks.json ni los LaunchAgents reales).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearLectorProgramadas } from '../../recolector/programadas.mjs';
import { PROGRAMADAS_VACIAS } from '../../recolector/monitor-programadas.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { EXEC_REAL } from '../../recolector/despliegues.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { leerConfig, OPCIONES } from '../../recolector/config.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { LATIDO_FOTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { crearGit } from '../../recolector/git.mjs';

const PLUTIL = '/falso/plutil';
const LAUNCHCTL = '/falso/launchctl';
const AVISO_APP = 'aviso: programadas de la app no disponibles';
const AVISO_LAUNCHD = 'aviso: launchd no disponible';
const AVISO_PLIST = 'aviso: un plist de launchd no se pudo leer';
const FALLA = { ok: false, codigo: 'CONFIG' };

/** Un UUID inventado, armado en tiempo de ejecucion. */
const uuid = (c) => [8, 4, 4, 4, 12].map((n) => c.repeat(n)).join('-');
const diario = (etiqueta, hora = 6) => ({ Label: `com.idc.${etiqueta}`, StartCalendarInterval: { Hour: hora, Minute: 30 } });

/** `launchctl` y `plutil` falsos: cuentan sus llamadas y contestan con lo que el estado diga. */
function crearEjecutor({ launchctl = '', plists = {}, fallaLaunchctl = false } = {}) {
  const e = { launchctl: 0, plutil: [], plists, salidaLaunchctl: launchctl, fallaLaunchctl };
  e.execFile = (cmd, args, opciones, cb) => {
    if (cmd === LAUNCHCTL) {
      e.launchctl += 1;
      if (e.fallaLaunchctl) cb(new Error('x'), '', '');
      else cb(null, e.salidaLaunchctl, '');
    } else if (cmd === PLUTIL) {
      const nombre = path.basename(args[4]);
      e.plutil.push(nombre);
      const valor = e.plists[nombre];
      if (valor === undefined) cb(new Error('x'), '', '');
      else cb(null, JSON.stringify(valor), '');
    } else {
      throw new Error(`proceso inesperado: ${cmd}`);
    }
  };
  return e;
}

/** Una carpeta de agentes inventada con un archivo por nombre. */
function carpetaAgentes(d, nombres) {
  const carpeta = path.join(d, 'agentes');
  fs.mkdirSync(carpeta);
  for (const n of nombres) fs.writeFileSync(path.join(carpeta, n), 'x');
  return carpeta;
}

/** El archivo de tareas de la app, en una carpeta con espacio y con dos ids de cuenta y organizacion inventados. */
function archivoTareas(d, tareas) {
  const carpeta = path.join(d, 'Application Support', 'Claude', uuid('a'), uuid('b'));
  fs.mkdirSync(carpeta, { recursive: true });
  const archivo = path.join(carpeta, 'scheduled-tasks.json');
  fs.writeFileSync(archivo, JSON.stringify({ scheduledTasks: tareas }));
  return archivo;
}

const tarea = (extra = {}) => ({
  id: uuid('c'), displayName: 'Parte inventado', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: '2027-01-15T07:03:00-05:00',
  filePath: `/Users/inventado/${uuid('d')}/SKILL.md`, cwd: `/Users/inventado/${uuid('e')}`, prompt: 'texto privado inventado', lastScheduledFor: '2027-01-15T07:00:00-05:00', ...extra,
});

// ---------------------------------------------------------------- config

const ARGV = (esc, extra = []) => [
  '--odin', esc.odin, '--bandeja', esc.bandeja, '--sesiones-log', esc.sesionesLog, '--proyectos', esc.proyectos, '--vigia', esc.vigia,
  '--repo-codigo', esc.repoCodigo, '--repo-gestion', esc.repoGestion, '--estado', esc.estado, '--entrega', esc.entrega,
  '--ejecutables', esc.ejecutables, '--plist-web', esc.plistWeb, ...extra,
];

test('config: --programadas y --launchd son opcionales y no cambian la lista obligatoria', async () => {
  await conTemporal(async (d) => {
    const { config } = await montarEscenario(d, { ahoraMs: AHORA });
    const sin = leerConfig(ARGV(config));
    assert.equal(sin.ok, true);
    for (const clave of ['programadas', 'launchd', 'tablero']) assert.equal(Object.hasOwn(sin.valor, clave), false, clave);
    for (const o of ['--programadas', '--launchd']) assert.equal(OPCIONES.includes(o), false, o);
    const con = leerConfig(ARGV(config, ['--programadas', '/x/tareas.json', '--launchd', '/x/agentes', '--tablero', '/x/TABLERO.md']));
    assert.equal(con.ok, true);
    assert.deepEqual([con.valor.programadas, con.valor.launchd, con.valor.tablero], ['/x/tareas.json', '/x/agentes', '/x/TABLERO.md']);
    const solo = leerConfig(ARGV(config, ['--launchd', '/x/agentes']));
    assert.deepEqual([solo.ok, Object.hasOwn(solo.valor, 'programadas'), solo.valor.launchd], [true, false, '/x/agentes']);
  });
});

test('config: la ruta con espacio (Application Support) se acepta tal cual', async () => {
  await conTemporal(async (d) => {
    const { config } = await montarEscenario(d, { ahoraMs: AHORA });
    const r = leerConfig(ARGV(config, ['--programadas', '/x/Application Support/Claude/tareas.json']));
    assert.equal(r.valor.programadas, '/x/Application Support/Claude/tareas.json');
  });
});

test('config: relativa, con .., con control, vacia, sin valor o repetida falla CONFIG sin mostrar la ruta', async () => {
  await conTemporal(async (d) => {
    const { config } = await montarEscenario(d, { ahoraMs: AHORA });
    for (const opcion of ['--programadas', '--launchd']) {
      const malos = [[opcion, 'relativa.json'], [opcion, '/x/a/../b'], [opcion, '/x/a\nb'], [opcion, ''], [opcion], [opcion, '/x/uno', opcion, '/x/dos'], [opcion, '--launchd']];
      for (const malo of malos) {
        const r = leerConfig(ARGV(config, malo));
        assert.deepEqual({ ...r }, FALLA, JSON.stringify(malo));
        for (const ruta of malo.slice(1)) assert.equal(JSON.stringify(r).includes(ruta) && ruta.length > 1, false);
      }
    }
    const r = leerConfig(ARGV(config, ['--programadas', '/secreto-777/uno', '--programadas', '/secreto-777/dos']));
    assert.equal(JSON.stringify(r).includes('secreto'), false);
  });
});

// ---------------------------------------------------------------- lector

test('lector: sin --programadas ni --launchd da listas vacias, sin ejecutar nada ni avisar', async () => {
  const e = crearEjecutor();
  const avisos = [];
  const lector = crearLectorProgramadas({ config: {}, registrar: (l) => avisos.push(l), execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
  const r = await lector.leer(AHORA);
  assert.deepEqual([r.app.length, r.launchd.filas.length], [0, 0]);
  assert.deepEqual([e.launchctl, e.plutil.length, avisos.length], [0, 0, 0]);
});

test('lector: lee la app y launchd (codigos de launchctl y filas de los plists) en una sola forma documentada', async () => {
  await conTemporal(async (d) => {
    const e = crearEjecutor({ launchctl: 'PID\tStatus\tLabel\n-\t0\tcom.idc.uno\n-\t1\tcom.idc.dos\n', plists: { 'com.idc.uno.plist': diario('uno'), 'com.idc.dos.plist': diario('dos', 7) } });
    const lector = crearLectorProgramadas({
      config: { programadas: archivoTareas(d, [tarea()]), launchd: carpetaAgentes(d, ['com.idc.uno.plist', 'com.idc.dos.plist']) },
      registrar: () => {}, execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL,
    });
    const r = await lector.leer(AHORA);
    assert.deepEqual(r.app, [{ displayName: 'Parte inventado', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: '2027-01-15T07:03:00-05:00' }]);
    assert.deepEqual(r.launchd.filas.map((f) => f.etiqueta), ['dos', 'uno']);
    assert.deepEqual([...r.launchd.estados], [['uno', 0], ['dos', 1]]);
  });
});

test('lector: la cache de 60 s corre launchctl y plutil una sola vez; a los 60 s vuelve a launchctl pero no a plutil si el plist no cambio', async () => {
  await conTemporal(async (d) => {
    const e = crearEjecutor({ launchctl: '-\t0\tcom.idc.uno\n-\t0\tcom.idc.dos\n', plists: { 'com.idc.uno.plist': diario('uno'), 'com.idc.dos.plist': diario('dos', 7) } });
    const carpeta = carpetaAgentes(d, ['com.idc.uno.plist', 'com.idc.dos.plist']);
    const lector = crearLectorProgramadas({ config: { launchd: carpeta }, registrar: () => {}, execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
    assert.equal(LATIDO_FOTO_MS, 60 * SEGUNDO_MS);
    const primera = await lector.leer(AHORA);
    assert.deepEqual([e.launchctl, e.plutil.length], [1, 2]);
    const segunda = await lector.leer(AHORA + 2 * SEGUNDO_MS);
    await lector.leer(AHORA + 59 * SEGUNDO_MS);
    assert.deepEqual([e.launchctl, e.plutil.length], [1, 2], 'dentro de los 60 s no corre nada');
    assert.equal(segunda, primera, 'el mismo resultado de la cache');
    await lector.leer(AHORA + 60 * SEGUNDO_MS);
    assert.deepEqual([e.launchctl, e.plutil.length], [2, 2], 'a los 60 s launchctl corre otra vez; plutil no, el plist no cambio');
    // un plist cambia (otro tamano): solo ese vuelve a plutil, y su fila nueva se ve
    fs.writeFileSync(path.join(carpeta, 'com.idc.dos.plist'), 'otro contenido mas largo');
    e.plists['com.idc.dos.plist'] = diario('dos', 9);
    const cambiada = await lector.leer(AHORA + 120 * SEGUNDO_MS);
    assert.deepEqual([e.launchctl, e.plutil.length, e.plutil.at(-1)], [3, 3, 'com.idc.dos.plist']);
    assert.equal(cambiada.launchd.filas.find((f) => f.etiqueta === 'dos').calendarios[0].hora, 9);
    assert.equal(cambiada.launchd.filas.find((f) => f.etiqueta === 'uno').calendarios[0].hora, 6);
  });
});

test('lector: un mismo mtime y tamano no repite plutil aunque pase la cache, y un mtime nuevo si', async () => {
  await conTemporal(async (d) => {
    const e = crearEjecutor({ launchctl: '', plists: { 'com.idc.uno.plist': diario('uno') } });
    const carpeta = carpetaAgentes(d, ['com.idc.uno.plist']);
    const lector = crearLectorProgramadas({ config: { launchd: carpeta }, registrar: () => {}, execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
    for (let i = 0; i < 4; i += 1) await lector.leer(AHORA + i * LATIDO_FOTO_MS);
    assert.equal(e.plutil.length, 1);
    assert.equal(e.launchctl, 4);
    const nueva = new Date(Date.now() + 5000);
    fs.utimesSync(path.join(carpeta, 'com.idc.uno.plist'), nueva, nueva);
    await lector.leer(AHORA + 10 * LATIDO_FOTO_MS);
    assert.equal(e.plutil.length, 2);
  });
});

test('lector: en un acierto de cache lo que se vuelve a usar solo trae las claves que la fuente mira (sin ProgramArguments ni EnvironmentVariables)', async () => {
  await conTemporal(async (d) => {
    const secretos = { ProgramArguments: ['/usr/bin/inventado', '--clave', 'argumento-inventado-uno'], EnvironmentVariables: { TOKEN_INVENTADO: 'valor-inventado-dos' } };
    const e = crearEjecutor({ launchctl: '-\t0\tcom.idc.uno\n', plists: { 'com.idc.uno.plist': { ...diario('uno'), ...secretos } } });
    const lector = crearLectorProgramadas({ config: { launchd: carpetaAgentes(d, ['com.idc.uno.plist']) }, registrar: () => {}, execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
    await lector.leer(AHORA);
    assert.equal(e.plutil.length, 1);
    // lo que `leerPlistJson` recibe en el acierto de cache es lo que se guardo: se mira lo que JSON.parse ve en esa lectura
    const vistos = [];
    const parseOriginal = JSON.parse;
    JSON.parse = (texto, ...resto) => {
      if (typeof texto === 'string') vistos.push(texto);
      return parseOriginal(texto, ...resto);
    };
    let r;
    try {
      r = await lector.leer(AHORA + LATIDO_FOTO_MS);
    } finally {
      JSON.parse = parseOriginal;
    }
    assert.equal(e.plutil.length, 1, 'fue un acierto de cache: plutil no corrio otra vez');
    const guardado = vistos.filter((t) => t.includes('StartCalendarInterval'));
    assert.ok(guardado.length > 0, 'el plist reducido si se uso');
    for (const t of vistos) for (const prohibido of ['ProgramArguments', 'EnvironmentVariables', 'inventado', 'TOKEN', 'clave']) assert.equal(t.includes(prohibido), false, prohibido);
    assert.deepEqual(r.launchd.filas.map((f) => f.etiqueta), ['uno']);
    assert.equal(r.launchd.filas[0].calendarios[0].hora, 6);
  });
});

test('lector: lecturas simultaneas comparten una sola ejecucion y un reloj que retrocede no deja la cache pegada', async () => {
  await conTemporal(async (d) => {
    const e = crearEjecutor({ launchctl: '-\t0\tcom.idc.uno\n', plists: { 'com.idc.uno.plist': diario('uno') } });
    const lector = crearLectorProgramadas({ config: { launchd: carpetaAgentes(d, ['com.idc.uno.plist']) }, registrar: () => {}, execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
    await Promise.all([lector.leer(AHORA), lector.leer(AHORA), lector.leer(AHORA + 1)]);
    assert.equal(e.launchctl, 1);
    await lector.leer(AHORA - 5 * LATIDO_FOTO_MS);
    assert.equal(e.launchctl, 2);
  });
});

test('lector: un archivo de la app ilegible deja el aviso fijo y la lista vacia, sin ruta ni valor', async () => {
  await conTemporal(async (d) => {
    const avisos = [];
    const malo = path.join(d, 'secreto-777.json');
    fs.writeFileSync(malo, '{ esto no es json secreto-777');
    for (const archivo of [malo, path.join(d, 'no-esta-secreto-777.json')]) {
      const lector = crearLectorProgramadas({ config: { programadas: archivo }, registrar: (l) => avisos.push(l), execFile: crearEjecutor().execFile });
      const r = await lector.leer(AHORA);
      assert.deepEqual([r.app.length, r.launchd.filas.length], [0, 0]);
    }
    assert.deepEqual(avisos, [AVISO_APP, AVISO_APP]);
  });
});

test('lector: launchd falla (carpeta, launchctl o un plist) con una linea fija cada una y sigue con lo que si leyo', async () => {
  await conTemporal(async (d) => {
    // carpeta inexistente
    const avisos = [];
    const e = crearEjecutor({ launchctl: '-\t0\tcom.idc.uno\n' });
    const sinCarpeta = crearLectorProgramadas({ config: { launchd: path.join(d, 'no-esta') }, registrar: (l) => avisos.push(l), execFile: e.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL });
    assert.deepEqual((await sinCarpeta.leer(AHORA)).launchd.filas, []);
    assert.deepEqual(avisos, [AVISO_LAUNCHD]);
    // launchctl falla: las filas salen, sin estados
    const carpeta = carpetaAgentes(d, ['com.idc.uno.plist']);
    const e2 = crearEjecutor({ plists: { 'com.idc.uno.plist': diario('uno') }, fallaLaunchctl: true });
    const avisos2 = [];
    const r2 = await crearLectorProgramadas({ config: { launchd: carpeta }, registrar: (l) => avisos2.push(l), execFile: e2.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL }).leer(AHORA);
    assert.deepEqual([r2.launchd.filas.length, r2.launchd.estados], [1, null]);
    assert.deepEqual(avisos2, [AVISO_LAUNCHD]);
    // un plist que plutil no lee: el otro sale
    const carpeta3 = path.join(d, 'agentes3');
    fs.mkdirSync(carpeta3);
    for (const n of ['com.idc.bueno.plist', 'com.idc.malo.plist']) fs.writeFileSync(path.join(carpeta3, n), 'x');
    const e3 = crearEjecutor({ launchctl: '', plists: { 'com.idc.bueno.plist': diario('bueno') } });
    const avisos3 = [];
    const r3 = await crearLectorProgramadas({ config: { launchd: carpeta3 }, registrar: (l) => avisos3.push(l), execFile: e3.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL }).leer(AHORA);
    assert.deepEqual(r3.launchd.filas.map((f) => f.etiqueta), ['bueno']);
    assert.deepEqual(avisos3, [AVISO_PLIST]);
  });
});

test('lector: un execFile que lanza no tumba la lectura y las lineas de aviso no traen ruta ni valor', async () => {
  await conTemporal(async (d) => {
    const avisos = [];
    const lector = crearLectorProgramadas({
      config: { launchd: carpetaAgentes(d, ['com.idc.uno.plist']), programadas: path.join(d, 'secreto-888.json') },
      registrar: (l) => avisos.push(l), execFile: () => { throw new Error('secreto-888'); }, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL,
    });
    const r = await lector.leer(AHORA);
    assert.deepEqual([r.app.length, r.launchd.filas.length], [0, 0]);
    assert.ok(avisos.length > 0);
    assert.ok(avisos.every((l) => [AVISO_APP, AVISO_LAUNCHD, AVISO_PLIST].includes(l)), avisos.join('|'));
  });
});

test('lector: sin execFile inyectado, launchd no corre nada y avisa', async () => {
  await conTemporal(async (d) => {
    const avisos = [];
    const lector = crearLectorProgramadas({ config: { launchd: carpetaAgentes(d, ['com.idc.uno.plist']) }, registrar: (l) => avisos.push(l) });
    assert.deepEqual((await lector.leer(AHORA)).launchd.filas, []);
    assert.deepEqual(avisos, [AVISO_LAUNCHD]);
  });
});

// ---------------------------------------------------------------- compuerta

const LEIDOS = { bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } };

test('compuerta: leerProgramadas recibe el instante, y si falla, lanza o devuelve basura, el monitor sale con programadas vacias', async () => {
  const llamadas = [];
  const entregados = [];
  const base = { entregarMonitor: async (bytes) => { entregados.push(bytes); return { ok: true, valor: true }; } };
  const bueno = { app: [{ displayName: 'Parte inventado', cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: null }], launchd: { filas: [], estados: null } };
  const r = await compuertaMonitor({ leidos: LEIDOS, ahoraMs: AHORA, deps: { ...base, leerProgramadas: (ms) => { llamadas.push(ms); return bueno; } } });
  assert.deepEqual([r.ok, llamadas, r.valor.monitor.programadas.map((p) => p.nombre)], [true, [AHORA], ['Parte inventado']]);
  for (const leerProgramadas of [() => { throw new Error('x'); }, async () => { throw new Error('x'); }, () => null, () => 'basura', () => 7, undefined]) {
    const x = await compuertaMonitor({ leidos: LEIDOS, ahoraMs: AHORA, deps: { ...base, leerProgramadas } });
    assert.deepEqual([x.ok, [...x.valor.monitor.programadas]], [true, []], String(leerProgramadas));
  }
  assert.deepEqual([...PROGRAMADAS_VACIAS.app], []);
  assert.equal(entregados.length, 7);
});

// ---------------------------------------------------------------- recolectar de punta a punta

const git = crearGit({ entorno: entorno(AHORA) });
const SIN_DESPLIEGUES = async () => ({ ok: true, valor: [] });

/** Corre `recolectar` con las dependencias reales, un `execFile` falso y las fuentes de programadas que se den. */
async function correr(d, { programadas, launchd, ejecutor = crearEjecutor() } = {}) {
  const esc = await montarEscenario(d, { ahoraMs: AHORA });
  const config = { ...esc.config, ...(programadas === undefined ? {} : { programadas }), ...(launchd === undefined ? {} : { launchd }) };
  const avisos = [];
  const deps = {
    ...dependenciasReales({ config, validarFoto, git, registrar: (l) => avisos.push(l), execFile: ejecutor.execFile, rutaPlutil: PLUTIL, rutaLaunchctl: LAUNCHCTL }),
    leerDespliegues: SIN_DESPLIEGUES,
  };
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  const entrega = esc.rutas.entrega;
  return { r, avisos, esc, ejecutor, monitor: path.join(entrega, 'monitor.json'), foto: path.join(entrega, 'foto.json') };
}

/** Todos los archivos bajo una carpeta, como texto. */
function textoDe(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath ?? e.path, e.name), 'utf8')).join('\n');
}

test('EXEC_REAL es el execFile de despliegues.mjs (el unico modulo del grafo que importa child_process junto a git.mjs)', () => {
  assert.equal(typeof EXEC_REAL, 'function');
});

test('punta a punta: las programadas de la app y de launchd salen en monitor.json y ningun id, ruta ni texto privado sale en ningun lado', async () => {
  await conTemporal(async (d) => {
    const secreto = 'secreto-zzz';
    const plists = {
      'com.idc.ejemplo-diaria.plist': { ...diario('ejemplo-diaria'), ProgramArguments: [`/Users/inventado/${secreto}`], EnvironmentVariables: { LLAVE: secreto } },
      'com.idc.ejemplo-cada-hora.plist': { Label: 'com.idc.ejemplo-cada-hora', StartInterval: 3600, ProgramArguments: [`/Users/inventado/${secreto}`] },
    };
    const ejecutor = crearEjecutor({ launchctl: 'PID\tStatus\tLabel\n-\t0\tcom.idc.ejemplo-diaria\n-\t1\tcom.idc.ejemplo-cada-hora\n', plists });
    const programadas = archivoTareas(d, [tarea(), tarea({ displayName: `Con ${uuid('f')}`, enabled: false, lastRunAt: null })]);
    const launchd = carpetaAgentes(d, Object.keys(plists));
    const x = await correr(d, { programadas, launchd, ejecutor });
    assert.equal(x.r.ok, true);
    assert.deepEqual(x.avisos, []);
    const texto = fs.readFileSync(x.monitor, 'utf8');
    const v = validarMonitor(texto);
    assert.equal(v.ok, true, v.codigo);
    assert.deepEqual(v.monitor.programadas.map((p) => [p.nombre, p.cron, p.activa, p.estado]), [
      ['Con [conector]', '0 7 * * 1-5', false, 'SIN_DATO'],
      ['Parte inventado', '0 7 * * 1-5', true, 'OK'],
      ['ejemplo-cada-hora', 'cada 1 h', true, 'FALLO'],
      ['ejemplo-diaria', '30 6 * * *', true, 'OK'],
    ]);
    assert.equal(v.monitor.programadas[1].proxima, '2027-01-18T07:00-05:00');
    assert.equal(v.monitor.programadas[3].proxima, '2027-01-16T06:30-05:00');
    // los procesos fueron solo los dos falsos
    assert.equal(ejecutor.launchctl, 1);
    assert.deepEqual([...ejecutor.plutil].sort(), Object.keys(plists).sort());
    // nada de lo privado, ni en monitor.json, ni en los avisos, ni en <estado>, ni en la foto
    const privados = [uuid('a'), uuid('b'), uuid('c'), uuid('d'), uuid('e'), uuid('f'), 'SKILL.md', '/Users/inventado', 'texto privado', secreto, 'LLAVE', 'scheduled-tasks', 'Application Support'];
    const mundo = [texto, x.avisos.join('\n'), textoDe(x.esc.rutas.estado), fs.readFileSync(x.foto, 'utf8')].join('\n');
    for (const p of privados) assert.equal(mundo.includes(p), false, p);
  });
});

test('sin --programadas ni --launchd las programadas quedan [] y no hay avisos ni procesos', async () => {
  await conTemporal(async (d) => {
    const ejecutor = crearEjecutor();
    const x = await correr(d, { ejecutor });
    assert.equal(x.r.ok, true);
    assert.deepEqual(x.avisos, []);
    assert.deepEqual([ejecutor.launchctl, ejecutor.plutil.length], [0, 0]);
    assert.deepEqual([...validarMonitor(fs.readFileSync(x.monitor, 'utf8')).monitor.programadas], []);
  });
});

test('un archivo de la app ilegible deja el aviso fijo, monitor.json se entrega y foto.json queda igual', async () => {
  const base = await conTemporal((d) => correr(d).then((x) => ({ foto: fs.readFileSync(x.foto), r: x.r })));
  await conTemporal(async (d) => {
    const malo = path.join(d, 'tareas-rotas.json');
    fs.writeFileSync(malo, '{ no es json');
    const x = await correr(d, { programadas: malo });
    assert.deepEqual({ ...x.r }, { ...base.r });
    assert.deepEqual(x.avisos, [AVISO_APP]);
    assert.ok(fs.readFileSync(x.foto).equals(base.foto), 'misma foto');
    const v = validarMonitor(fs.readFileSync(x.monitor, 'utf8'));
    assert.deepEqual([v.ok, [...v.monitor.programadas]], [true, []]);
    assert.equal(textoDe(x.esc.rutas.estado).includes('tareas-rotas'), false);
  });
});

test('launchd con la carpeta ausente deja su aviso fijo y el monitor se entrega igual', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { launchd: path.join(d, 'no-esta') });
    assert.equal(x.r.ok, true);
    assert.deepEqual(x.avisos, [AVISO_LAUNCHD]);
    assert.equal(validarMonitor(fs.readFileSync(x.monitor, 'utf8')).ok, true);
  });
});
