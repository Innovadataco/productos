// Pruebas de `scripts/verificar-nombre.mjs`: cuenta cuantas veces aparece el nombre del dueno en lo servido (foto.json,
// monitor.json, historial y el primer evento `foto` del SSE) SIN recibirlo por argv y SIN imprimirlo nunca.
// El nombre de aqui es inventado («Zeltrion»); las carpetas viven en el temporal del sistema, fuera del repo; el «plist»
// es el arreglo JSON de ProgramArguments por stdin (lo que da `plutil -extract ProgramArguments json -o -`).
// En CADA corrida (`correr`) se afirma que ni stdout ni stderr llevan el nombre y que el argv del hijo no lo lleva.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SEGUNDO_MS } from '../recolector/constantes.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PROGRAMA = path.join(AQUI, '..', 'scripts', 'verificar-nombre.mjs');
const NOMBRE = 'Zeltrion';
const ARGV_PLIST = ['/usr/bin/node', 'recolector/recolectar.mjs', '--entrega', '/x', '--nombre-dueno', NOMBRE];
const PLAZO_PRUEBA_MS = 20 * SEGUNDO_MS;
const MAX_PUERTO = 2 ** 16 - 1;
// El historial guarda un archivo por dia (AAAA-MM-DD.json): el de mayor nombre es el mas reciente.
const DIA_ANTERIOR = '2026-12-16.json';
const DIA_RECIENTE = '2026-12-17.json';
const DIA_VIEJO = '2026-12-10.json';

const plegar = (t) => t.normalize('NFKC').replace(/\p{Cf}/gu, '').toLowerCase().normalize('NFD').replace(/[\p{M}\p{Cf}]/gu, '');
const ROSTRO = plegar(NOMBRE);
const lleva = (t) => plegar(t).includes(ROSTRO);

// ---- apoyo ---------------------------------------------------------------------------------------

function conEscenario({ foto = {}, monitor = {}, historial = { [DIA_ANTERIOR]: {}, [DIA_RECIENTE]: {} }, sinHistorial = false } = {}, fn) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'cerebro-vernombre-'));
  const entrega = path.join(raiz, 'entrega');
  const estado = path.join(raiz, 'estado');
  fs.mkdirSync(entrega);
  fs.mkdirSync(path.join(estado, 'historial'), { recursive: true });
  const crudo = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  if (foto !== null) fs.writeFileSync(path.join(entrega, 'foto.json'), crudo(foto));
  if (monitor !== null) fs.writeFileSync(path.join(entrega, 'monitor.json'), crudo(monitor));
  if (sinHistorial) fs.rmSync(path.join(estado, 'historial'), { recursive: true });
  else for (const [n, v] of Object.entries(historial)) fs.writeFileSync(path.join(estado, 'historial', n), crudo(v));
  const limpiar = () => fs.rmSync(raiz, { recursive: true, force: true });
  const hecho = (async () => {
    try {
      return await fn({ raiz, entrega, estado });
    } finally {
      limpiar();
    }
  })();
  return hecho;
}

/** Corre el script con `stdin` y `args`; afirma que el nombre no sale por stdout, stderr ni argv. */
function correr({ stdin = JSON.stringify(ARGV_PLIST), args = [] }) {
  assert.ok(![PROGRAMA, ...args].some(lleva), 'el argv de la prueba lleva el nombre');
  return new Promise((resolve, reject) => {
    const hijo = spawn(process.execPath, [PROGRAMA, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: process.env.PATH } });
    let out = '';
    let err = '';
    hijo.stdout.on('data', (c) => { out += c; });
    hijo.stderr.on('data', (c) => { err += c; });
    const plazo = setTimeout(() => { hijo.kill('SIGKILL'); reject(new Error('el script no termino')); }, PLAZO_PRUEBA_MS);
    hijo.on('error', reject);
    hijo.on('close', (codigo) => {
      clearTimeout(plazo);
      assert.ok(!lleva(out), 'stdout lleva el nombre');
      assert.ok(!lleva(err), 'stderr lleva el nombre');
      assert.ok(!/at .*\.mjs:\d+/.test(err), 'stderr trae una traza (el mensaje de una excepcion no esta controlado)');
      resolve({ codigo, out, err });
    });
    hijo.stdin.on('error', () => {});
    hijo.stdin.end(stdin);
  });
}

