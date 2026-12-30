// Despliegue ACTIVO de 009 (decision del Lider): el «ultimo despliegue» de la etapa es la carpeta que el plist del recolector
// (`com.idc.cerebro-recolector.plist`, en la carpeta de `--launchd`) tiene en ProgramArguments (.../ejecutable/<sha12>/...), no la mas nueva.
//  - `leerDespliegueActivo` lee ESE plist con el `leerPlist` de siempre (execFile inyectado, sin shell) y pide aparte la hora de ESA carpeta
//    (birthtime, o mtime), sin depender del tope de 10 de los eventos.
//  - Plist ilegible, sin sha12, carpeta inexistente, sin `--launchd` o sin `--ejecutables`: SIN dato (`valor: null`), nunca la mas nueva.
//  - `crearLectorDespliegueActivo` guarda el resultado `ACTIVO_CACHE_MS` (un latido de 60 s menos su tolerancia): el plutil no corre en cada corrida del residente.
// Datos inventados, todo en temporales o en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  leerDespliegueActivo, crearLectorDespliegueActivo, leerDespliegues, NOMBRE_PLIST_RECOLECTOR, MAXIMO_DESPLIEGUES, ACTIVO_CACHE_MS,
} from '../../recolector/despliegues.mjs';
import { LATIDO_FOTO_MS, TOLERANCIA_LATIDO_MS, MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';

const AHORA = Date.parse('2027-02-11T14:30:00Z');
const SHA_ACTIVA = '3c9e7a1d5b42';
const SHA_NUEVA = '8d0f2b6e91a7';
const SHA_OTRA = '5e1c4a7f2d93';
const NACIO_ACTIVA = AHORA - 6 * HORA_MS - 17 * MINUTO_MS - 431;
const NACIO_NUEVA = AHORA - 23 * MINUTO_MS - 977;
const MTIME_ACTIVA = AHORA - 5 * HORA_MS - 41 * MINUTO_MS - 213;

/** `ejecutables` y `launchd` inventados: carpetas de despliegue (o archivos/enlaces) y, si se pide, el plist del recolector. */
function montar(d, { carpetas = [], archivos = [], enlaces = [] } = {}) {
  const ejecutables = path.join(d, 'ejecutables');
  const launchd = path.join(d, 'LaunchAgents');
  fs.mkdirSync(ejecutables);
  fs.mkdirSync(launchd);
  for (const c of carpetas) fs.mkdirSync(path.join(ejecutables, c));
  for (const a of archivos) fs.writeFileSync(path.join(ejecutables, a), 'x');
  for (const e of enlaces) fs.symlinkSync(d, path.join(ejecutables, e));
  return { ejecutables, launchd, plist: path.join(launchd, NOMBRE_PLIST_RECOLECTOR) };
}

/** Estadisticas falsas por nombre de carpeta; registra las rutas pedidas. */
function estadisticasDe(fechas) {
  const pedidas = [];
  const estadisticas = async (ruta) => {
    pedidas.push(ruta);
    const f = fechas[path.basename(ruta)];
    if (f === undefined) throw new Error('no existe');
    return { birthtimeMs: f.birthtimeMs ?? 0, mtimeMs: f.mtimeMs ?? 0, isDirectory: () => true };
  };
  return { estadisticas, pedidas };
}

/** `execFile` falso de plutil: el JSON dado (o el error) y las llamadas. */
function plutilFalso({ json, error = null }) {
  const llamadas = [];
  const execFile = (cmd, args, opciones, cb) => {
    llamadas.push({ cmd, args, opciones });
    if (error) cb(error, '', '');
    else cb(null, typeof json === 'string' ? json : JSON.stringify(json), '');
  };
  return { execFile, llamadas };
}
const plistRecolector = (sha) => ({ Label: 'com.idc.cerebro-recolector', ProgramArguments: ['/usr/bin/node', `/inventado/ejecutable/${sha}/recolector/principal.mjs`, '--odin', '/x'] });
const registro = () => { const lineas = []; return { registrar: (l) => lineas.push(l), lineas }; };

test('el nombre del plist del recolector es una constante del codigo: com.idc.cerebro-recolector.plist', () => {
  assert.equal(NOMBRE_PLIST_RECOLECTOR, 'com.idc.cerebro-recolector.plist');
});

test('el activo es el sha12 que el plist trae en ProgramArguments y su hora es la de ESA carpeta (birthtime)', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const { estadisticas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA } });
    const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.deepEqual(r, { ok: true, valor: { ms: NACIO_ACTIVA, producto: 'cerebro', sha12: SHA_ACTIVA } });
  });
});

