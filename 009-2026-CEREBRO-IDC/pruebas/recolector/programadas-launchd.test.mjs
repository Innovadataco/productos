import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerLaunchctl, leerPlistsIdc } from '../../recolector/fuente-launchd.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

/** `launchctl` falso: devuelve `salida` o falla, y anota como se llamo. */
function launchctlFalso({ salida = '', error = null } = {}) {
  const llamadas = [];
  const execFile = (cmd, args, opciones, cb) => {
    llamadas.push({ cmd, args, opciones });
    if (error) cb(error, '', '');
    else cb(null, salida, '');
  };
  return { execFile, llamadas };
}

/** `plutil` falso: por nombre de archivo devuelve el objeto dado; si no hay, falla. */
function plutilFalso(porNombre) {
  const llamadas = [];
  const execFile = (cmd, args, opciones, cb) => {
    llamadas.push({ cmd, args, opciones });
    const valor = porNombre[path.basename(args[4])];
    if (valor === undefined) cb(new Error('x'), '', '');
    else cb(null, typeof valor === 'string' ? valor : JSON.stringify(valor), '');
  };
  return { execFile, llamadas };
}

const nombre = (etiqueta) => `com.idc.${etiqueta}.plist`;
const diario = (etiqueta, extra = {}) => ({ Label: `com.idc.${etiqueta}`, StartCalendarInterval: { Hour: 6, Minute: 30 }, ...extra });
/** Carpeta con los plists dados (contenido ficticio: lo que importa lo devuelve el plutil falso). */
function montar(d, nombres) {
  const carpeta = path.join(d, 'agentes');
  fs.mkdirSync(carpeta);
  for (const n of nombres) fs.writeFileSync(path.join(carpeta, n), 'x');
  return carpeta;
}
const leer = (carpeta, porNombre) => {
  const f = plutilFalso(porNombre);
  return leerPlistsIdc({ carpeta, execFile: f.execFile, rutaPlutil: '/falso/plutil' }).then((r) => ({ r, f }));
};

test('launchctl: argumentos exactos y mapa etiqueta -> codigo, sin el pid y con lineas ajenas ignoradas', async () => {
  const salida = [
    'PID\tStatus\tLabel',
    '123\t0\tcom.idc.ejemplo-cada-hora',
    '-\t1\tcom.idc.ejemplo-diaria',
    '-\t-9\tcom.idc.ejemplo-senal',
    '-\t0\tcom.idc.ejemplo-sin-pid',
    '77\t0\tcom.apple.ajeno',
    '-\t0\tcom.idc.',
    '-\t0\tcom.idc.con espacio',
    '-\tx\tcom.idc.codigo-malo',
    'x\t0\tcom.idc.pid-malo',
    '-\t0\tcom.idc.ejemplo\textra',
    '-  0  com.idc.sin-tabs',
    `-\t0\tcom.idc.${'a'.repeat(65)}`,
    '',
  ].join('\n');
  const f = launchctlFalso({ salida });
  const r = await leerLaunchctl({ execFile: f.execFile });
  assert.equal(r.ok, true);
  assert.deepEqual([...r.valor], [['ejemplo-cada-hora', 0], ['ejemplo-diaria', 1], ['ejemplo-senal', -9], ['ejemplo-sin-pid', 0]]);
  assert.doesNotMatch(JSON.stringify([...r.valor]), /123/);
  assert.equal(f.llamadas.length, 1);
  const { cmd, args, opciones } = f.llamadas[0];
  assert.equal(cmd, '/bin/launchctl');
  assert.deepEqual(args, ['list']);
  assert.deepEqual(opciones, { shell: false, timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true });
});

test('launchctl: rutaLaunchctl inyectada se usa; el error del proceso da falla FUENTE sin texto', async () => {
  const f = launchctlFalso();
  await leerLaunchctl({ execFile: f.execFile, rutaLaunchctl: '/falso/launchctl' });
  assert.equal(f.llamadas[0].cmd, '/falso/launchctl');
  const r = await leerLaunchctl({ execFile: launchctlFalso({ error: new Error('detalle secreto') }).execFile });
  assert.deepEqual(r, { ok: false, codigo: 'FUENTE' });
  assert.doesNotMatch(JSON.stringify(r), /secreto/);
});

test('sin execFile inyectado ni launchctl ni plists ejecutan nada', async () => {
  assert.deepEqual(await leerLaunchctl({}), { ok: false, codigo: 'FUENTE' });
  await conTemporal(async (d) => {
    assert.deepEqual(await leerPlistsIdc({ carpeta: montar(d, [nombre('uno')]) }), { ok: false, codigo: 'FUENTE' });
  });
});