const base = (d) => ['--entrega', d.entrega, '--estado', d.estado];

/** Servidor SSE minimo en 127.0.0.1:0 que manda `trozos` y deja la conexion abierta (o la cierra con `cerrar`). */
async function conServidor(trozos, { cerrar = false } = {}, fn) {
  const sockets = new Set();
  const servidor = http.createServer((req, res) => {
    if (req.url !== '/eventos') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (const t of trozos) res.write(t);
    if (cerrar) res.end();
  });
  servidor.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  try {
    return await fn(servidor.address().port);
  } finally {
    for (const s of sockets) s.destroy();
    await new Promise((ok) => servidor.close(ok));
  }
}

const evento = (nombre, datos) => `event: ${nombre}\nid: 1\ndata: ${JSON.stringify(datos)}\n\n`;
const PING = 'event: ping\ndata: 0\n\n';

// ---- unitarias de la cuenta ----------------------------------------------------------------------

const { contarEn, plegarTexto, leerPrimeraFoto, nombreDeProgramArguments, ordenarDias } = await import(pathToFileURL(PROGRAMA).href).catch(() => ({}));

test('contarEn recorre TODOS los textos (valores y claves, a cualquier hondura) y pliega variantes', () => {
  assert.equal(typeof contarEn, 'function');
  const dato = {
    a: ['x', { b: `lleva ${NOMBRE}` }, [[`${NOMBRE.toUpperCase()}`]]],
    [`clave ${NOMBRE}`]: 1,
    n: 7, v: null, t: true,
  };
  assert.equal(contarEn(dato, ROSTRO), 3);
  assert.equal(contarEn('Z\u00e9ltri\u00f3n y Ｚｅｌｔｒｉｏｎ y Zel\u200Btrion', ROSTRO), 3);
  assert.equal(contarEn(`${NOMBRE}${NOMBRE}`, ROSTRO), 2);
  assert.equal(contarEn([], ROSTRO), 0);
  assert.equal(contarEn(null, ROSTRO), 0);
  assert.equal(plegarTexto('Dirección'), 'direccion');
});

test('ordenarDias ordena por NOMBRE (el mas reciente al final), sin depender del orden del sistema de archivos ni mutar la entrada', () => {
  assert.equal(typeof ordenarDias, 'function');
  const entrada = ['2026-12-17.json', '2026-12-03.json', '2026-12-29.json', '2026-12-10.json', '2026-11-30.json', '2025-12-31.json'];
  const copia = [...entrada];
  assert.deepEqual(ordenarDias(entrada), ['2025-12-31.json', '2026-11-30.json', '2026-12-03.json', '2026-12-10.json', '2026-12-17.json', '2026-12-29.json']);
  assert.deepEqual(entrada, copia);
  assert.deepEqual(ordenarDias([]), []);
});

test('contarEn falla (no cuenta de menos) con un dato demasiado hondo', () => {
  let hondo = 'x';
  for (let i = 0; i < 200; i += 1) hondo = [hondo];
  assert.throws(() => contarEn(hondo, ROSTRO));
});

test('nombreDeProgramArguments toma el valor tras --nombre-dueno y rechaza lo ambiguo, sin imprimirlo en el error', () => {
  assert.equal(typeof nombreDeProgramArguments, 'function');
  assert.equal(nombreDeProgramArguments(['a', '--nombre-dueno', NOMBRE]), NOMBRE);
  for (const malo of [['a'], ['--nombre-dueno'], ['--nombre-dueno', NOMBRE, '--nombre-dueno', NOMBRE], ['--nombre-dueno', 7], 'texto', {}, null]) {
    assert.throws(() => nombreDeProgramArguments(malo), (e) => !lleva(String(e.message)));
  }
});

test('leerPrimeraFoto: lee solo 127.0.0.1, devuelve el primer evento foto y se rinde por tiempo', async () => {
  assert.equal(typeof leerPrimeraFoto, 'function');
  await conServidor([PING, evento('delta', { d: 1 }), evento('foto', { k: 'uno' }), evento('foto', { k: 'dos' })], {}, async (puerto) => {
    assert.deepEqual(await leerPrimeraFoto({ puerto, plazoMs: PLAZO_PRUEBA_MS }), { k: 'uno' });
  });
  await conServidor([PING], {}, async (puerto) => {
    const tope = new Promise((ok) => setTimeout(() => ok('colgado'), PLAZO_PRUEBA_MS / 4));
    const resultado = await Promise.race([leerPrimeraFoto({ puerto, plazoMs: 150 }).then(() => 'dio foto', (e) => e), tope]);
    assert.ok(resultado instanceof Error, `no se rindio por tiempo: ${resultado}`);
    assert.ok(!lleva(String(resultado.message)));
  });
});

