import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearGit, SUBCOMANDOS, TIEMPO_MAXIMO_MS } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';
import { escribirEjecutable } from './apoyo/falsos.mjs';
import { instantanea } from './apoyo/instantanea.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const T0 = 1_800_000_000_000;

/** Espia que registra las llamadas y responde `{stdout}`. */
function espia(respuesta = { stdout: '' }) {
  const llamadas = [];
  const ejecutar = async (archivo, args, opciones) => {
    llamadas.push({ archivo, args, opciones });
    if (respuesta instanceof Error) throw respuesta;
    return respuesta;
  };
  return { ejecutar, llamadas };
}

test('git: la lista cerrada de subcomandos es exactamente blame, log, ls-tree, show, rev-parse, rev-list y status', () => {
  assert.deepEqual([...SUBCOMANDOS].sort(), ['blame', 'log', 'ls-tree', 'rev-list', 'rev-parse', 'show', 'status']);
});

test('git: arma el comando con --no-optional-locks primero, fsmonitor apagado, sin shell, con tope y tiempo', async () => {
  const { ejecutar, llamadas } = espia({ stdout: 'salida\n' });
  const git = crearGit({ ejecutar });
  const r = await git('/tmp/repo-inventado', ['log', '-1', '--format=%ct']);
  assert.deepEqual({ ...r }, { ok: true, valor: 'salida\n' });
  assert.equal(llamadas.length, 1);
  const { archivo, args, opciones } = llamadas[0];
  assert.equal(archivo, 'git');
  assert.deepEqual(args.slice(0, 7), ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', 'log', '-1']);
  assert.equal(args[0], '--no-optional-locks');
  assert.equal(opciones.cwd, '/tmp/repo-inventado');
  assert.ok(!opciones.shell);
  assert.equal(opciones.env.GIT_OPTIONAL_LOCKS, '0');
  assert.equal(opciones.env.GIT_TERMINAL_PROMPT, '0');
  assert.ok(opciones.timeout > 0 && opciones.timeout <= MINUTO_MS);
  assert.ok(opciones.maxBuffer > 0);
});

test('git: el entorno no hereda variables GIT_ de la sesion (GIT_DIR, GIT_INDEX_FILE, etc.)', async () => {
  const { ejecutar, llamadas } = espia();
  const previo = { ...process.env };
  process.env.GIT_DIR = '/tmp/otro';
  process.env.GIT_INDEX_FILE = '/tmp/otro-index';
  try {
    await crearGit({ ejecutar })('/tmp/r', ['status', '--porcelain']);
  } finally {
    for (const k of ['GIT_DIR', 'GIT_INDEX_FILE']) { if (previo[k] === undefined) delete process.env[k]; else process.env[k] = previo[k]; }
  }
  const claves = Object.keys(llamadas[0].opciones.env);
  assert.equal(claves.includes('GIT_DIR'), false);
  assert.equal(claves.includes('GIT_INDEX_FILE'), false);
});

test('git: rechaza sin ejecutar todo subcomando fuera de la lista (fetch, pull, push, gc, commit...)', async () => {
  const { ejecutar, llamadas } = espia();
  const git = crearGit({ ejecutar });
  const prohibidos = ['fetch', 'pull', 'push', 'gc', 'commit', 'checkout', 'add', 'config', 'reset', 'clean', 'stash', 'restore', 'remote', 'update-ref', 'cat-file', 'worktree', 'prune', 'repack', 'maintenance', 'Log', 'log ', '--version', '-c', '', '-C'];
  for (const sub of prohibidos) {
    const r = await git('/tmp/r', [sub]);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'RECHAZADO' }, sub);
  }
  assert.equal(llamadas.length, 0);
});

test('git: rechaza argumentos mal formados y opciones que escriben o ejecutan', async () => {
  const { ejecutar, llamadas } = espia();
  const git = crearGit({ ejecutar });
  const malos = [
    [], undefined, null, 'log', [5], ['log', 7], ['log', 'a\0b'],
    ['log', '--output=/tmp/x'], ['show', '--output', '/tmp/x'], ['log', '--ext-diff'], ['show', '--textconv'],
    ['log', '--exec-path=/tmp'], ['status', '--git-dir=/tmp/x'], ['log', '--work-tree=/tmp/x'],
  ];
  for (const args of malos) {
    const r = await git('/tmp/r', args);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'RECHAZADO' }, JSON.stringify(args));
  }
  assert.equal(llamadas.length, 0);
});

test('git: rechaza una carpeta que no sea ruta absoluta', async () => {
  const { ejecutar, llamadas } = espia();
  const git = crearGit({ ejecutar });
  for (const repo of ['', 'relativa/repo', undefined, null, 5, '/tmp/a\0b']) {
    assert.deepEqual({ ...(await git(repo, ['log'])) }, { ok: false, codigo: 'RECHAZADO' });
  }
  assert.equal(llamadas.length, 0);
});

test('git: resultado congelado y la salida de error no se filtra', async () => {
  const falla = Object.assign(new Error('fatal: secreto-abc en /ruta/real'), { code: 128 });
  const { ejecutar } = espia(falla);
  const r = await crearGit({ ejecutar })('/tmp/r', ['log']);
  assert.ok(Object.isFrozen(r));
  assert.deepEqual({ ...r }, { ok: false, codigo: 'SALIDA' });
  assert.equal(JSON.stringify(r).includes('secreto'), false);
});

test('git: un fallo al lanzar o un tiempo vencido es EJECUCION', async () => {
  for (const err of [Object.assign(new Error('x'), { code: 'ENOENT' }), Object.assign(new Error('x'), { killed: true, code: null, signal: 'SIGTERM' }), Object.assign(new Error('x'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })]) {
    const { ejecutar } = espia(err);
    assert.deepEqual({ ...(await crearGit({ ejecutar })('/tmp/r', ['log'])) }, { ok: false, codigo: 'EJECUCION' });
  }
});

