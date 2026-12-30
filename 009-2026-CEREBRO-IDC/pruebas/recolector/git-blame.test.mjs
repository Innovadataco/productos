// `blame` entra a los SUBCOMANDOS de la puerta unica a git (`recolector/git.mjs`), solo lectura y con una lista blanca de opciones: nada que lea otro archivo
// (`--contents`, `-S`, `--ignore-revs-file`), cambie el rango o ejecute programas (`--textconv`). Repos temporales inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearGit, SUBCOMANDOS } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, revParse } from './apoyo/repo-git.mjs';

const T0 = 1_800_000_000_000;

function espia(respuesta = { stdout: '' }) {
  const llamadas = [];
  const ejecutar = async (archivo, args, opciones) => {
    llamadas.push({ archivo, args, opciones });
    return respuesta;
  };
  return { ejecutar, llamadas };
}

test('blame esta en la lista cerrada de subcomandos, junto a los de siempre y a ninguno mas', () => {
  assert.deepEqual([...SUBCOMANDOS].sort(), ['blame', 'log', 'ls-tree', 'rev-list', 'rev-parse', 'show', 'status']);
});

test('blame con las opciones de la lista blanca se ejecuta con el armado de siempre (--no-optional-locks primero, sin shell)', async () => {
  const { ejecutar, llamadas } = espia({ stdout: 'x' });
  const git = crearGit({ ejecutar });
  const sha = 'a'.repeat(40);
  const r = await git('/tmp/repo-inventado', ['blame', '--porcelain', '--no-textconv', sha, '--', 'TABLERO.md']);
  assert.deepEqual({ ...r }, { ok: true, valor: 'x' });
  assert.deepEqual(llamadas[0].args.slice(0, 6), ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotepath=false', 'blame']);
  assert.ok(!llamadas[0].opciones.shell);
  assert.equal((await git('/tmp/r', ['blame', '--line-porcelain', sha, '--', 'a.md'])).ok, true);
});

test('blame rechaza SIN ejecutar toda opcion fuera de la lista blanca: leer otro archivo, rangos, ignorar revisiones, textconv, moverse de repo', async () => {
  const { ejecutar, llamadas } = espia();
  const git = crearGit({ ejecutar });
  const sha = 'b'.repeat(40);
  const malos = [
    ['--contents', '/etc/hosts'], ['--contents=/etc/hosts'], ['-S', '/tmp/revs'], ['-S/tmp/revs'], ['--ignore-revs-file', '/tmp/x'], ['--ignore-revs-file=/tmp/x'], ['--ignore-rev', sha],
    ['--textconv'], ['--ext-diff'], ['-L', '1,2'], ['-L1,2'], ['-C'], ['-M'], ['-w'], ['-e'], ['--output=/tmp/x'], ['--git-dir=/tmp/x'], ['--work-tree=/tmp/x'], ['--exec-path=/tmp'], ['--no-index'], ['--root'], ['--first-parent'], ['-p'], ['--incremental'], ['--abbrev=4'],
  ];
  for (const m of malos) {
    const r = await git('/tmp/r', ['blame', '--porcelain', ...m, sha, '--', 'TABLERO.md']);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'RECHAZADO' }, JSON.stringify(m));
  }
  assert.deepEqual({ ...(await git('/tmp/r', ['blame'])) }, { ok: true, valor: '' }, 'sin opciones: es un blame sin archivo, lo rechaza git y no la puerta');
  assert.equal(llamadas.length, 1);
});

test('blame de verdad sobre un repo inventado: da la salida porcelain y no escribe nada dentro de .git', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'repo'));
    confirmar(repo, { archivos: { 'TABLERO.md': '| a |\n| b |\n' }, mensaje: 'uno', ms: T0 });
    const sha = revParse(repo, 'main');
    const listar = () => fs.readdirSync(path.join(repo, '.git'), { recursive: true }).map(String).sort();
    const antes = listar();
    const r = await crearGit({ entorno: entorno(T0) })(repo, ['blame', '--porcelain', '--no-textconv', sha, '--', 'TABLERO.md']);
    assert.equal(r.ok, true);
    assert.match(r.valor, /^[0-9a-f]{40} 1 1 2\n/);
    assert.match(r.valor, /\nauthor-time [0-9]+\n/);
    assert.deepEqual(listar(), antes, 'nada nuevo en .git');
  });
});

test('blame de un archivo que no existe en la revision es una falla de git (SALIDA), no una excepcion', async () => {
  await conTemporal(async (d) => {
    const repo = crearRepo(path.join(d, 'repo'));
    confirmar(repo, { archivos: { 'otro.md': 'x\n' }, mensaje: 'uno', ms: T0 });
    const r = await crearGit({ entorno: entorno(T0) })(repo, ['blame', '--porcelain', revParse(repo, 'main'), '--', 'TABLERO.md']);
    assert.deepEqual({ ...r }, { ok: false, codigo: 'SALIDA' });
  });
});