// ---- el script de punta a punta ------------------------------------------------------------------

test('todo limpio: salida 0, solo lineas fijas con numeros y el control positivo «Dirección»', async () => {
  await conEscenario({
    foto: { cabecera: { estado_general: 'NOMINAL' }, textos: ['Dirección uno', 'DIRECCIÓN dos'] },
    monitor: { v: ['otra Dirección'] },
    historial: { [DIA_ANTERIOR]: { eventos: [] }, [DIA_RECIENTE]: { eventos: [{ titulo: 'Dirección' }] } },
  }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 0, r.err);
    assert.equal(r.out, 'foto.json: 0\nmonitor.json: 0\nhistorial: 0 (1 archivos)\nhistorial-anterior: 0 (1 archivos)\nDirecci\u00f3n: 4\n');
    assert.equal(r.err, '');
  });
});

test('con --puerto limpio: agrega «eventos: 0» y suma el control positivo del evento', async () => {
  await conEscenario({ foto: { t: 'Dirección' } }, async (d) => {
    await conServidor([PING, evento('foto', { x: ['Dirección', 'sin nada'] })], {}, async (puerto) => {
      const r = await correr({ args: [...base(d), '--puerto', String(puerto)] });
      assert.equal(r.codigo, 0, r.err);
      assert.equal(r.out, 'foto.json: 0\nmonitor.json: 0\nhistorial: 0 (1 archivos)\nhistorial-anterior: 0 (1 archivos)\neventos: 0\nDirecci\u00f3n: 2\n');
    });
  });
});

test('apariciones en foto.json, monitor.json, historial y SSE: salida 1 y el conteo correcto por origen', async () => {
  await conEscenario({
    foto: { a: [`uno ${NOMBRE}`, { b: `${NOMBRE} y ${NOMBRE}` }] },
    monitor: { titulo: `de ${NOMBRE}` },
    historial: { [DIA_VIEJO]: { e: [`${NOMBRE}`, `${NOMBRE}`] }, [DIA_RECIENTE]: { e: [`${NOMBRE}`, `${NOMBRE}`] }, [DIA_ANTERIOR]: { e: ['ok', `${NOMBRE}`] } },
  }, async (d) => {
    await conServidor([PING, evento('foto', { z: [`${NOMBRE}`, `${NOMBRE}`, `${NOMBRE}x`, 'nada'] })], {}, async (puerto) => {
      const r = await correr({ args: [...base(d), '--puerto', String(puerto)] });
      assert.equal(r.codigo, 1, r.err);
      assert.equal(r.out, 'foto.json: 3\nmonitor.json: 1\nhistorial: 2 (1 archivos)\nhistorial-anterior: 3 (2 archivos)\neventos: 3\nDirecci\u00f3n: 0\n');
    });
  });
});

test('una sola aparicion en UN origen basta para salida 1 (monitor, historial o SSE por separado)', async () => {
  const casos = [
    ['monitor.json', { monitor: { t: NOMBRE } }, {}, 'foto.json: 0\nmonitor.json: 1\nhistorial: 0 (1 archivos)\nhistorial-anterior: 0 (1 archivos)\neventos: 0\n'],
    ['historial (dia mas reciente)', { historial: { [DIA_ANTERIOR]: {}, [DIA_RECIENTE]: [NOMBRE] } }, {}, 'foto.json: 0\nmonitor.json: 0\nhistorial: 1 (1 archivos)\nhistorial-anterior: 0 (1 archivos)\neventos: 0\n'],
    ['SSE', {}, { sse: true }, 'foto.json: 0\nmonitor.json: 0\nhistorial: 0 (1 archivos)\nhistorial-anterior: 0 (1 archivos)\neventos: 1\n'],
  ];
  for (const [origen, escenario, { sse = false }, esperado] of casos) {
    await conEscenario(escenario, async (d) => {
      await conServidor([evento('foto', { t: sse ? NOMBRE : 'limpio' })], {}, async (puerto) => {
        const r = await correr({ args: [...base(d), '--puerto', String(puerto)] });
        assert.equal(r.codigo, 1, origen);
        assert.ok(r.out.startsWith(esperado), `${origen}: ${r.out}`);
      });
    });
  }
});

