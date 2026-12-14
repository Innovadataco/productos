import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerDespliegues, leerPlist, MAXIMO_DESPLIEGUES, RUTA_PLUTIL } from '../../recolector/despliegues.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const SHA_A = 'a1b2c3d4e5f6';
const SHA_B = '0123456789ab';
const SHA_C = 'fedcba987654';

/** Ejecutables inventados: carpetas con nombre dado y archivos sueltos. `fechas` da el birthtime de cada carpeta. */
function montar(d, { carpetas = [], archivos = [], enlaces = [] } = {}) {
  const raiz = path.join(d, 'ejecutables');
  fs.mkdirSync(raiz);
  for (const c of carpetas) fs.mkdirSync(path.join(raiz, c));
  for (const a of archivos) fs.writeFileSync(path.join(raiz, a), 'x');
  for (const e of enlaces) fs.symlinkSync(path.join(d), path.join(raiz, e));
  return raiz;
}

/** Estadisticas falsas: birthtime fijo por nombre de carpeta. */
const estadisticasDe = (fechas) => async (ruta) => {
  const f = fechas[path.basename(ruta)];
  return { birthtimeMs: f?.birthtimeMs ?? 0, mtimeMs: f?.mtimeMs ?? 0 };
};

/** `execFile` falso de plutil: devuelve el JSON dado (o falla) y anota como se llamo. */
function plutilFalso({ json, error = null }) {
  const llamadas = [];
  const execFile = (cmd, args, opciones, cb) => {
    llamadas.push({ cmd, args, opciones });
    if (error) cb(error, '', '');
    else cb(null, typeof json === 'string' ? json : JSON.stringify(json), '');
  };
  return { execFile, llamadas };
}
const plistCon = (ruta) => ({
  Label: 'com.inventado.web',
  ProgramArguments: ['/usr/bin/node', ruta, '--puerto', '5090'],
  EnvironmentVariables: { CLAVE_INVENTADA: 'valor-inventado-no-sale' },
});
const registro = () => { const lineas = []; return { registrar: (l) => lineas.push(l), lineas }; };

test('despliegues: cada carpeta de 12 hex es un evento DESPLIEGUE con la forma exacta y la hora de su birthtime', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, { carpetas: [SHA_A] });
    const nacio = AHORA - 90 * 60 * 1000;
    const r = await leerDespliegues({
      ejecutables: raiz, plistWeb: path.join(d, 'no-existe.plist'), estadisticas: estadisticasDe({ [SHA_A]: { birthtimeMs: nacio } }),
      execFile: plutilFalso({ error: new Error('x') }).execFile, registrar: () => {},
    });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor, [{
      tipo: 'DESPLIEGUE', ms: nacio, de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto: SHA_A, detalle: null,
    }]);
  });
});

test('despliegues: se ignoran los .md5, los archivos, los enlaces y toda carpeta que no sea de 12 hex en minuscula', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, {
      carpetas: [SHA_A, 'a1b2c3d4e5f', 'a1b2c3d4e5f67', 'B1B2C3D4E5F6', 'g1b2c3d4e5f6', 'nuevo', '.oculta'],
      archivos: [`${SHA_B}.md5`, SHA_B, 'LEEME.md'],
      enlaces: [SHA_C],
    });
    const fechas = Object.fromEntries(fs.readdirSync(raiz).map((n) => [n, { birthtimeMs: AHORA - 1000 }]));
    const r = await leerDespliegues({
      ejecutables: raiz, plistWeb: path.join(d, 'no.plist'), estadisticas: estadisticasDe(fechas), execFile: plutilFalso({ error: new Error('x') }).execFile, registrar: () => {},
    });
    assert.deepEqual(r.valor.map((e) => e.texto), [SHA_A]);
  });
});

