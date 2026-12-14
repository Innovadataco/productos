import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mezclarEventos } from '../../recolector/derivar.mjs';
import { leerOdin } from '../../recolector/fuente-odin.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, revParse, fijarRefRemoto, escribirReflog } from './apoyo/repo-git.mjs';
import { instantanea } from './apoyo/instantanea.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = 1_800_000_000_000;
const MIN = MINUTO_MS;
const HORA = 60 * MIN;
const git = crearGit({ entorno: entorno(AHORA) });

/** Repo con `origin/main` en el ultimo commit. */
async function conRepo(fn) {
  return conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'odin'));
    const sha = confirmar(repo, { archivos: { 'base.txt': 'x\n' }, mensaje: 'inicial', ms: AHORA - 40 * HORA });
    fijarRefRemoto(repo, 'origin/main', sha);
    return fn({ repo, d });
  });
}

const leer = (repo) => leerOdin({ git, repo, ahoraMs: AHORA });
const sucios = (repo, n) => { for (let i = 0; i < n; i += 1) fs.writeFileSync(path.join(repo, `nuevo-${i}.txt`), 'n'); };
const adelante = (repo, n) => { for (let i = 0; i < n; i += 1) confirmar(repo, { archivos: { [`c-${i}.txt`]: 'c' }, mensaje: `cambio ${i}`, ms: AHORA - 30 * HORA + i * MIN }); };

test('odin: sincronizado solo con HEAD igual a origin/main y 0 pendientes', async () => {
  await conRepo(async ({ repo }) => {
    const r = await leer(repo);
    assert.equal(r.ok, true);
    assert.equal(r.valor.sincronizado, true);
    assert.equal(r.valor.pendientes, '0');
    assert.ok(Object.isFrozen(r));
  });
});

test('odin: un archivo sin commit deja de estar sincronizado (pendientes 1_9)', async () => {
  await conRepo(async ({ repo }) => {
    sucios(repo, 1);
    const r = await leer(repo);
    assert.deepEqual([r.valor.sincronizado, r.valor.pendientes], [false, '1_9']);
  });
});

test('odin: tramos de pendientes 0, 1, 9 y 10 (archivos mas commits sin subir)', async () => {
  const casos = [[0, 0, '0'], [1, 0, '1_9'], [9, 0, '1_9'], [10, 0, '10_MAS'], [0, 1, '1_9'], [0, 10, '10_MAS'], [4, 5, '1_9'], [5, 5, '10_MAS']];
  for (const [archivos, commits, tramo] of casos) {
    await conRepo(async ({ repo }) => {
      adelante(repo, commits);
      sucios(repo, archivos);
      const r = await leer(repo);
      assert.equal(r.valor.pendientes, tramo, `${archivos} archivos + ${commits} commits`);
      assert.equal(r.valor.sincronizado, archivos === 0 && commits === 0);
    });
  }
});

test('odin: cuenta cada archivo sin commit dentro de una carpeta nueva', async () => {
  await conRepo(async ({ repo }) => {
    fs.mkdirSync(path.join(repo, 'carpeta'));
    for (let i = 0; i < 10; i += 1) fs.writeFileSync(path.join(repo, 'carpeta', `a${i}.txt`), 'x');
    assert.equal((await leer(repo)).valor.pendientes, '10_MAS');
  });
});

test('odin: HEAD detras de origin/main no es sincronizado, aunque no haya nada pendiente', async () => {
  await conRepo(async ({ repo }) => {
    const base = revParse(repo, 'HEAD');
    adelante(repo, 1);
    fijarRefRemoto(repo, 'origin/main', revParse(repo, 'HEAD'));
    execFileSync('git', ['reset', '-q', '--hard', base], { cwd: repo, env: entorno(AHORA) });
    const r = await leer(repo);
    assert.deepEqual([r.valor.sincronizado, r.valor.pendientes], [false, '0']);
  });
});

test('odin: sin origin/main o fuera de un repo da FUENTE', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'r'));
    confirmar(repo, { archivos: { 'a.txt': 'x' }, mensaje: 'a', ms: AHORA - HORA });
    assert.deepEqual({ ...(await leer(repo)) }, { ok: false, codigo: 'FUENTE' });
    assert.deepEqual({ ...(await leer(path.join(d, 'no-existe'))) }, { ok: false, codigo: 'FUENTE' });
    assert.deepEqual({ ...(await leer('relativa')) }, { ok: false, codigo: 'FUENTE' });
  });
});