for (const [titulo, variante] of [
  ['mayusculas', NOMBRE.toUpperCase()],
  ['tildes', 'Z\u00e9lt\u0072i\u00f3n'],
  ['ancho completo', [...NOMBRE].map((c) => String.fromCodePoint(c.codePointAt(0) - 'A'.codePointAt(0) + 'Ａ'.codePointAt(0))).join('')],
  ['cero-ancho', `${NOMBRE.slice(0, 3)}\u200B${NOMBRE.slice(3)}`],
  ['trozo dentro de otra palabra', `anti${NOMBRE}ero`],
  ['marca combinada', `${NOMBRE.slice(0, 3)}\u0301${NOMBRE.slice(3)}`],
]) {
  test(`variante «${titulo}» cuenta en foto, monitor, historial y SSE`, async () => {
    await conEscenario({ foto: { v: variante }, monitor: [variante], historial: { [DIA_RECIENTE]: { [variante]: 1 } } }, async (d) => {
      await conServidor([evento('foto', { v: variante })], {}, async (puerto) => {
        const r = await correr({ args: [...base(d), '--puerto', String(puerto)] });
        assert.equal(r.codigo, 1);
        assert.equal(r.out, 'foto.json: 1\nmonitor.json: 1\nhistorial: 1 (1 archivos)\nhistorial-anterior: 0 (0 archivos)\neventos: 1\nDirecci\u00f3n: 0\n');
      });
    });
  });
}

test('un nombre escrito con escape \\u dentro del JSON tambien cuenta (se mira el texto ya decodificado)', async () => {
  const escapado = [...NOMBRE].map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
  await conEscenario({ foto: `{"v":"${escapado}"}` }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 1);
    assert.match(r.out, /^foto\.json: 1\n/);
  });
});

test('en el historial solo se miran los .json (otros archivos no cuentan ni suman a k)', async () => {
  await conEscenario({ historial: { [DIA_RECIENTE]: {}, 'zzz.txt': NOMBRE, [`${DIA_RECIENTE}.tmp`]: NOMBRE } }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 0);
    assert.match(r.out, /historial: 0 \(1 archivos\)\nhistorial-anterior: 0 \(0 archivos\)\n/);
  });
});

test('un dia ANTERIOR con el nombre no cambia la salida (0): se informa aparte en «historial-anterior», con su numero', async () => {
  // El mas reciente se decide por NOMBRE de archivo, no por el orden de creacion ni por la fecha de modificacion:
  // el anterior se escribe al final (el mas nuevo en disco) y aun asi no cuenta en «historial».
  await conEscenario({ historial: { [DIA_RECIENTE]: {}, [DIA_VIEJO]: { e: [NOMBRE, NOMBRE] }, [DIA_ANTERIOR]: [NOMBRE] } }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 0, r.err);
    assert.equal(r.out, 'foto.json: 0\nmonitor.json: 0\nhistorial: 0 (1 archivos)\nhistorial-anterior: 3 (2 archivos)\nDirecci\u00f3n: 0\n');
  });
});

test('el dia mas reciente con el nombre da 1 aunque los anteriores esten limpios, y su conteo no se mezcla con el de los anteriores', async () => {
  await conEscenario({ historial: { [DIA_VIEJO]: {}, [DIA_RECIENTE]: [NOMBRE, NOMBRE], [DIA_ANTERIOR]: {} } }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 1);
    assert.match(r.out, /\nhistorial: 2 \(1 archivos\)\nhistorial-anterior: 0 \(2 archivos\)\n/);
  });
});

test('historial vacio (sin ningun .json): 0 y las dos lineas en cero', async () => {
  await conEscenario({ historial: {} }, async (d) => {
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 0, r.err);
    assert.equal(r.out, 'foto.json: 0\nmonitor.json: 0\nhistorial: 0 (0 archivos)\nhistorial-anterior: 0 (0 archivos)\nDirecci\u00f3n: 0\n');
  });
});