test('despliegues: el sha del plist (en ProgramArguments, en .../ejecutable/<sha12>/...) queda EN PRODUCCIÓN y solo ese', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, { carpetas: [SHA_A, SHA_B] });
    const fechas = { [SHA_A]: { birthtimeMs: AHORA - 2000 }, [SHA_B]: { birthtimeMs: AHORA - 1000 } };
    const falso = plutilFalso({ json: plistCon(`/Users/inventado/cerebro/ejecutable/${SHA_A}/servidor/servidor.mjs`) });
    const plist = path.join(d, 'web.plist');
    const r = await leerDespliegues({ ejecutables: raiz, plistWeb: plist, estadisticas: estadisticasDe(fechas), execFile: falso.execFile, registrar: () => {} });
    assert.deepEqual(r.valor.map((e) => e.texto), [SHA_B, `${SHA_A} · EN PRODUCCIÓN`]);
    assert.equal(JSON.stringify(r.valor).includes('valor-inventado'), false);
    assert.equal(JSON.stringify(r.valor).includes('com.inventado'), false);
  });
});

test('despliegues: plutil se llama con execFile (sin shell), con -convert json -o - y la ruta, y con tope de tiempo', async () => {
  const falso = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
  const r = await leerPlist({ ruta: '/ruta/inventada/web.plist', execFile: falso.execFile });
  assert.equal(falso.llamadas.length, 1);
  const { cmd, args, opciones } = falso.llamadas[0];
  assert.equal(cmd, '/usr/bin/plutil');
  assert.deepEqual(args, ['-convert', 'json', '-o', '-', '/ruta/inventada/web.plist']);
  assert.notEqual(opciones.shell, true);
  assert.ok(opciones.timeout > 0 && opciones.maxBuffer > 0);
  assert.deepEqual(r, { ok: true, valor: SHA_A });
});

test('despliegues: del plist solo se lee ProgramArguments; otra clave con la ruta no cuenta', async () => {
  const solo = async (json) => (await leerPlist({ ruta: '/p', execFile: plutilFalso({ json }).execFile }));
  assert.deepEqual(await solo({ WorkingDirectory: `/x/ejecutable/${SHA_A}/s`, ProgramArguments: ['/usr/bin/node'] }), { ok: true, valor: null });
  assert.deepEqual(await solo({ ProgramArguments: 'no-es-lista' }), { ok: true, valor: null });
  assert.deepEqual(await solo({ ProgramArguments: [5, null, {}, `/x/ejecutable/${SHA_A.toUpperCase()}/s`, `/x/ejecutable/${SHA_A}extra/s`] }), { ok: true, valor: null });
  assert.deepEqual(await solo({ ProgramArguments: ['/usr/bin/node', `/x/ejecutable/${SHA_B}`] }), { ok: true, valor: SHA_B });
  assert.deepEqual(await solo('no es json'), { ok: false });
  assert.deepEqual(await solo('[1,2]'), { ok: false });
  assert.deepEqual(await leerPlist({ ruta: '/p', execFile: plutilFalso({ error: new Error('no hay plutil') }).execFile }), { ok: false });
  assert.deepEqual(await leerPlist({ ruta: 'relativa', execFile: plutilFalso({ json: {} }).execFile }), { ok: false });
});

test('despliegues: solo los 10 mas recientes, del mas nuevo al mas viejo', async () => {
  await conTemporal(async (d) => {
    const nombres = Array.from({ length: 15 }, (_, i) => i.toString(16).padStart(12, '0'));
    const raiz = montar(d, { carpetas: nombres });
    const fechas = Object.fromEntries(nombres.map((n, i) => [n, { birthtimeMs: AHORA - (15 - i) * 1000 }]));
    const r = await leerDespliegues({
      ejecutables: raiz, plistWeb: path.join(d, 'no.plist'), estadisticas: estadisticasDe(fechas), execFile: plutilFalso({ error: new Error('x') }).execFile, registrar: () => {},
    });
    assert.equal(MAXIMO_DESPLIEGUES, 10);
    assert.deepEqual(r.valor.map((e) => e.texto), nombres.slice(5).reverse());
  });
});

test('despliegues: si falta la carpeta no se cae: sin eventos y una linea de log sin rutas', async () => {
  await conTemporal(async (d) => {
    const ausente = path.join(d, 'ejecutables-que-no-existe');
    const { registrar, lineas } = registro();
    const r = await leerDespliegues({ ejecutables: ausente, plistWeb: path.join(d, 'x.plist'), execFile: plutilFalso({ json: {} }).execFile, registrar });
    assert.deepEqual(r, { ok: true, valor: [] });
    assert.equal(lineas.length, 1);
    assert.equal(lineas[0].includes(d), false);
    assert.equal(lineas[0].includes('/'), false);
  });
});