test('lee el plist de la carpeta de launchd por execFile sin shell y pide la hora SOLO de la carpeta activa', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd, plist } = montar(d, { carpetas: [SHA_ACTIVA, SHA_NUEVA, SHA_OTRA] });
    const { estadisticas, pedidas } = estadisticasDe({
      [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA }, [SHA_NUEVA]: { birthtimeMs: NACIO_NUEVA }, [SHA_OTRA]: { birthtimeMs: NACIO_NUEVA - 1 },
    });
    const falso = plutilFalso({ json: plistRecolector(SHA_ACTIVA) });
    await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: falso.execFile, registrar: () => {} });
    assert.equal(falso.llamadas.length, 1);
    const { cmd, args, opciones } = falso.llamadas[0];
    assert.equal(cmd, '/usr/bin/plutil');
    assert.deepEqual(args, ['-convert', 'json', '-o', '-', plist]);
    assert.notEqual(opciones.shell, true);
    assert.deepEqual(pedidas, [path.join(ejecutables, SHA_ACTIVA)]);
  });
});

test('PRUEBA CLAVE: carpeta activa vieja y otra mas nueva sin activar: la hora es la de la vieja, nunca la de la mas nueva', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA, SHA_NUEVA] });
    const { estadisticas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA }, [SHA_NUEVA]: { birthtimeMs: NACIO_NUEVA } });
    const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.equal(r.valor.ms, NACIO_ACTIVA);
    assert.equal(r.valor.sha12, SHA_ACTIVA);
    assert.ok(NACIO_NUEVA > NACIO_ACTIVA, 'la otra carpeta es mas nueva');
  });
});

test('PRUEBA CLAVE: la activa fuera de las 10 mas recientes (tras un rollback) se usa igual; los eventos de siempre no la traen', async () => {
  await conTemporal(async (d) => {
    const otras = Array.from({ length: MAXIMO_DESPLIEGUES + 2 }, (_, i) => (i + 1).toString(16).padStart(12, 'a'));
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA, ...otras] });
    const fechas = { [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA - 40 * HORA_MS } };
    otras.forEach((n, i) => { fechas[n] = { birthtimeMs: NACIO_NUEVA - i * MINUTO_MS }; });
    const { estadisticas } = estadisticasDe(fechas);
    const activo = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.equal(activo.valor.ms, NACIO_ACTIVA - 40 * HORA_MS);
    const eventos = await leerDespliegues({ ejecutables, plistWeb: path.join(d, 'no.plist'), estadisticas, execFile: plutilFalso({ error: new Error('x') }).execFile, registrar: () => {} });
    assert.equal(eventos.valor.length, MAXIMO_DESPLIEGUES, 'el tope de 10 de los eventos no se toca');
    assert.equal(eventos.valor.some((e) => e.texto === SHA_ACTIVA), false, 'la activa NO esta entre las 10 de los eventos');
  });
});

test('sin --launchd o sin --ejecutables: sin dato y sin ejecutar nada', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const { estadisticas, pedidas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA } });
    const falso = plutilFalso({ json: plistRecolector(SHA_ACTIVA) });
    for (const faltante of [{ launchd: undefined, ejecutables }, { launchd: null, ejecutables }, { launchd, ejecutables: undefined }, { launchd, ejecutables: null }, {}, { launchd: '', ejecutables: '' }]) {
      const r = await leerDespliegueActivo({ ...faltante, estadisticas, execFile: falso.execFile, registrar: () => {} });
      assert.deepEqual(r, { ok: true, valor: null }, JSON.stringify(faltante));
    }
    assert.equal(falso.llamadas.length, 0, 'plutil no corrio');
    assert.equal(pedidas.length, 0, 'no se pidio ninguna hora');
  });
});

test('plist ilegible, sin ProgramArguments con ruta de ejecutable o con un sha mal formado: sin dato (nunca la carpeta mas nueva)', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA, SHA_NUEVA] });
    const { estadisticas, pedidas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA }, [SHA_NUEVA]: { birthtimeMs: NACIO_NUEVA } });
    const casos = [
      plutilFalso({ error: new Error('plutil fallo') }), plutilFalso({ json: 'no es json' }), plutilFalso({ json: '[1,2]' }),
      plutilFalso({ json: { ProgramArguments: ['/usr/bin/node'] } }), plutilFalso({ json: { ProgramArguments: 'texto' } }),
      plutilFalso({ json: { WorkingDirectory: `/x/ejecutable/${SHA_ACTIVA}/s` } }),
      plutilFalso({ json: { ProgramArguments: [`/x/ejecutable/${SHA_ACTIVA.toUpperCase()}/s`, `/x/ejecutable/${SHA_ACTIVA.slice(1)}/s`, `/x/ejecutable/${SHA_ACTIVA}extra/s`] } }),
    ];
    for (const falso of casos) {
      const { registrar, lineas } = registro();
      const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: falso.execFile, registrar });
      assert.deepEqual(r, { ok: true, valor: null });
      assert.ok(lineas.length <= 1 && lineas.every((l) => !l.includes(d) && !l.includes(SHA_ACTIVA) && !l.includes(SHA_NUEVA)), 'a lo sumo una linea fija, sin rutas ni shas');
    }
    assert.equal(pedidas.length, 0, 'sin sha12 no se pide la hora de ninguna carpeta');
  });
});

