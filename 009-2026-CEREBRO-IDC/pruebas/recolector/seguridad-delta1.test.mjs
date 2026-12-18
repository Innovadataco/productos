/**
 * Segunda ronda de seguridad del recolector (delta b29f02df): N1 primer token de Bash y rama de telegram,
 * N2 formas estrictas (endpoint de gh api, owner/repo, host de ssh, MCP), N3 union de mensajes lineal,
 * N4 detalle fuera del disco con `no`, N5 llamadas sin duplicar al releer. Todo valor con forma de llave
 * es falso y se arma al correr.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { clasificarLlamada, accionDeLlamada } from '../../recolector/integraciones.mjs';
import { estadoInicial, leerArchivos, unirMensajes } from '../../recolector/sesiones-incremental.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { asistente, herramienta } from './apoyo/transcripcion.mjs';
import { plantarClave } from './apoyo/clave.mjs';

const AHORA_BASE = Date.parse('2026-12-17T15:20:00Z');
const K = ['gh', 'p_', 'ZZ9Q'.repeat(9)].join('');
const K2 = ['sk', '-', 'ZZ9Q'.repeat(9)].join('');
const bash = (command) => ({ nombre: 'Bash', entrada: { command } });
const clasificar = (llamada) => clasificarLlamada(llamada, { detalle: false });
const sinK = (valor, nota) => assert.equal(JSON.stringify(valor).includes('ZZ9Q'), false, `salio el falso: ${nota} -> ${JSON.stringify(valor)}`);
const objetivoDe = (cmd) => clasificar(bash(cmd))?.objetivo;

// ---------- N1 ----------

test('N1: el primer token de un comando fuera de la lista permitida no sale (todas las formas)', () => {
  const casos = [`${K} arg`, `./${K} x`, `A=${K} ${K2} x`, `"${K}" x`, `\`${K}\` x`, `command -v ${K}`, `npx ${K}`, `npx -y ${K} gh`, `telegram-${K}`, `$(${K})`, `sudo ${K} x`];
  for (const c of casos) {
    sinK(accionDeLlamada(bash(c)), c);
    sinK(clasificar(bash(c)), c);
  }
});

test('N1: un comando desconocido da Bash y npx da npx, sin el paquete', () => {
  assert.equal(accionDeLlamada(bash(`${K} arg`)), 'Bash');
  assert.equal(accionDeLlamada(bash(`./${K} x`)), 'Bash');
  assert.equal(accionDeLlamada(bash(`npx ${K}`)), 'npx');
  assert.equal(accionDeLlamada(bash(`npx -y ${K} gh`)), 'npx');
  assert.equal(accionDeLlamada(bash('ls -la')), 'ls');
});

test('N1: telegram solo con nombres exactos de la lista o curl hacia api.telegram.org; otro nombre con telegram es Bash', () => {
  assert.deepEqual(clasificar(bash('telegram-send hola')), { para: 'telegram', herramienta: 'telegram', objetivo: null, detalle: null });
  assert.equal(clasificar(bash(`curl -s https://api.telegram.org/bot${K2}/sendMessage`)).herramienta, 'curl');
  assert.equal(clasificar(bash(`telegram-${K}`)), null);
  assert.equal(accionDeLlamada(bash(`telegram-${K} x`)), 'Bash');
  assert.equal(clasificar(bash('mi-telegram-raro x')), null);
  assert.equal(clasificar(bash(`curl https://ejemplo.example.invalid/?u=api.telegram.org/${K}`)), null);
});

test('N1b: la herramienta de telegram es el literal telegram; el nombre del ejecutable nunca sale', () => {
  for (const nombre of ['telegram-send', 'telegram-cli']) {
    assert.equal(clasificar(bash(`${nombre} hola`)).herramienta, 'telegram', nombre);
    assert.equal(accionDeLlamada(bash(`${nombre} hola`)), 'telegram', nombre);
  }
  assert.equal(clasificar(bash(`telegram-send ${K}`)).herramienta, 'telegram');
  sinK(clasificar(bash(`telegram-send ${K}`)), 'telegram-send');
});

test('N2: el subcomando de git, npm y similares solo sale si esta en su lista cerrada; si no, solo el comando', () => {
  const accion = (c) => accionDeLlamada(bash(c));
  for (const s of ['status', 'diff', 'log', 'add', 'commit', 'push', 'pull', 'fetch', 'checkout', 'switch', 'branch', 'merge', 'rebase', 'show', 'stash', 'worktree', 'tag', 'remote', 'reset', 'restore', 'clone', 'init', 'rev-parse', 'ls-files', 'grep', 'blame', 'config']) {
    assert.equal(accion(`git ${s} x`), `git ${s}`, s);
  }
  assert.equal(accion(`git ${K}`), 'git');
  assert.equal(accion(`git x${K.toLowerCase()}`), 'git');
  assert.equal(accion('git zzz'), 'git');
  for (const s of ['run', 'test', 'ci', 'install']) assert.equal(accion(`npm ${s} x`), `npm ${s}`, s);
  assert.equal(accion(`npm ${K}`), 'npm');
  assert.equal(accion(`node ${K}`), 'node');
  assert.equal(accion(`make ${K}`), 'make');
  assert.equal(accion(`docker ${K}`), 'docker');
});

// ---------- N2 ----------

test('N2: el endpoint de gh api solo sale con la forma estricta; los casos del informe dan null', () => {
  const malos = [`repos/${K}`, `/${K}`, `users/${K}`, `repos/o/r:${K}`, '{}', `orgs/${K}`, 'repos/o', 'repos/o/r/a/b/c/d/e/f', 'repos/o/r:x', 'user#x', 'search/', 'search/a/b', 'repos/o/r/{x}', `repos/${'a'.repeat(40)}/r`, `repos/o/r/${'a'.repeat(41)}`];
  for (const e of malos) {
    const r = objetivoDe(`gh api ${e}`);
    assert.equal(r, null, e);
  }
});

test('N2: los endpoints validos siguen saliendo', () => {
  for (const e of ['repos/o/r/pulls/12', 'repos/org-1/repo.x_y/issues', 'orgs/org-1/repos', 'user', 'user/repos', 'search/issues', 'repos/{owner}/{repo}/pulls', 'repos/:owner/:repo/pulls']) {
    assert.equal(objetivoDe(`gh api ${e}`), e, e);
  }
  assert.equal(objetivoDe('gh api repos/o/r/pulls?state=open'), 'repos/o/r/pulls');
});

test('N2: owner y repo de gh repo solo con su forma; K/K2 da null', () => {
  assert.equal(objetivoDe(`gh repo view ${K}/${K2}`), null);
  assert.equal(objetivoDe(`gh repo view ${K}/x`), null);
  assert.equal(objetivoDe('gh repo view o/r.x_y'), 'o/r.x_y');
  assert.equal(objetivoDe('gh repo view org-1/repo'), 'org-1/repo');
  assert.equal(objetivoDe(`gh repo view o_x/r`), null);
});

test('N2: el host de ssh solo sale con forma de dominio, IPv4 o alias corto', () => {
  assert.equal(objetivoDe(`ssh ${K}`), null);
  assert.equal(objetivoDe('ssh host-corto ls'), 'host-corto');
  assert.equal(objetivoDe(`ssh u@${K}.example.invalid`), null);
  assert.equal(objetivoDe('ssh srv.example.invalid'), 'srv.example.invalid');
  assert.equal(objetivoDe('ssh -p 22 admin@srv.example.invalid ls'), 'srv.example.invalid');
  assert.equal(objetivoDe('ssh 192.0.2.10'), '192.0.2.10');
  assert.equal(objetivoDe('ssh 999.1'), null);
  assert.equal(objetivoDe('ssh a.b1'), null);
});

test('N2: en MCP los destinatarios y los ids largos o raros dan null; los validos salen', () => {
  const mcp = (entrada) => clasificar({ nombre: 'mcp__gmail__send', entrada });
  for (const clave of ['to', 'recipient', 'destinatario']) {
    assert.equal(mcp({ [clave]: K }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: `${'a'.repeat(70)}@example.invalid` }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: 'd@example.invalid' }).objetivo, 'd@example.invalid', clave);
    assert.equal(mcp({ [clave]: 'lider' }).objetivo, 'lider', clave);
    assert.equal(mcp({ [clave]: [K] }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: ['d@example.invalid', K] }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: ['d@example.invalid', 'e@example.invalid'] }).objetivo, 'd@example.invalid', clave);
  }
  for (const clave of ['fileId', 'file_id', 'documentId', 'document_id', 'spreadsheetId', 'spreadsheet_id', 'eventId', 'event_id', 'messageId', 'message_id', 'threadId', 'thread_id']) {
    assert.equal(mcp({ [clave]: K }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: 'x'.repeat(25) }).objetivo, null, clave);
    assert.equal(mcp({ [clave]: 'ID-inv_123' }).objetivo, 'ID-inv_123', clave);
    assert.equal(mcp({ [clave]: ['a1', K] }).objetivo, null, clave);
    sinK(mcp({ [clave]: [K] }), clave);
  }
});

// ---------- N3 ----------

test('N3: unirMensajes une doce mil mensajes unicos en menos de cien milisegundos y sigue sin duplicar', () => {
  const ahora = AHORA_BASE;
  const msg = (i) => ({ sesion: 's', entrante: true, ms: ahora - (i % 600) * 1000, texto: `m${i}` });
  const nuevos = Array.from({ length: 12 * 10 ** 3 }, (_, i) => msg(i));
  const t0 = performance.now();
  const lista = unirMensajes([], nuevos, 0);
  const ms = performance.now() - t0;
  assert.ok(ms < 100, `tardo ${ms} ms`);
  assert.equal(lista.length, 500);
  const doble = unirMensajes(lista, lista.map((m) => ({ ...m })), 0);
  assert.equal(doble.length, 500);
  assert.equal(unirMensajes([msg(1)], [msg(1), msg(2)], 0).length, 2);
});

// ---------- N4 ----------

const depsEn = (d, integracionDetalle) => dependenciasReales({ config: { estado: d, integracionDetalle }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
const guardado = () => ({
  version: 3, archivos: {}, sesiones: {}, mensajes: [], nombres: {},
  llamadas: [{ ms: 2000, para: 'github', herramienta: 'gh pr view', objetivo: '3', detalle: `gh pr view 3 ${K}` }],
});

test('N4: con no, cargar un estado con detalle reescribe sesiones.json sin detalle antes de seguir la corrida', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.json');
    plantarClave(d);
    fs.writeFileSync(archivo, JSON.stringify(guardado()), { mode: 0o600 });
    const cargado = await depsEn(d, false).leerEstadoSesiones();
    assert.equal(cargado.llamadas[0].detalle, null);
    const disco = fs.readFileSync(archivo, 'utf8');
    assert.equal(disco.includes('ZZ9Q'), false);
    assert.equal(JSON.parse(disco).llamadas[0].detalle, null);
    assert.equal(JSON.parse(disco).llamadas[0].objetivo, '3');
    assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(d).sort(), ['clave-union', 'sesiones.json']);
  });
});

test('N4: con si el disco no cambia, y con no sin detalle guardado tampoco se reescribe', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.json');
    const texto = JSON.stringify(guardado());
    plantarClave(d);
    fs.writeFileSync(archivo, texto, { mode: 0o600 });
    await depsEn(d, true).leerEstadoSesiones();
    assert.equal(fs.readFileSync(archivo, 'utf8'), texto);
    const sin = JSON.stringify({ ...guardado(), llamadas: [] });
    fs.writeFileSync(archivo, `${sin}\n`, { mode: 0o600 });
    await depsEn(d, false).leerEstadoSesiones();
    assert.equal(fs.readFileSync(archivo, 'utf8'), `${sin}\n`);
  });
});

// ---------- N5 ----------

test('N5: al releer desde 0 un archivo reescrito (mismo tamano, otro mtime) las llamadas no se duplican', async () => {
  await conTemporal(async (d) => {
    const ahora = AHORA_BASE;
    const archivo = path.join(d, 't.jsonl');
    const linea = asistente('s-uno', ahora - MINUTO_MS, [herramienta('Bash', { command: 'gh pr view 5' })]);
    fs.writeFileSync(archivo, `${linea}\n`);
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [archivo], ahoraMs: ahora });
    assert.equal(r1.estado.llamadas.length, 1);
    const f = new Date(ahora - MINUTO_MS / 2);
    fs.utimesSync(archivo, f, f);
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [archivo], ahoraMs: ahora });
    assert.equal(r2.leidos > 0, true, 'debio releer desde 0');
    assert.equal(r2.estado.llamadas.length, 1);
  });
});

test('N5: dos llamadas iguales en la misma linea se conservan en la primera lectura', async () => {
  await conTemporal(async (d) => {
    const ahora = AHORA_BASE;
    const archivo = path.join(d, 't.jsonl');
    const b = herramienta('Bash', { command: 'gh pr view 5' });
    fs.writeFileSync(archivo, `${asistente('s-uno', ahora - MINUTO_MS, [b, b])}\n`);
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [archivo], ahoraMs: ahora });
    assert.equal(r.estado.llamadas.length, 2);
  });
});

// ---------- M-1: alias de ssh ----------

test('M-1: alias legítimos de ssh salen: «ssh vps», «ssh admin@srv» y «ssh srv-1 ls»', () => {
  assert.equal(objetivoDe('ssh vps'), 'vps');
  assert.equal(objetivoDe('ssh admin@srv'), 'srv');
  assert.equal(objetivoDe('ssh srv-1 ls'), 'srv-1');
});

test('M-1: un valor falso de 25 caracteres con la forma del alias NO sale', () => {
  const largo = `a${'z9q'.repeat(8)}`;
  assert.equal(largo.length, 25);
  assert.equal(objetivoDe(`ssh ${largo}`), null);
  assert.equal(objetivoDe(`ssh u@${largo} ls`), null);
});

test('M-1: límite declarado: un valor de 24 caracteres hexadecimales que empieza por letra SÍ sale', () => {
  const hex = `a${'f09'.repeat(7)}b0`.slice(0, 24);
  assert.equal(hex.length, 24);
  assert.match(hex, /^[a-f][a-f0-9]{23}$/);
  assert.equal(objetivoDe(`ssh ${hex}`), hex);
});

test('M-1: no salen alias con mayúsculas, guion bajo, cifra inicial ni vacío', () => {
  for (const malo of ['Srv', 'srv_1', '1srv', '-srv', 'sr$v']) assert.equal(objetivoDe(`ssh ${malo}`), null, malo);
});