test('plists: StartCalendarInterval {Hour, Minute} da una fila con la forma exacta', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('ejemplo-diaria')]);
    const { r } = await leer(carpeta, { [nombre('ejemplo-diaria')]: diario('ejemplo-diaria') });
    assert.equal(r.ok, true);
    assert.equal(r.valor.omitidos, 0);
    assert.equal(r.valor.filas.length, 1);
    const fila = r.valor.filas[0];
    const st = fs.lstatSync(path.join(carpeta, nombre('ejemplo-diaria')));
    assert.deepEqual(fila, {
      etiqueta: 'ejemplo-diaria', intervaloS: null, calendarios: [{ minuto: 30, hora: 6, dia: null, mes: null, semana: null }],
      deshabilitado: false, truncado: false, mtimeMs: Math.floor(st.mtimeMs), tamano: st.size,
    });
    assert.ok(Object.isFrozen(r.valor.filas[0]));
  });
});

test('plists: StartInterval 3600, calendario como arreglo, Weekday y Disabled', async () => {
  await conTemporal(async (d) => {
    const nombres = [nombre('ejemplo-cada-hora'), nombre('ejemplo-semanal'), nombre('ejemplo-apagada')];
    const carpeta = montar(d, nombres);
    const { r } = await leer(carpeta, {
      [nombres[0]]: { Label: 'com.idc.ejemplo-cada-hora', StartInterval: 3600 },
      [nombres[1]]: { Label: 'com.idc.ejemplo-semanal', StartCalendarInterval: [{ Weekday: 7, Hour: 8 }, { Weekday: 1, Day: 31, Month: 12, Minute: 0 }], KeepAlive: false },
      [nombres[2]]: { Label: 'com.idc.ejemplo-apagada', StartInterval: 60, Disabled: true },
    });
    const por = Object.fromEntries(r.valor.filas.map((f) => [f.etiqueta, f]));
    assert.equal(por['ejemplo-cada-hora'].intervaloS, 3600);
    assert.deepEqual(por['ejemplo-cada-hora'].calendarios, []);
    assert.deepEqual(por['ejemplo-semanal'].calendarios, [
      { minuto: null, hora: 8, dia: null, mes: null, semana: 7 },
      { minuto: 0, hora: null, dia: 31, mes: 12, semana: 1 },
    ]);
    assert.equal(por['ejemplo-apagada'].deshabilitado, true);
    assert.equal(por['ejemplo-cada-hora'].deshabilitado, false);
    assert.deepEqual(r.valor.filas.map((f) => f.etiqueta), ['ejemplo-apagada', 'ejemplo-cada-hora', 'ejemplo-semanal']);
  });
});

test('plists: KeepAlive true o en diccionario, solo RunAtLoad y valores fuera de rango se omiten sin contarse como fallo', async () => {
  await conTemporal(async (d) => {
    const casos = {
      residente: { Label: 'com.idc.residente', StartInterval: 3600, KeepAlive: true },
      'residente-dic': { Label: 'com.idc.residente-dic', StartInterval: 3600, KeepAlive: { SuccessfulExit: false } },
      'al-cargar': { Label: 'com.idc.al-cargar', RunAtLoad: true },
      'intervalo-corto': { Label: 'com.idc.intervalo-corto', StartInterval: 59 },
      'intervalo-largo': { Label: 'com.idc.intervalo-largo', StartInterval: 2678401 },
      'intervalo-texto': { Label: 'com.idc.intervalo-texto', StartInterval: '3600' },
      'hora-fuera': { Label: 'com.idc.hora-fuera', StartCalendarInterval: { Hour: 24 } },
      'dia-cero': { Label: 'com.idc.dia-cero', StartCalendarInterval: { Day: 0 } },
      'mes-13': { Label: 'com.idc.mes-13', StartCalendarInterval: { Month: 13 } },
      'minuto-60': { Label: 'com.idc.minuto-60', StartCalendarInterval: { Minute: 60 } },
      'semana-8': { Label: 'com.idc.semana-8', StartCalendarInterval: { Weekday: 8 } },
      'hora-fraccion': { Label: 'com.idc.hora-fraccion', StartCalendarInterval: { Hour: 1.5 } },
      buena: { Label: 'com.idc.buena', StartInterval: 3600, KeepAlive: false },
    };
    const carpeta = montar(d, Object.keys(casos).map(nombre));
    const { r } = await leer(carpeta, Object.fromEntries(Object.entries(casos).map(([k, v]) => [nombre(k), v])));
    assert.deepEqual(r.valor.filas.map((f) => f.etiqueta), ['buena']);
    assert.equal(r.valor.omitidos, 0);
  });
});