test('la carpeta activa no existe, es un archivo o un enlace: sin dato', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_NUEVA], archivos: [SHA_ACTIVA], enlaces: [SHA_OTRA] });
    for (const sha of [SHA_ACTIVA, SHA_OTRA, '0a1b2c3d4e5f']) {
      const r = await leerDespliegueActivo({ launchd, ejecutables, execFile: plutilFalso({ json: plistRecolector(sha) }).execFile, registrar: () => {} });
      assert.deepEqual(r, { ok: true, valor: null }, sha);
    }
  });
});

test('con la estadistica real: la carpeta activa da su birthtime real (no el de otra)', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const antes = Date.now();
    const r = await leerDespliegueActivo({ launchd, ejecutables, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.equal(r.ok, true);
    assert.ok(r.valor.ms > 0 && r.valor.ms <= antes + MINUTO_MS, 'una hora real, de ahora');
  });
});

test('la hora de la carpeta no se puede leer (lstat falla, o ni birthtime ni mtime): sin dato', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const falla = async () => { throw new Error('no se puede'); };
    const ceros = async () => ({ birthtimeMs: 0, mtimeMs: 0, isDirectory: () => true });
    const raros = async () => ({ birthtimeMs: Number.NaN, mtimeMs: -5, isDirectory: () => true });
    for (const estadisticas of [falla, ceros, raros]) {
      const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
      assert.deepEqual(r, { ok: true, valor: null });
    }
  });
});

test('sin birthtime usa el mtime de la carpeta y lo deja dicho en una linea fija sin rutas', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const { estadisticas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: 0, mtimeMs: MTIME_ACTIVA } });
    const { registrar, lineas } = registro();
    const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar });
    assert.equal(r.valor.ms, MTIME_ACTIVA);
    assert.equal(lineas.length, 1);
    assert.equal(lineas[0].includes('/'), false);
    assert.match(lineas[0], /mtime/);
  });
});

test('una hora futura se entrega tal cual (la regla de «un despliegue futuro no cuenta» es de la etapa, no de la lectura)', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const { estadisticas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: AHORA + HORA_MS + 19 } });
    const r = await leerDespliegueActivo({ launchd, ejecutables, estadisticas, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.equal(r.valor.ms, AHORA + HORA_MS + 19);
  });
});

test('el lector guarda el resultado casi 60 s: antes del plazo no vuelve a ejecutar plutil; al plazo (justo antes de un latido) o con el reloj hacia atras vuelve a leer', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA, SHA_NUEVA] });
    const { estadisticas } = estadisticasDe({ [SHA_ACTIVA]: { birthtimeMs: NACIO_ACTIVA }, [SHA_NUEVA]: { birthtimeMs: NACIO_NUEVA } });
    let sha = SHA_ACTIVA;
    const llamadas = [];
    const execFile = (cmd, args, opciones, cb) => { llamadas.push(args); cb(null, JSON.stringify(plistRecolector(sha)), ''); };
    const leer = crearLectorDespliegueActivo({ launchd, ejecutables, estadisticas, execFile, registrar: () => {} });
    assert.equal(ACTIVO_CACHE_MS, LATIDO_FOTO_MS - TOLERANCIA_LATIDO_MS);
    assert.ok(ACTIVO_CACHE_MS < LATIDO_FOTO_MS && LATIDO_FOTO_MS - ACTIVO_CACHE_MS >= TOLERANCIA_LATIDO_MS, 'un latido que llega antes de tiempo ya relee');
    assert.equal((await leer(AHORA)).valor.sha12, SHA_ACTIVA);
    sha = SHA_NUEVA;
    assert.equal((await leer(AHORA + ACTIVO_CACHE_MS - 1)).valor.sha12, SHA_ACTIVA, 'antes del plazo: lo guardado');
    assert.equal(llamadas.length, 1);
    assert.equal((await leer(AHORA + ACTIVO_CACHE_MS)).valor.sha12, SHA_NUEVA, 'al plazo: vuelve a leer');
    assert.equal(llamadas.length, 2);
    sha = SHA_ACTIVA;
    assert.equal((await leer(AHORA - HORA_MS)).valor.sha12, SHA_ACTIVA, 'un reloj hacia atras no sirve lo guardado');
    assert.equal(llamadas.length, 3);
  });
});

test('el lector nunca lanza: un execFile que lanza o una hora que lanza dan sin dato', async () => {
  await conTemporal(async (d) => {
    const { ejecutables, launchd } = montar(d, { carpetas: [SHA_ACTIVA] });
    const lanza = () => { throw new Error('boom'); };
    const leer = crearLectorDespliegueActivo({ launchd, ejecutables, execFile: lanza, registrar: () => {} });
    assert.deepEqual(await leer(AHORA), { ok: true, valor: null });
    const leer2 = crearLectorDespliegueActivo({ launchd, ejecutables, estadisticas: lanza, execFile: plutilFalso({ json: plistRecolector(SHA_ACTIVA) }).execFile, registrar: () => {} });
    assert.deepEqual(await leer2(AHORA), { ok: true, valor: null });
    const leer3 = crearLectorDespliegueActivo({ launchd, ejecutables, registrar: lanza, execFile: plutilFalso({ error: new Error('x') }).execFile });
    assert.deepEqual(await leer3(AHORA), { ok: true, valor: null });
  });
});