test('despliegues: si falta o no se lee el plist no se cae: los eventos salen sin marca y el log no lleva rutas', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, { carpetas: [SHA_A] });
    const plist = path.join(d, 'secreto-web.plist');
    for (const falso of [plutilFalso({ error: new Error(`no existe ${plist}`) }), plutilFalso({ json: 'basura' })]) {
      const { registrar, lineas } = registro();
      const r = await leerDespliegues({ ejecutables: raiz, plistWeb: plist, estadisticas: estadisticasDe({ [SHA_A]: { birthtimeMs: AHORA } }), execFile: falso.execFile, registrar });
      assert.equal(r.ok, true);
      assert.deepEqual(r.valor.map((e) => e.texto), [SHA_A]);
      assert.equal(lineas.length, 1);
      assert.equal(lineas.join('').includes(d), false);
      assert.equal(lineas.join('').includes('secreto'), false);
    }
  });
});

test('despliegues: sin birthtime se usa el mtime y se deja dicho en el log', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, { carpetas: [SHA_A, SHA_B] });
    const { registrar, lineas } = registro();
    const fechas = { [SHA_A]: { birthtimeMs: 0, mtimeMs: AHORA - 5000 }, [SHA_B]: { birthtimeMs: AHORA - 1000, mtimeMs: AHORA } };
    const r = await leerDespliegues({ ejecutables: raiz, plistWeb: path.join(d, 'x'), estadisticas: estadisticasDe(fechas), execFile: plutilFalso({ error: new Error('x') }).execFile, registrar });
    assert.deepEqual(r.valor.map((e) => [e.texto, e.ms]), [[SHA_B, AHORA - 1000], [SHA_A, AHORA - 5000]]);
    assert.ok(lineas.some((l) => /mtime/.test(l)));
  });
});

test('despliegues: con el sistema de archivos real, la hora es el birthtime de la carpeta recien creada', async () => {
  await conTemporal(async (d) => {
    const raiz = montar(d, { carpetas: [SHA_A] });
    const antes = Date.now();
    const r = await leerDespliegues({ ejecutables: raiz, plistWeb: path.join(d, 'x'), execFile: plutilFalso({ error: new Error('x') }).execFile, registrar: () => {} });
    assert.equal(r.valor.length, 1);
    assert.ok(Math.abs(r.valor[0].ms - antes) < 60 * 1000, 'birthtime reciente');
  });
});

/** Ejecutable falso de plutil: solo responde si lo llaman con `-convert json -o - <plist>`; si no, sale con 1. */
function crearPlutilFalso(dir, plist, json, { sale1 = false } = {}) {
  const salida = path.join(dir, 'salida-falsa.json');
  fs.writeFileSync(salida, typeof json === 'string' ? json : JSON.stringify(json));
  const falso = path.join(dir, 'plutil-falso');
  const guion = sale1 ? 'exit 1' : `[ "$#" -eq 5 ] && [ "$1" = "-convert" ] && [ "$2" = "json" ] && [ "$3" = "-o" ] && [ "$4" = "-" ] && [ "$5" = "${plist}" ] || exit 1\ncat "${salida}"`;
  fs.writeFileSync(falso, `#!/bin/sh\n${guion}\n`, { mode: 0o700 });
  fs.chmodSync(falso, 0o700);
  return falso;
}

test('despliegues: el valor por omisión de la ruta de plutil es /usr/bin/plutil', async () => {
  assert.equal(RUTA_PLUTIL, '/usr/bin/plutil');
  const ruta = '/ruta/inventada/web.plist';
  const a = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
  await leerPlist({ ruta, execFile: a.execFile });
  const b = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
  await leerDespliegues({ ejecutables: '/no/existe', plistWeb: ruta, execFile: b.execFile, registrar: () => {} });
  const c = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
  await conTemporal(async (d) => {
    await leerDespliegues({ ejecutables: montar(d, { carpetas: [SHA_A] }), plistWeb: ruta, execFile: c.execFile, registrar: () => {} });
  });
  for (const falso of [a, c]) {
    assert.equal(falso.llamadas.length, 1);
    assert.equal(falso.llamadas[0].cmd, '/usr/bin/plutil');
    assert.deepEqual(falso.llamadas[0].args, ['-convert', 'json', '-o', '-', ruta]);
  }
  assert.equal(b.llamadas.length, 0);
});