// ---- errores (salida 2): nunca llevan el valor ni un trozo de los archivos -----------------------

test('sin --nombre-dueno en el arreglo: 2 y mensaje fijo', async () => {
  await conEscenario({}, async (d) => {
    const r = await correr({ stdin: JSON.stringify(['/usr/bin/node', 'x.mjs', '--entrega', '/x']), args: base(d) });
    assert.equal(r.codigo, 2);
    assert.equal(r.out, '');
    assert.match(r.err, /^error: /);
  });
});

test('stdin que no es JSON valido (con el nombre dentro): 2 y el mensaje no trae el trozo', async () => {
  await conEscenario({}, async (d) => {
    for (const stdin of [`["--nombre-dueno", "${NOMBRE}"`, `${NOMBRE} no es json`, '', '   ']) {
      const r = await correr({ stdin, args: base(d) });
      assert.equal(r.codigo, 2, JSON.stringify(stdin));
      assert.equal(r.out, '');
    }
  });
});

test('stdin con JSON que no es un arreglo de textos: 2', async () => {
  await conEscenario({}, async (d) => {
    for (const stdin of ['{}', '"x"', '[1,2]', 'null', JSON.stringify(['--nombre-dueno', NOMBRE, 7])]) {
      const r = await correr({ stdin, args: base(d) });
      assert.equal(r.codigo, 2, stdin.replace(NOMBRE, '?'));
    }
  });
});

test('literal invalido (corto, con cifra, con espacio, prefijo del reemplazo, repetido): 2', async () => {
  await conEscenario({}, async (d) => {
    for (const literal of ['Zel', `${NOMBRE}1`, 'Zel trion', 'Dire', '']) {
      const r = await correr({ stdin: JSON.stringify(['--nombre-dueno', literal]), args: base(d) });
      assert.equal(r.codigo, 2, `literal ${literal.length} unidades`);
    }
    const doble = await correr({ stdin: JSON.stringify(['--nombre-dueno', NOMBRE, '--nombre-dueno', NOMBRE]), args: base(d) });
    assert.equal(doble.codigo, 2);
  });
});

test('archivo ausente: foto.json, monitor.json, la carpeta del historial: 2', async () => {
  for (const faltante of [{ foto: null }, { monitor: null }, { sinHistorial: true }]) {
    await conEscenario(faltante, async (d) => {
      const r = await correr({ args: base(d) });
      assert.equal(r.codigo, 2, JSON.stringify(Object.keys(faltante)));
      assert.equal(r.out, '');
    });
  }
});

test('archivo con JSON roto (que lleva el nombre): 2 y el mensaje no trae el trozo', async () => {
  for (const roto of [{ foto: `{"a": "${NOMBRE}` }, { monitor: `${NOMBRE}}` }, { historial: { [DIA_RECIENTE]: `[${NOMBRE}` } }, { historial: { [DIA_ANTERIOR]: `[${NOMBRE}`, [DIA_RECIENTE]: {} } }]) {
    await conEscenario(roto, async (d) => {
      const r = await correr({ args: base(d) });
      assert.equal(r.codigo, 2);
      assert.equal(r.out, '');
    });
  }
});

test('archivo ilegible (sin permiso de lectura): 2, nunca 0', async (t) => {
  if (process.getuid?.() === 0) { t.skip('root lee todo'); return; }
  await conEscenario({ foto: { a: 'limpio' } }, async (d) => {
    fs.chmodSync(path.join(d.entrega, 'foto.json'), 0);
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 2);
    assert.equal(r.out, '');
  });
});

test('un dia ANTERIOR ilegible (aunque no cuente en el codigo de salida) da 2: todo se debe poder leer', async (t) => {
  if (process.getuid?.() === 0) { t.skip('root lee todo'); return; }
  await conEscenario({}, async (d) => {
    fs.chmodSync(path.join(d.estado, 'historial', DIA_ANTERIOR), 0);
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 2);
    assert.equal(r.out, '');
  });
});

test('una entrada del historial que es una carpeta llamada .json o un enlace: 2 (no se cuenta de menos)', async () => {
  await conEscenario({}, async (d) => {
    fs.mkdirSync(path.join(d.estado, 'historial', 'sub.json'));
    const r = await correr({ args: base(d) });
    assert.equal(r.codigo, 2);
  });
});