test('odin: el resultado solo trae los cuatro campos y ninguna ruta ni mensaje', async () => {
  await conRepo(async ({ repo }) => {
    fs.writeFileSync(path.join(repo, 'secreto-ruta-inventada.txt'), 'x');
    confirmar(repo, { archivos: { 'otro.txt': 'x' }, mensaje: 'mensaje-inventado-777', ms: AHORA - HORA });
    const r = await leer(repo);
    assert.deepEqual(Object.keys(r.valor).sort(), ['pendientes', 'sincronizado', 'syncs', 'ultimaSyncMs']);
    const texto = JSON.stringify(r);
    assert.equal(texto.includes('secreto-ruta'), false);
    assert.equal(texto.includes('mensaje-inventado'), false);
  });
});

test('odin (criterio 7): leer ODIN no cambia ni un byte ni un mtime de .git ni deja .lock', async () => {
  await conRepo(async ({ repo }) => {
    confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'auto-sync a', ms: AHORA - HORA });
    const futuro = new Date(AHORA);
    fs.utimesSync(path.join(repo, 'a.txt'), futuro, futuro);
    sucios(repo, 2);
    const antes = instantanea(path.join(repo, '.git'));
    assert.equal((await leer(repo)).ok, true);
    const despues = instantanea(path.join(repo, '.git'));
    assert.deepEqual(despues, antes);
    assert.equal(Object.keys(despues).some((k) => k.endsWith('.lock')), false);
  });
});

// ---------- ronda 3, punto 9 ----------

test('odin: todas las llamadas a git terminan en -- (un nombre de rama o ruta nunca se lee como opcion)', async () => {
  await conRepo(async ({ repo }) => {
    const llamadas = [];
    const espia = async (r, args) => { llamadas.push(args); return git(r, args); };
    const r = await leerOdin({ git: espia, repo, ahoraMs: AHORA });
    assert.equal(r.ok, true);
    assert.equal(llamadas.length, 6, 'cinco lecturas y la del commit de origin/main (no hay reflog)');
    for (const args of llamadas) assert.equal(args[args.length - 1], '--', args.join(' '));
  });
});

// ---------- ODIN_SYNC por el reflog de origin/main (ESPECIFICACION v0.12) ----------

const reflog = (repo, horas) => escribirReflog(repo, 'origin/main', horas);
const git2 = (cwd, args, ms = AHORA) => execFileSync('git', args, { cwd, env: entorno(ms), encoding: 'utf8' });

test('odin: un push sin commit auto-sync produce ODIN_SYNC y actualiza la ultima sync (clon con remoto bare, push real)', async () => {
  await conTemporal(async (d) => {
    const ahora = Date.now();
    const bare = path.join(d, 'remoto.git');
    git2(d, ['init', '-q', '--bare', '-b', 'main', '--template=', bare], ahora);
    const repo = crearRepo(path.join(d, 'odin'));
    confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'trabajo normal, no auto-sync', ms: ahora - 3 * HORA });
    git2(repo, ['remote', 'add', 'origin', bare], ahora);
    git2(repo, ['push', '-q', 'origin', 'main'], ahora - 5 * MIN);
    const r = await leerOdin({ git: crearGit({ entorno: entorno(ahora) }), repo, ahoraMs: ahora + 1000 });
    assert.equal(r.ok, true);
    assert.equal(r.valor.syncs.length, 1);
    assert.equal(r.valor.syncs[0], Math.floor((ahora - 5 * MIN) / 1000) * 1000, 'hora del push (reflog), no la del commit');
    assert.equal(r.valor.ultimaSyncMs, r.valor.syncs[0]);
    assert.equal(r.valor.sincronizado, true);
  });
});

test('odin: una entrada del reflog por cada movimiento de origin/main, la mas nueva primero; ultima sync es la mas reciente', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, [AHORA - 5 * HORA, AHORA - 3 * HORA, AHORA - 10 * MIN]);
    const r = await leer(repo);
    assert.deepEqual([...r.valor.syncs], [AHORA - 10 * MIN, AHORA - 3 * HORA, AHORA - 5 * HORA]);
    assert.equal(r.valor.ultimaSyncMs, AHORA - 10 * MIN);
  });
});

test('odin: las entradas de mas de 24 h no salen como evento; la ultima sync sigue siendo la mas reciente aunque sea vieja', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, [AHORA - 40 * HORA, AHORA - 25 * HORA, AHORA - 24 * HORA, AHORA - 2 * HORA]);
    const r = await leer(repo);
    assert.deepEqual([...r.valor.syncs], [AHORA - 2 * HORA, AHORA - 24 * HORA]);
    reflog(repo, [AHORA - 40 * HORA, AHORA - 30 * HORA]);
    const vieja = await leer(repo);
    assert.deepEqual([...vieja.valor.syncs], []);
    assert.equal(vieja.valor.ultimaSyncMs, AHORA - 30 * HORA);
  });
});