test('despliegues: con un ejecutable falso de plutil (execFile real) se marca el sha de produccion', async () => {
  await conTemporal(async (d) => {
    const plist = path.join(d, 'web.plist');
    const falso = crearPlutilFalso(d, plist, { Label: 'com.inventado.web', ProgramArguments: ['/usr/bin/node', `/inventado/ejecutable/${SHA_C}/servidor.mjs`] });
    assert.deepEqual(await leerPlist({ ruta: plist, rutaPlutil: falso }), { ok: true, valor: SHA_C });
    const raiz = montar(d, { carpetas: [SHA_C, SHA_A] });
    const fechas = { [SHA_C]: { birthtimeMs: AHORA - 1000 }, [SHA_A]: { birthtimeMs: AHORA - 2000 } };
    const r = await leerDespliegues({ ejecutables: raiz, plistWeb: plist, estadisticas: estadisticasDe(fechas), rutaPlutil: falso, registrar: () => {} });
    assert.deepEqual(r.valor.map((e) => e.texto), [`${SHA_C} · EN PRODUCCIÓN`, SHA_A]);
  });
});

test('despliegues: con el ejecutable falso, otras claves con /ejecutable/<sha> fuera de ProgramArguments se ignoran', async () => {
  await conTemporal(async (d) => {
    const plist = path.join(d, 'web.plist');
    const json = {
      Otra: `/inventado/ejecutable/${SHA_A}/x`,
      WorkingDirectory: `/inventado/ejecutable/${SHA_B}/y`,
      EnvironmentVariables: { RUTA: `/inventado/ejecutable/${SHA_A}/z` },
      ProgramArguments: ['/usr/bin/node', `/inventado/ejecutable/${SHA_C}/servidor.mjs`],
    };
    assert.deepEqual(await leerPlist({ ruta: plist, rutaPlutil: crearPlutilFalso(d, plist, json) }), { ok: true, valor: SHA_C });
    const sin = { ...json, ProgramArguments: ['/usr/bin/node'] };
    assert.deepEqual(await leerPlist({ ruta: plist, rutaPlutil: crearPlutilFalso(d, plist, sin) }), { ok: true, valor: null });
  });
});

test('despliegues: con el ejecutable falso, si sale con 1 o lo llaman con otros argumentos da { ok: false }', async () => {
  await conTemporal(async (d) => {
    const plist = path.join(d, 'web.plist');
    const json = { ProgramArguments: [`/inventado/ejecutable/${SHA_C}/s`] };
    assert.deepEqual(await leerPlist({ ruta: plist, rutaPlutil: crearPlutilFalso(d, plist, json, { sale1: true }) }), { ok: false });
    assert.deepEqual(await leerPlist({ ruta: path.join(d, 'otro.plist'), rutaPlutil: crearPlutilFalso(d, plist, json) }), { ok: false });
  });
});

test('despliegues: rutaPlutil relativa o que no es cadena da { ok: false } y no ejecuta nada', async () => {
  for (const mala of ['plutil', './plutil', '', null, 5, {}, ['/usr/bin/plutil']]) {
    const falso = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
    assert.deepEqual(await leerPlist({ ruta: '/p', execFile: falso.execFile, rutaPlutil: mala }), { ok: false });
    assert.equal(falso.llamadas.length, 0);
    const otro = plutilFalso({ json: plistCon(`/x/ejecutable/${SHA_A}/s.mjs`) });
    const r = await leerDespliegues({ ejecutables: '/no/existe', plistWeb: '/p', execFile: otro.execFile, rutaPlutil: mala, registrar: () => {} });
    assert.equal(r.ok, true);
    assert.equal(otro.llamadas.length, 0);
  }
});