test('SSE: puerto sin servidor, respuesta no 200, flujo que cierra sin foto, foto que no es JSON: 2', async () => {
  await conEscenario({}, async (d) => {
    const libre = await new Promise((ok) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
    assert.equal((await correr({ args: [...base(d), '--puerto', String(libre)] })).codigo, 2);
    await conServidor([], { cerrar: true }, async (puerto) => {
      assert.equal((await correr({ args: [...base(d), '--puerto', String(puerto)] })).codigo, 2);
    });
    await conServidor([PING, evento('delta', { x: 1 })], { cerrar: true }, async (puerto) => {
      assert.equal((await correr({ args: [...base(d), '--puerto', String(puerto)] })).codigo, 2);
    });
    await conServidor([`event: foto\nid: 1\ndata: ${NOMBRE} {\n\n`], { cerrar: true }, async (puerto) => {
      const r = await correr({ args: [...base(d), '--puerto', String(puerto)] });
      assert.equal(r.codigo, 2);
      assert.equal(r.out, '');
    });
  });
});

// ---- argumentos invalidos (64) -------------------------------------------------------------------

test('argumentos invalidos: 64, con mensaje fijo y sin eco de lo recibido', async () => {
  await conEscenario({}, async (d) => {
    const casos = [
      [],
      ['--entrega', d.entrega],
      ['--estado', d.estado],
      [...base(d), '--otra', 'x'],
      [...base(d), '--puerto'],
      [...base(d), '--puerto', 'abc'],
      [...base(d), '--puerto', '0'],
      [...base(d), '--puerto', '1.5'],
      [...base(d), '--puerto', String(MAX_PUERTO + 1)],
      [...base(d), '--entrega', d.entrega],
      [...base(d), '--nombre-dueno', 'Valor'],
      ['--entrega', '--estado', d.estado],
      [...base(d), 'suelto'],
    ];
    for (const args of casos) {
      const r = await correr({ args });
      assert.equal(r.codigo, 64, JSON.stringify(args.map((a) => (a === d.entrega || a === d.estado ? '<dir>' : a))));
      assert.equal(r.out, '');
      assert.match(r.err, /^uso: /);
      assert.ok(!r.err.includes('Valor') && !r.err.includes('suelto') && !r.err.includes('abc'), 'el mensaje repite un argumento');
    }
  });
});

test('--puerto en el borde (el maximo) es valido: llega a conectar y falla con 2 (nada escucha), no con 64', async () => {
  await conEscenario({}, async (d) => {
    const r = await correr({ args: [...base(d), '--puerto', String(MAX_PUERTO)] });
    assert.notEqual(r.codigo, 64);
  });
});

// ---- el valor no se guarda ni se pasa por otro lado ----------------------------------------------

test('el script no lee variables de entorno, no abre procesos ni escribe a disco (candado estatico del codigo)', () => {
  const fuente = fs.readFileSync(PROGRAMA, 'utf8');
  for (const prohibido of ['process.env', 'child_process', 'writeFile', 'appendFile', 'createWriteStream', 'mkdtemp', 'console.log(nombre', 'execSync', 'spawn']) {
    assert.ok(!fuente.includes(prohibido), `el script usa ${prohibido}`);
  }
  assert.ok(!lleva(fuente), 'el codigo del script lleva el nombre de la prueba');
});

test('el encabezado del script dice que --puerto solo sirve con el SSE sin login y que el historial cuenta solo el dia mas reciente', () => {
  const encabezado = fs.readFileSync(PROGRAMA, 'utf8').split('*/')[0];
  assert.match(encabezado, /--puerto[^\n]*--login no|--login no[^\n]*--puerto/);
  assert.match(encabezado, /historial-anterior/);
  assert.match(encabezado, /raiz mas corta|raiz MAS CORTA/i);
});

test('las carpetas revisadas quedan intactas (el script no escribe nada)', async () => {
  await conEscenario({ foto: { a: NOMBRE } }, async (d) => {
    const foto = () => fs.readdirSync(d.raiz, { recursive: true }).sort().map((r) => `${r}:${fs.statSync(path.join(d.raiz, r)).mtimeMs}`);
    const antes = foto();
    await correr({ args: base(d) });
    assert.deepEqual(foto(), antes);
  });
});