test('odin: un reflog vacio o ausente cae a la hora del commit mas nuevo de origin/main, y no da eventos', async () => {
  await conRepo(async ({ repo }) => {
    const sha = confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'nuevo', ms: AHORA - 2 * HORA });
    fijarRefRemoto(repo, 'origin/main', sha);
    const ausente = await leer(repo);
    assert.equal(ausente.valor.ultimaSyncMs, AHORA - 2 * HORA);
    assert.deepEqual([...ausente.valor.syncs], []);
    const archivo = path.join(repo, '.git', 'logs', 'refs', 'remotes', 'origin', 'main');
    fs.mkdirSync(path.dirname(archivo), { recursive: true });
    fs.writeFileSync(archivo, '');
    const vacio = await leer(repo);
    assert.equal(vacio.valor.ultimaSyncMs, AHORA - 2 * HORA);
    assert.deepEqual([...vacio.valor.syncs], []);
  });
});

test('odin: una entrada del reflog posterior a ahora se descarta; si todas lo son, cae a la hora del commit', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, [AHORA - HORA, AHORA + 5 * HORA]);
    const r = await leer(repo);
    assert.deepEqual([...r.valor.syncs], [AHORA - HORA]);
    assert.equal(r.valor.ultimaSyncMs, AHORA - HORA);
    reflog(repo, [AHORA + 5 * HORA]);
    const futuro = await leer(repo);
    assert.deepEqual([...futuro.valor.syncs], []);
    assert.equal(futuro.valor.ultimaSyncMs, AHORA - 40 * HORA);
  });
});

test('odin: un commit auto-sync ya no es una sincronizacion (sin movimiento en el reflog no hay ODIN_SYNC)', async () => {
  await conRepo(async ({ repo }) => {
    const sha = confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'auto-sync 2026-12-13 10:00', ms: AHORA - HORA });
    fijarRefRemoto(repo, 'origin/main', sha);
    reflog(repo, [AHORA - 6 * HORA]);
    const r = await leer(repo);
    assert.deepEqual([...r.valor.syncs], [AHORA - 6 * HORA]);
    assert.equal(r.valor.ultimaSyncMs, AHORA - 6 * HORA);
  });
});

test('odin: sincronizado y pendientes se calculan igual que antes, con reflog', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, [AHORA - HORA]);
    sucios(repo, 2);
    adelante(repo, 1);
    const r = await leer(repo);
    assert.equal(r.valor.sincronizado, false);
    assert.equal(r.valor.pendientes, '1_9');
  });
});

test('odin: el reflog se lee con log -g --date=unix y %gd (la hora del movimiento, no la del commit) sobre refs/remotes/origin/main, terminado en --', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, [AHORA - HORA]);
    const llamadas = [];
    const espia = async (r, args) => { llamadas.push(args); return git(r, args); };
    assert.equal((await leerOdin({ git: espia, repo, ahoraMs: AHORA })).ok, true);
    const log = llamadas.find((a) => a.includes('-g'));
    assert.deepEqual(log, ['log', '-g', '--date=unix', '--format=%gd', 'refs/remotes/origin/main', '--']);
    for (const args of llamadas) assert.equal(args[args.length - 1], '--', args.join(' '));
  });
});

test('odin: los ODIN_SYNC del reflog respetan el tope de 50 eventos y el orden al mezclarse', async () => {
  await conRepo(async ({ repo }) => {
    reflog(repo, Array.from({ length: 70 }, (_, i) => AHORA - (i + 1) * MIN));
    const r = await leer(repo);
    assert.equal(r.valor.syncs.length, 70);
    const eventos = mezclarEventos({ bandeja: [], syncs: r.valor.syncs, estado: [], ahoraMs: AHORA });
    assert.equal(eventos.length, 50);
    assert.deepEqual(eventos.map((e) => e.ms), Array.from({ length: 50 }, (_, i) => AHORA - (i + 1) * MIN));
    assert.ok(eventos.every((e) => e.tipo === 'ODIN_SYNC' && e.de === 'bandeja' && e.para === 'github'));
  });
});

test('odin: sin refs/remotes/origin/main da FUENTE, como antes (el reflog no lo suple)', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'odin'));
    confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'x', ms: AHORA });
    assert.deepEqual({ ...(await leer(repo)) }, { ok: false, codigo: 'FUENTE' });
  });
});