test('plists: etiquetas con 008, inv o inversion (sin importar mayusculas) quedan fuera', async () => {
  await conTemporal(async (d) => {
    const etiquetas = ['inv-vigia', 'mi-INV-x', 'x008', 'Inversion-diaria', 'invierno', 'normal'];
    const carpeta = montar(d, etiquetas.map(nombre));
    const { r } = await leer(carpeta, Object.fromEntries(etiquetas.map((e) => [nombre(e), diario(e)])));
    assert.deepEqual(r.valor.filas.map((f) => f.etiqueta), ['normal']);
  });
});

test('plists: Label distinto del nombre del archivo queda fuera', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('uno'), nombre('dos')]);
    const { r } = await leer(carpeta, { [nombre('uno')]: diario('otra'), [nombre('dos')]: diario('dos') });
    assert.deepEqual(r.valor.filas.map((f) => f.etiqueta), ['dos']);
  });
});

test('plists: enlace simbolico, plist de mas de 256 KiB, nombre ajeno y carpetas no cuentan; el grande suma un omitido y no corre plutil', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('real'), 'ajeno.plist', 'com.idc.sin-extension', `com.idc.${'a'.repeat(65)}.plist`]);
    fs.symlinkSync(path.join(carpeta, nombre('real')), path.join(carpeta, nombre('enlace')));
    fs.mkdirSync(path.join(carpeta, nombre('carpeta')));
    fs.writeFileSync(path.join(carpeta, nombre('grande')), Buffer.alloc(256 * 1024 + 1, 0x20));
    fs.writeFileSync(path.join(carpeta, nombre('limite')), Buffer.alloc(256 * 1024, 0x20));
    const { r, f } = await leer(carpeta, {
      [nombre('real')]: diario('real'), [nombre('enlace')]: diario('enlace'), [nombre('grande')]: diario('grande'),
      [nombre('limite')]: diario('limite'), [nombre('carpeta')]: diario('carpeta'), 'ajeno.plist': { Label: 'ajeno' },
    });
    assert.deepEqual(r.valor.filas.map((x) => x.etiqueta), ['limite', 'real']);
    assert.equal(r.valor.omitidos, 1);
    const consultados = f.llamadas.map((l) => path.basename(l.args[4])).sort();
    assert.deepEqual(consultados, [nombre('limite'), nombre('real')]);
  });
});

test('plists: un plist que plutil no puede leer o que no es objeto se omite y se cuenta; los demas siguen', async () => {
  await conTemporal(async (d) => {
    const nombres = ['mala', 'lista', 'buena'].map(nombre);
    const carpeta = montar(d, nombres);
    const { r } = await leer(carpeta, { [nombre('lista')]: '[]', [nombre('buena')]: diario('buena') });
    assert.deepEqual(r.valor.filas.map((f) => f.etiqueta), ['buena']);
    assert.equal(r.valor.omitidos, 2);
  });
});

test('plists: con mas de 50 candidatos corta en 50, en orden, y solo consulta esos 50', async () => {
  await conTemporal(async (d) => {
    const etiquetas = Array.from({ length: 60 }, (_, i) => `ejemplo-${String(i).padStart(2, '0')}`);
    const carpeta = montar(d, etiquetas.map(nombre));
    const { r, f } = await leer(carpeta, Object.fromEntries(etiquetas.map((e) => [nombre(e), diario(e)])));
    assert.equal(r.valor.filas.length, 50);
    assert.deepEqual(r.valor.filas.map((x) => x.etiqueta), etiquetas.slice(0, 50));
    assert.equal(f.llamadas.length, 50);
  });
});

test('plists: calendario con mas de 20 entradas se corta en 20', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('muchas')]);
    const entradas = Array.from({ length: 25 }, (_, i) => ({ Minute: i }));
    const { r } = await leer(carpeta, { [nombre('muchas')]: diario('muchas', { StartCalendarInterval: entradas }) });
    assert.equal(r.valor.filas[0].calendarios.length, 20);
    assert.equal(r.valor.filas[0].calendarios[19].minuto, 19);
    assert.equal(r.valor.filas[0].truncado, true, 'se descartaron entradas: la fila lo dice');
  });
});

