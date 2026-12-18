/**
 * Hallazgos de seguridad del recolector (revision de cerebro-contenido): H1 objetivo de gh sin valores
 * de opciones, H2 prefijos con valor, H3 regex cuadratica, H4 lectura con tope, H5 detalle y pendiente
 * del estado, H8 id de MCP. Todos los valores sensibles son falsos y se arman al correr.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { clasificarLlamada, accionDeLlamada } from '../../recolector/integraciones.mjs';
import { leerLinea } from '../../recolector/transcripcion.mjs';
import { listarRecientes } from '../../recolector/fuente-sesiones.mjs';
import { estadoInicial, leerArchivos, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { unirEnviadoYRecibido } from '../../recolector/mensajes-sesion.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { TOPE_SESIONES_LOG_BYTES, MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { plantarClave } from './apoyo/clave.mjs';

const bash = (command) => ({ nombre: 'Bash', entrada: { command } });
const clasificar = (llamada, detalle = false) => clasificarLlamada(llamada, { detalle });
const FALSO = ['ZZ', 'falso', 'Q7'].join('');
const sinFalso = (valor) => assert.equal(JSON.stringify(valor).includes(FALSO), false, `el valor falso salio en ${JSON.stringify(valor)}`);

// ---------- H1 ----------

test('H1: gh api con -H, --header y --header= no deja el valor de la cabecera como objetivo', () => {
  const casos = [
    `gh api -H X-Auth:${FALSO} repos/o/r`,
    `gh api --header Authorization:${FALSO} repos/o/r`,
    `gh api --header=Authorization:${FALSO} repos/o/r`,
    `gh api repos/o/r -H X-Auth:${FALSO}`,
  ];
  for (const c of casos) {
    const r = clasificar(bash(c));
    assert.equal(r.objetivo, 'repos/o/r', c);
    sinFalso(r);
    sinFalso(accionDeLlamada(bash(c)));
  }
});

test('H1: gh api -X POST no deja el metodo como objetivo', () => {
  assert.equal(clasificar(bash('gh api -X POST repos/o/r/pulls')).objetivo, 'repos/o/r/pulls');
  assert.equal(clasificar(bash('gh api --method=PUT repos/o/r/x')).objetivo, 'repos/o/r/x');
  assert.equal(clasificar(bash(`gh api -X POST -f title=${FALSO} repos/o/r/pulls`)).objetivo, 'repos/o/r/pulls');
  sinFalso(clasificar(bash(`gh api -X POST -f title=${FALSO} repos/o/r/pulls`)));
});

test('H1: gh api solo da objetivo si el endpoint empieza por repos/, orgs/, user o search/ (forma estricta, sin barra inicial)', () => {
  for (const ok of ['repos/o/r', 'orgs/o/members', 'user', 'user/repos', 'search/issues']) {
    assert.equal(clasificar(bash(`gh api ${ok}`)).objetivo, ok, ok);
  }
  for (const mal of [`${FALSO}/x`, '/repos/o/r', 'graphql', 'gists', 'rate_limit']) {
    const r = clasificar(bash(`gh api ${mal}`));
    assert.equal(r.objetivo, null, mal);
    sinFalso(r);
  }
});

test('H1: gh repo view --branch <valor> no deja el valor como objetivo', () => {
  const r = clasificar(bash(`gh repo view --branch ${FALSO}/x`));
  assert.equal(r.objetivo, null);
  sinFalso(r);
  const r2 = clasificar(bash(`gh repo view --branch=${FALSO}/x o/r`));
  assert.equal(r2.objetivo, 'o/r');
  sinFalso(r2);
});

test('H1: gh pr view 3 --repo o/r da 3 y las opciones con valor consumen el suyo', () => {
  assert.equal(clasificar(bash('gh pr view 3 --repo o/r')).objetivo, '3');
  assert.equal(clasificar(bash('gh pr view --repo o/r 3')).objetivo, '3');
  assert.equal(clasificar(bash('gh pr view -R o/r 3')).objetivo, '3');
  assert.equal(clasificar(bash('gh pr view --json title 3')).objetivo, '3');
  assert.equal(clasificar(bash('gh issue comment --body 77 5')).objetivo, '5');
  assert.equal(clasificar(bash('gh issue comment --body=77 5')).objetivo, '5');
  for (const opcion of ['-b', '--title', '-l', '-a', '-m', '-L', '-s', '-q', '--jq', '-t', '--template', '-B', '--base', '--head', '-f', '-F']) {
    assert.equal(clasificar(bash(`gh pr list ${opcion} 99 4`)).objetivo, '4', opcion);
  }
});

// ---------- H2 ----------

test('H2: prefijos con valor no dejan el valor como ejecutable y la integracion envuelta se reconoce', () => {
  const casos = [
    `sudo -u ${FALSO} gh pr view 3`,
    `sudo -g ${FALSO} -u ${FALSO} gh pr view 3`,
    `timeout 30 gh pr view 3`,
    `timeout -s KILL 30 gh pr view 3`,
    `xargs -I ${FALSO} gh pr view 3`,
    `nice -n 10 gh pr view 3`,
    `env -u ${FALSO} A=${FALSO} gh pr view 3`,
  ];
  for (const c of casos) {
    const r = clasificar(bash(c));
    assert.equal(r?.para, 'github', c);
    assert.equal(accionDeLlamada(bash(c)), 'gh pr view · 3', c);
    sinFalso(r);
  }
  const ssh = clasificar(bash('nice -n 10 ssh -p 22 usuario@host-inventado.example.invalid'));
  assert.equal(ssh.para, 'vps');
  assert.equal(ssh.objetivo, 'host-inventado.example.invalid');
});

test('H2: una forma de prefijo no reconocida da solo el nombre del prefijo, nunca el token siguiente', () => {
  assert.equal(accionDeLlamada(bash(`sudo -u ${FALSO}`)), 'sudo');
  assert.equal(accionDeLlamada(bash(`xargs -I ${FALSO}`)), 'xargs');
  assert.equal(accionDeLlamada(bash(`timeout ${FALSO}`)), 'timeout');
  assert.equal(accionDeLlamada(bash(`nice -n ${FALSO}`)), 'nice');
  assert.equal(accionDeLlamada(bash(`sudo -u ${FALSO} ls -la`)), 'ls');
});

// ---------- H3 ----------

const lineaHostil = (bytes) => JSON.stringify({
  type: 'user', sessionId: 'sesion-inventada-0001', timestamp: '2027-01-15T14:00:00.000Z', message: { content: '<cross-session-message from-name="x">'.repeat(Math.ceil(bytes / 37)) },
});
const medir = (crudo) => {
  const t0 = process.hrtime.bigint();
  const r = leerLinea(crudo, Date.parse('2027-01-15T15:00:00Z'));
  return { r, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
};

test('H3: una linea hostil de 3 MB de aperturas sin cierre termina en menos de 1 s (se descarta por el tope de 1 MiB)', () => {
  const { r, ms } = medir(lineaHostil(3 * 1024 * 1024));
  assert.equal(r, null);
  assert.ok(ms < 1000, `tardo ${ms} ms`);
});

test('H3: una linea de 900 KB de aperturas sin cierre (bajo el tope de linea) tambien termina en menos de 1 s', () => {
  const { r, ms } = medir(lineaHostil(900 * 1024));
  assert.ok(r !== null);
  assert.ok(ms < 1000, `tardo ${ms} ms`);
});

test('H3: un mensaje entrante bien cerrado se sigue leyendo (con varias aperturas sueltas antes)', () => {
  const texto = `<cross-session-message>\nabierta sin cierre ` + '<cross-session-message from-name="Lider" from-session="sesion-inventada-0002">hola</cross-session-message> y otro <cross-session-message from-name="Dev">dos</cross-session-message>';
  const crudo = JSON.stringify({ type: 'user', sessionId: 'sesion-inventada-0001', timestamp: '2027-01-15T14:00:00.000Z', message: { content: texto } });
  const r = leerLinea(crudo, Date.parse('2027-01-15T15:00:00Z'));
  assert.ok(r.mensajes.length >= 2);
  assert.ok(r.mensajes.some((m) => m.texto === 'dos'));
});

// ---------- H4 ----------

test('H4: un archivo mayor que el tope se lee solo desde la cola y con el tope, y la siguiente lectura parte del byte guardado', async () => {
  await conTemporal(async (d) => {
    const ahora = Date.parse('2027-01-15T15:00:00Z');
    const ev = (id, ms) => JSON.stringify({ type: 'user', sessionId: id, timestamp: new Date(ms).toISOString() });
    const relleno = `${'x'.repeat(1023)}\n`.repeat(Math.ceil((TOPE_SESIONES_LOG_BYTES + 1024 * 1024) / 1024));
    const archivo = path.join(d, 't.jsonl');
    fs.writeFileSync(archivo, `${ev('sesion-vieja-0001', ahora - 1000)}\n${relleno}${ev('sesion-nueva-0001', ahora - 2000)}\n`);
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [archivo], ahoraMs: ahora });
    assert.ok(r.leidos <= TOPE_SESIONES_LOG_BYTES, `leyo ${r.leidos}`);
    assert.deepEqual(Object.keys(r.estado.sesiones), ['sesion-nueva-0001']);
    fs.appendFileSync(archivo, `${ev('sesion-otra-0001', ahora - 500)}\n`);
    const r2 = await leerArchivos({ estado: r.estado, archivos: [archivo], ahoraMs: ahora });
    assert.ok(r2.leidos < 200, `la segunda lectura leyo ${r2.leidos}`);
    assert.ok('sesion-otra-0001' in r2.estado.sesiones);
  });
});

// ---------- H5 ----------

const depsEn = (d, integracionDetalle) => dependenciasReales({ config: { estado: d, integracionDetalle }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
const llamadaConDetalle = (ms) => ({ ms, para: 'github', herramienta: 'gh pr view', objetivo: '3', detalle: `gh pr view 3 ${FALSO}` });
const estadoGuardado = () => ({ version: 3, archivos: {}, sesiones: {}, mensajes: [], llamadas: [llamadaConDetalle(2000), llamadaConDetalle(1000)], nombres: {} });

test('H5: un estado con detalle de una corrida en si, cargado con no, da detalle null (carga y guardado)', async () => {
  await conTemporal(async (d) => {
    plantarClave(d);
    fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify(estadoGuardado()));
    const cargado = await depsEn(d, false).leerEstadoSesiones();
    assert.equal(cargado.llamadas.length, 2);
    assert.ok(cargado.llamadas.every((l) => l.detalle === null));
    await depsEn(d, false).guardarSesiones(cargado);
    assert.equal(fs.readFileSync(path.join(d, 'sesiones.json'), 'utf8').includes(FALSO), false);
  });
});

test('H5: con si, el detalle guardado se conserva', async () => {
  await conTemporal(async (d) => {
    plantarClave(d);
    fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify(estadoGuardado()));
    const cargado = await depsEn(d, true).leerEstadoSesiones();
    assert.ok(cargado.llamadas.every((l) => l.detalle !== null));
  });
});

test('H5: el pendiente no se guarda: solo el desplazamiento para releerlo', async () => {
  await conTemporal(async (d) => {
    plantarClave(d);
    const parcial = Buffer.from(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","input":{"command":"gh pr view 3 ${FALSO}`);
    const estado = { ...estadoGuardado(), llamadas: [], archivos: { '/x/a.jsonl': { desplazamiento: 5000, pendiente: parcial } } };
    await depsEn(d, true).guardarSesiones(estado);
    const texto = fs.readFileSync(path.join(d, 'sesiones.json'), 'utf8');
    assert.equal(texto.includes(FALSO), false);
    assert.equal(texto.includes(parcial.toString('base64')), false);
    const cargado = await depsEn(d, true).leerEstadoSesiones();
    assert.equal(cargado.archivos['/x/a.jsonl'].desplazamiento, 5000 - parcial.length);
    assert.equal(cargado.archivos['/x/a.jsonl'].pendiente.length, 0);
  });
});

// ---------- H8 ----------

test('H8: en MCP, id y chat_id solo salen si son cortos con [A-Za-z0-9_-]; si no, null', () => {
  const mcp = (entrada) => clasificar({ nombre: 'mcp__telegram__send', entrada });
  assert.equal(mcp({ chat_id: 12345 }).objetivo, '12345');
  assert.equal(mcp({ chat_id: -100123 }).objetivo, '-100123');
  assert.equal(mcp({ id: 'abc_DEF-9' }).objetivo, 'abc_DEF-9');
  assert.equal(mcp({ id: `${FALSO}.${FALSO}@x` }).objetivo, null);
  assert.equal(mcp({ id: 'a'.repeat(25) }).objetivo, null);
  assert.equal(mcp({ chat_id: 'a'.repeat(25) }).objetivo, null);
  assert.equal(mcp({ id: `${FALSO}.${FALSO}@x`, fileId: 'doc-1' }).objetivo, 'doc-1');
  sinFalso(mcp({ id: `${FALSO}.${FALSO}@x` }));
});

// ---------- H1 (lista permitida): un falso por cada opcion con valor ----------

test('H1: el valor de CADA opcion de gh con valor no sale en ningun campo (separada, --x=v y -xv)', () => {
  const opciones = ['-H', '--header', '-X', '--method', '-f', '-F', '--field', '--raw-field', '-R', '--repo', '-b', '--body', '--branch', '-B', '--base',
    '--head', '--jq', '-q', '-t', '--template', '--title', '-l', '--label', '-a', '--assignee', '-m', '--milestone', '-L', '--limit', '-s', '--state',
    '-w', '--json', '--token', '-u', '--hostname', '--input', '--body-file', '--reviewer', '--search', '--cache', '--ref', '--workflow'];
  for (const o of opciones) {
    for (const comando of [
      `gh pr view ${o} ${FALSO}/x 3`, `gh pr view 3 ${o} ${FALSO}/x`, `gh repo view ${o} ${FALSO}/x`, `gh api ${o} ${FALSO} repos/o/r`,
      `gh issue edit ${o}=${FALSO}/x 5`, `gh api ${o}${FALSO} repos/o/r`,
    ]) {
      const r = clasificar(bash(comando));
      sinFalso(r);
      sinFalso(accionDeLlamada(bash(comando)));
    }
  }
  assert.equal(clasificar(bash('gh repo view -R o/r')).objetivo, null);
});

test('H1: ssh solo da el host; el valor de ninguna opcion ni el usuario salen', () => {
  const r = clasificar(bash(`ssh -i ${FALSO} -p 22 -o ProxyCommand=${FALSO} -l ${FALSO} ${FALSO}@host-inventado.example.invalid ls`));
  assert.equal(r.objetivo, 'host-inventado.example.invalid');
  sinFalso(r);
  sinFalso(accionDeLlamada(bash(`ssh -i ${FALSO} -J ${FALSO} host-inventado.example.invalid`)));
});

test('H1: en MCP solo salen las claves de la lista; el resto de la entrada no sale', () => {
  for (const nombre of ['mcp__telegram__send', 'mcp__claude_ai_Gmail__send', 'mcp__claude_ai_Google_Drive__read']) {
    const r = clasificar({ nombre, entrada: { token: FALSO, body: FALSO, text: FALSO, authorization: FALSO, query: FALSO, to: ['d@example.invalid'] } });
    sinFalso(r);
    assert.equal(r.objetivo, 'd@example.invalid');
  }
});

// ---------- M2 ----------

const sesionOk = (extra = {}) => ({ ms: 5000, accion: { ms: 5000, texto: 'hizo algo' }, carpeta: 'p1', tarea: null, titulo: null, ...extra });
const estadoJson = (extra = {}) => ({ version: 3, archivos: {}, sesiones: { 'sesion-inventada-0001': sesionOk() }, mensajes: [], llamadas: [], nombres: {}, ...extra });
const cargar = async (d, objeto, detalle = false) => {
  plantarClave(d);
  fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify(objeto));
  return depsEn(d, detalle).leerEstadoSesiones();
};

test('M2: un estado de otra version (o sin version) se descarta y se empieza de cero', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual({ ...(await cargar(d, estadoJson({ version: 999 }))).sesiones }, {});
    const { version, ...sinVersion } = estadoJson();
    assert.deepEqual({ ...(await cargar(d, sinVersion)).sesiones }, {});
    assert.equal(Object.keys((await cargar(d, estadoJson())).sesiones).length, 1);
  });
});

test('M2: un estado con la forma interna rota se descarta y no hace caer la corrida', async () => {
  await conTemporal(async (d) => {
    const rotos = [
      estadoJson({ sesiones: { x: sesionOk({ ms: 'no-es-numero' }) } }),
      estadoJson({ sesiones: { x: sesionOk({ accion: 'texto' }) } }),
      estadoJson({ sesiones: { x: sesionOk({ accion: { ms: 'a', texto: 1 } }) } }),
      estadoJson({ sesiones: { x: sesionOk({ tarea: 7 }) } }),
      estadoJson({ sesiones: { x: null } }),
      estadoJson({ mensajes: [{ ms: 'x', clave: '0123456789abcdef', prefijos: [], entrante: true, sesion: 's' }] }),
      estadoJson({ llamadas: [{ ms: 1, para: 5, herramienta: 'gh' }] }),
      estadoJson({ nombres: { a: 4 } }),
    ];
    for (const roto of rotos) {
      const cargado = await cargar(d, roto);
      assert.deepEqual({ ...cargado.sesiones }, {});
      assert.deepEqual(cargado.mensajes, []);
    }
  });
});

test('M2: una sesion guardada sin el campo tarea se carga y cuenta como actividad del rol', async () => {
  await conTemporal(async (d) => {
    const { tarea, ...sinTarea } = sesionOk();
    const cargado = await cargar(d, estadoJson({ sesiones: { 'sesion-inventada-0001': sinTarea } }));
    assert.equal(Object.keys(cargado.sesiones).length, 1);
    const c = contenidoDe(cargado, { roles: new Map([['sesion-inventada-0001', 'lider']]), ahoraMs: 5000 + 1 });
    assert.equal(c.actividad.lider, 5000);
  });
});

test('M2: lo que se guarda lleva version y se vuelve a cargar igual', async () => {
  await conTemporal(async (d) => {
    plantarClave(d);
    await depsEn(d, false).guardarSesiones({ ...estadoInicial(), sesiones: { 'sesion-inventada-0001': sesionOk() } });
    assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'sesiones.json'), 'utf8')).version, 3);
    assert.equal(Object.keys((await depsEn(d, false).leerEstadoSesiones()).sesiones).length, 1);
  });
});

// ---------- M3 ----------

test('M3: listarRecientes toma *.jsonl de primer nivel dentro de la ventana, los mas recientes primero, con maximo', async () => {
  await conTemporal(async (d) => {
    const ahora = Date.parse('2027-01-15T15:00:00Z');
    const poner = (carpeta, nombre, edadMin) => {
      fs.mkdirSync(path.join(d, carpeta, 'sub'), { recursive: true });
      const a = path.join(d, carpeta, nombre);
      fs.writeFileSync(a, '{}\n');
      const t = new Date(ahora - edadMin * MINUTO_MS);
      fs.utimesSync(a, t, t);
      return a;
    };
    const a = poner('p1', 'a.jsonl', 5);
    const b = poner('p1', 'b.jsonl', 1);
    poner('p2', 'viejo.jsonl', 60 * 30);
    poner('p2', 'x.txt', 1);
    fs.writeFileSync(path.join(d, 'p1', 'sub', 'hondo.jsonl'), '{}\n');
    const ventanaMs = 24 * 60 * MINUTO_MS;
    assert.deepEqual(await listarRecientes({ proyectos: d, ahoraMs: ahora, ventanaMs, maximoArchivos: 10 }), [b, a]);
    assert.deepEqual(await listarRecientes({ proyectos: d, ahoraMs: ahora, ventanaMs, maximoArchivos: 1 }), [b]);
    assert.equal(await listarRecientes({ proyectos: path.join(d, 'no-existe'), ahoraMs: ahora, ventanaMs, maximoArchivos: 1 }), null);
    assert.equal(await listarRecientes({ proyectos: 'relativa', ahoraMs: ahora, ventanaMs, maximoArchivos: 1 }), null);
  });
});

// ---------- B3 ----------

test('B3: un mensaje enviado a un rol se empareja con la entrante de ESE receptor aunque llegue primero la de otro', () => {
  const resolver = (id) => ({ rol: { sa: 'lider', ra: 'fabrica_pi', rb: 'lider' }[id] ?? null });
  const mensajes = [
    { sesion: 'sa', entrante: false, ms: 1000, texto: 'ok', para: 'lider', resumen: null },
    { sesion: 'ra', entrante: true, ms: 1000, texto: 'ok', de: null },
    { sesion: 'rb', entrante: true, ms: 1000, texto: 'ok', de: null },
  ];
  const eventos = unirEnviadoYRecibido(mensajes, resolver);
  assert.equal(eventos.length, 2, 'uno emparejado y la entrante del otro receptor suelta');
  assert.deepEqual(eventos.map((e) => e.para).sort(), ['fabrica_pi', 'lider']);
});

test('B3: entre varios candidatos toma el de menor diferencia de hora', () => {
  const resolver = () => ({ rol: 'lider' });
  const mensajes = [
    { sesion: 's1', entrante: false, ms: 10000, texto: 'hola', para: 'lider', resumen: null },
    { sesion: 's2', entrante: true, ms: 40000, texto: 'hola', de: null },
    { sesion: 's3', entrante: true, ms: 10000 + 500, texto: 'hola', de: null },
  ];
  const eventos = unirEnviadoYRecibido(mensajes, resolver);
  assert.equal(eventos.length, 2);
  assert.equal(eventos.find((e) => e.ms === 40000).de, null);
  assert.equal(eventos.find((e) => e.ms === 10000).para, 'lider');
});

// ---------- B5 ----------

const evB5 = (id, ms, texto) => JSON.stringify({ type: 'assistant', sessionId: id, timestamp: new Date(ms).toISOString(), message: { content: [{ type: 'text', text: texto }] } });
const AHORA_B5 = Date.parse('2027-01-15T15:00:00Z');

test('B5: un archivo reescrito con el mismo tamano se relee entero', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'r.jsonl');
    fs.writeFileSync(archivo, `${evB5('sesion-inventada-0001', AHORA_B5 - 5000, 'AAAA')}\n`);
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [archivo], ahoraMs: AHORA_B5 });
    assert.equal(r1.estado.sesiones['sesion-inventada-0001'].accion.texto, 'AAAA');
    assert.ok(Number.isFinite(r1.estado.archivos[archivo].mtimeMs) && r1.estado.archivos[archivo].ino > 0);
    fs.writeFileSync(archivo, `${evB5('sesion-inventada-0001', AHORA_B5 - 1000, 'BBBB')}\n`);
    const t = new Date(Date.now() + 5000);
    fs.utimesSync(archivo, t, t);
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [archivo], ahoraMs: AHORA_B5 });
    assert.equal(r2.estado.sesiones['sesion-inventada-0001'].accion.texto, 'BBBB');
  });
});

test('B5: un archivo reemplazado por otro (otro inodo) y mayor se relee desde cero', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'r.jsonl');
    fs.writeFileSync(archivo, `${evB5('sesion-inventada-0001', AHORA_B5 - 5000, 'AAAA')}\n`);
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [archivo], ahoraMs: AHORA_B5 });
    const nuevo = path.join(d, 'nuevo.tmp');
    fs.writeFileSync(nuevo, `${evB5('sesion-inventada-0002', AHORA_B5 - 4000, 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC')}\n${evB5('sesion-inventada-0001', AHORA_B5 - 1000, 'DDDD')}\n`);
    fs.renameSync(nuevo, archivo);
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [archivo], ahoraMs: AHORA_B5 });
    assert.equal(r2.estado.sesiones['sesion-inventada-0002'].accion.texto, 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC');
    assert.equal(r2.estado.sesiones['sesion-inventada-0001'].accion.texto, 'DDDD');
  });
});

test('B5: los avisos van por stderr con texto fijo, sin rutas ni contenido', async () => {
  await conTemporal(async (d) => {
    const escrito = [];
    const original = process.stderr.write;
    process.stderr.write = (t) => { escrito.push(String(t)); return true; };
    try {
      const falta = path.join(d, `${FALSO}.jsonl`);
      const r = await leerArchivos({ estado: estadoInicial(), archivos: [falta], ahoraMs: AHORA_B5 });
      assert.equal(r.fallidas, 1);
      fs.closeSync(fs.openSync(path.join(d, 'sesiones.json'), 'w'));
      fs.truncateSync(path.join(d, 'sesiones.json'), 65 * 1024 * 1024);
      await depsEn(d, false).leerEstadoSesiones();
    } finally {
      process.stderr.write = original;
    }
    const todo = escrito.join('');
    assert.equal(escrito.length, 2, todo);
    assert.equal(todo.includes(FALSO), false);
    assert.equal(todo.includes(d), false);
  });
});

// ---------- primer token de Bash: lista permitida ----------

test('Bash: un primer token que no esta en la lista de comandos conocidos da solo "Bash" y el valor no sale', () => {
  const llave = ['sk', '-', FALSO, 'abcdef1234567890'].join('');
  for (const comando of [`${llave} --flag`, `./${llave} arg`, `/x/y/${llave} arg`, `sudo -u zz ${llave}`, `FOO=1 ${llave}`]) {
    assert.equal(accionDeLlamada(bash(comando)), 'Bash', comando);
    sinFalso(clasificar(bash(comando)));
  }
});

test('Bash: los comandos conocidos siguen igual, tambien por ruta', () => {
  assert.equal(accionDeLlamada(bash('git status')), 'git status');
  assert.equal(accionDeLlamada(bash('/usr/bin/git status')), 'git status');
  assert.equal(accionDeLlamada(bash('ls -la')), 'ls');
  assert.equal(accionDeLlamada(bash('./gh-no-es')), 'Bash');
  assert.equal(accionDeLlamada(bash('sudo -u zz ls')), 'ls');
  assert.equal(accionDeLlamada(bash('timeout 5')), 'timeout');
});