test('git: un proceso lento se corta por tiempo (git falso que duerme)', async () => {
  await conTemporal(async (d) => {
    const falso = path.join(d, 'git-falso');
    await escribirEjecutable(falso, '#!/bin/sh\nexec sleep 5\n');
    const t = Date.now();
    const r = await crearGit({ binario: falso, timeoutMs: 150 })(d, ['log']);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'EJECUCION' });
    assert.ok(Date.now() - t < TIEMPO_MAXIMO_MS);
  });
});

test('git: una salida mayor que el tope es EJECUCION', async () => {
  await conTemporal(async (d) => {
    const falso = path.join(d, 'git-falso');
    await escribirEjecutable(falso, '#!/bin/sh\nhead -c 5000 /dev/zero | tr "\\0" a\n');
    const r = await crearGit({ binario: falso, maxBuffer: 100 })(d, ['log']);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'EJECUCION' });
  });
});

test('git: con git real, los cinco subcomandos funcionan y un error de git es SALIDA', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'r'));
    const sha = confirmar(repo, { archivos: { 'a.txt': 'uno\n' }, mensaje: 'inicial', ms: T0 });
    const git = crearGit({ entorno: entorno(T0) });
    assert.equal((await git(repo, ['rev-parse', 'HEAD'])).valor.trim(), sha);
    assert.equal((await git(repo, ['rev-list', '--count', 'HEAD'])).valor.trim(), '1');
    assert.equal((await git(repo, ['log', '-1', '--format=%ct'])).valor.trim(), String(T0 / 1000));
    assert.equal((await git(repo, ['show', `${sha}:a.txt`])).valor, 'uno\n');
    assert.equal((await git(repo, ['status', '--porcelain'])).valor, '');
    assert.deepEqual({ ...(await git(repo, ['show', `${sha}:no-existe.txt`])) }, { ok: false, codigo: 'SALIDA' });
  });
});

/** Repo con el indice "sucio" en sus marcas de tiempo: un `git status` normal lo reescribe. */
function repoConIndiceViejo(d) {
  const repo = crearRepo(path.join(d, 'r'));
  confirmar(repo, { archivos: { 'a.txt': 'uno\n', 'b/c.txt': 'dos\n' }, mensaje: 'inicial', ms: T0 });
  confirmar(repo, { archivos: { 'b/d.txt': 'tres\n' }, mensaje: 'segundo', ms: T0 + 1000 });
  const futuro = new Date(T0 + 5000);
  fs.utimesSync(path.join(repo, 'a.txt'), futuro, futuro);
  return repo;
}

test('git (criterio 7): ni un byte ni un mtime de .git cambian, y no queda ningun .lock', async () => {
  await conTemporal(async (d) => {
    const repo = repoConIndiceViejo(d);
    const antes = instantanea(path.join(repo, '.git'));
    const git = crearGit({ entorno: entorno(T0) });
    await git(repo, ['status', '--porcelain']);
    await git(repo, ['rev-parse', 'HEAD']);
    await git(repo, ['rev-list', '--count', 'HEAD']);
    await git(repo, ['log', '--first-parent', '--format=%H %ct']);
    await git(repo, ['show', 'HEAD:a.txt']);
    const despues = instantanea(path.join(repo, '.git'));
    assert.deepEqual(despues, antes);
    assert.equal(Object.keys(despues).some((k) => k.endsWith('.lock')), false);
  });
});

test('git (criterio 7, mutacion): un git status sin las banderas SI cambia .git, y la prueba lo ve', async () => {
  await conTemporal(async (d) => {
    const repo = repoConIndiceViejo(d);
    const antes = instantanea(path.join(repo, '.git'));
    execFileSync('git', ['status', '--porcelain'], { cwd: repo, env: entorno(T0), stdio: 'ignore' });
    const despues = instantanea(path.join(repo, '.git'));
    assert.notDeepEqual(despues, antes);
  });
});

test('git (criterio 7, mutacion): si se quita --no-optional-locks del comando, .git cambia', async () => {
  await conTemporal(async (d) => {
    const repo = repoConIndiceViejo(d);
    const antes = instantanea(path.join(repo, '.git'));
    const mutante = async (archivo, args, opciones) => {
      const sinBandera = args.filter((a) => a !== '--no-optional-locks');
      const env = { ...opciones.env };
      delete env.GIT_OPTIONAL_LOCKS;
      return { stdout: execFileSync(archivo, sinBandera, { cwd: opciones.cwd, env, encoding: 'utf8' }) };
    };
    await crearGit({ ejecutar: mutante, entorno: entorno(T0) })(repo, ['status', '--porcelain']);
    assert.notDeepEqual(instantanea(path.join(repo, '.git')), antes);
  });
});

test('git: al vencer el tiempo mata a git con SIGKILL, no con la senal por omision', async () => {
  const { ejecutar, llamadas } = espia();
  await crearGit({ ejecutar })('/tmp/repo-inventado', ['status']);
  assert.equal(llamadas[0].opciones.killSignal, 'SIGKILL');
});

test('git: con git real, un nombre no ASCII sale tal cual (core.quotepath=false)', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'r'));
    confirmar(repo, { archivos: { 'ñandú/a.txt': '1' }, mensaje: 'x', ms: T0 });
    const r = await crearGit({ entorno: entorno(T0) })(repo, ['log', '-1', '--name-only', '--format=']);
    assert.equal(r.valor.trim(), 'ñandú/a.txt');
  });
});