test('plists: truncado es true solo si el plist traia mas de 20 entradas de calendario (20 justas y un diccionario no)', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('justas'), nombre('una'), nombre('pasadas'), nombre('hora')]);
    const entradas = (n) => Array.from({ length: n }, (_, i) => ({ Minute: i }));
    const { r } = await leer(carpeta, {
      [nombre('justas')]: diario('justas', { StartCalendarInterval: entradas(20) }),
      [nombre('una')]: diario('una'),
      [nombre('pasadas')]: diario('pasadas', { StartCalendarInterval: entradas(21) }),
      [nombre('hora')]: { Label: 'com.idc.hora', StartInterval: 3600 },
    });
    const por = Object.fromEntries(r.valor.filas.map((f) => [f.etiqueta, f]));
    assert.deepEqual([por.justas.calendarios.length, por.justas.truncado], [20, false]);
    assert.equal(por.una.truncado, false);
    assert.deepEqual([por.pasadas.calendarios.length, por.pasadas.truncado], [20, true]);
    assert.equal(por.hora.truncado, false);
  });
});

test('plists: ProgramArguments, EnvironmentVariables y demas claves no aparecen en el resultado', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('secreta')]);
    const { r } = await leer(carpeta, {
      [nombre('secreta')]: diario('secreta', {
        ProgramArguments: ['/usr/bin/inventado', '--clave', 'valor-inventado-uno'],
        EnvironmentVariables: { TOKEN_INVENTADO: 'valor-inventado-dos' },
        WorkingDirectory: '/ruta/inventada/trabajo', StandardOutPath: '/ruta/inventada/salida.log', Program: '/ruta/inventada/bin',
      }),
    });
    const texto = JSON.stringify(r);
    for (const p of ['inventado', 'ProgramArguments', 'EnvironmentVariables', 'WorkingDirectory', 'TOKEN', 'clave', 'salida.log']) {
      assert.ok(!texto.includes(p), p);
    }
    assert.deepEqual(Object.keys(r.valor.filas[0]).sort(), ['calendarios', 'deshabilitado', 'etiqueta', 'intervaloS', 'mtimeMs', 'tamano', 'truncado']);
  });
});

test('plists: plutil se llama con argumentos exactos, sin shell, con tiempo y tope', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('uno')]);
    const { f } = await leer(carpeta, { [nombre('uno')]: diario('uno') });
    assert.equal(f.llamadas.length, 1);
    const { cmd, args, opciones } = f.llamadas[0];
    assert.equal(cmd, '/falso/plutil');
    assert.deepEqual(args, ['-convert', 'json', '-o', '-', path.join(carpeta, nombre('uno'))]);
    assert.equal(opciones.shell, false);
    assert.equal(opciones.timeout, 5000);
    assert.ok(opciones.maxBuffer > 0);
  });
});

test('plists: carpeta ilegible, ausente o relativa da falla FUENTE; una vacia da cero filas', async () => {
  await conTemporal(async (d) => {
    const f = plutilFalso({});
    for (const carpeta of [path.join(d, 'no-existe'), 'relativa', undefined]) {
      assert.deepEqual(await leerPlistsIdc({ carpeta, execFile: f.execFile, rutaPlutil: '/falso/plutil' }), { ok: false, codigo: 'FUENTE' });
    }
    const vacia = montar(d, []);
    const r = await leerPlistsIdc({ carpeta: vacia, execFile: f.execFile, rutaPlutil: '/falso/plutil' });
    assert.deepEqual(r, { ok: true, valor: { filas: [], omitidos: 0 } });
    assert.equal(f.llamadas.length, 0);
  });
});

test('plists: si lstat falla en un archivo, se omite y se cuenta', async () => {
  await conTemporal(async (d) => {
    const carpeta = montar(d, [nombre('uno'), nombre('dos')]);
    const f = plutilFalso({ [nombre('dos')]: diario('dos') });
    const estadisticas = async (ruta) => {
      if (ruta.endsWith(nombre('uno'))) throw new Error('x');
      return fs.promises.lstat(ruta);
    };
    const r = await leerPlistsIdc({ carpeta, execFile: f.execFile, rutaPlutil: '/falso/plutil', estadisticas });
    assert.deepEqual(r.valor.filas.map((x) => x.etiqueta), ['dos']);
    assert.equal(r.valor.omitidos, 1);
  });
});
