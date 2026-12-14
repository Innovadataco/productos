// Pruebas de .github/workflows/cerebro-frontera.yml (frontera de 009, check obligatorio `frontera-009-main`).
// Revisión fija del texto, y los dos pasos con `run` sacados del YAML (flujo-yaml.mjs) y corridos
// con bash: el paso 1 (regla + autoprueba por mutación) y el paso 2 de punta a punta, con un
// `origin` desnudo local que tiene `refs/pull/N/head`. Sin red: todo en carpetas temporales.
// Incluye mutaciones sobre una copia del texto: si la regla se abre o se quita --no-renames, el paso 1 debe fallar.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extraerRun } from './flujo-yaml.mjs';
import { crearTemporales } from './temporales.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const YML = join(AQUI, '..', '..', '..', '.github', 'workflows', 'cerebro-frontera.yml');
const PASO_1 = 'Regla de la frontera (escrita en main) y su prueba por mutación';
const PASO_2 = 'El PR solo toca 009-2026-CEREBRO-IDC/';
const ZONA = '009-2026-CEREBRO-IDC';
const tmp = crearTemporales();

after(() => tmp.cerrar());

const texto = () => readFileSync(YML, 'utf8');

/** Carpeta temporal propia de la prueba (se borra al final). */
function temporal() {
  const dir = tmp.crear('frontera');
  return dir;
}

/** Entorno aislado para git y bash: sin configuración global ni del sistema. */
const entorno = (dir, extra = {}) => ({
  PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', ...extra,
});

function git(cwd, dir, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=ci@local', '-c', 'user.name=ci', '-c', 'init.defaultBranch=main', ...args], {
    cwd, env: entorno(dir), encoding: 'utf8',
  });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** Corre un bloque `run` como GitHub (`bash -e`). */
function bash(bloque, cwd, env) {
  const r = spawnSync('bash', ['-e', '-c', bloque], { cwd, env, encoding: 'utf8' });
  return { status: r.status, salida: `${r.stdout}${r.stderr}` };
}

/** Corre el paso 1 del texto dado, en una carpeta propia. */
function correrPaso1(textoYaml) {
  const dir = temporal();
  const tmp = join(dir, 'runner-temp');
  mkdirSync(tmp);
  return { ...bash(extraerRun(textoYaml, PASO_1), dir, entorno(dir, { RUNNER_TEMP: tmp })), tmp };
}

// ---- Revisión fija del texto -------------------------------------------------------------

/** Bloque `on:` sin comentarios. */
function bloqueOn(t) {
  const lineas = t.split('\n');
  const i = lineas.findIndex((l) => /^on:\s*$/.test(l));
  assert.ok(i >= 0, 'no hay bloque on:');
  const resto = lineas.slice(i + 1);
  const fin = resto.findIndex((l) => /^\S/.test(l));
  return (fin < 0 ? resto : resto.slice(0, fin)).filter((l) => !/^\s*#/.test(l)).join('\n');
}

test('existe cerebro-frontera.yml con el job frontera-009-main y su filtro de rama dentro del job', () => {
  const t = texto();
  assert.match(t, /^name: cerebro-frontera$/m);
  assert.match(t, /^ {2}frontera-009-main:$/m);
  assert.match(t, /^ {4}if: startsWith\(github\.event\.pull_request\.head\.ref, 'work\/cerebro-'\)$/m);
});

test('dispara con pull_request_target y sin paths, paths-ignore ni branches (reporta en todo PR a main)', () => {
  const on = bloqueOn(texto());
  assert.match(on, /^ {2}pull_request_target:$/m);
  assert.match(on, /types: \[opened, synchronize, reopened, edited\]/);
  assert.doesNotMatch(on, /\b(paths|paths-ignore|branches|branches-ignore)\b/);
  assert.doesNotMatch(on, /^ {2}(push|pull_request|workflow_run):/m);
});

test('permisos de solo lectura, concurrencia y checkout de la base sin credenciales', () => {
  const t = texto();
  assert.match(t, /^permissions:\n {2}contents: read$/m);
  assert.match(t, /^concurrency:\n {2}group: cerebro-frontera-\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true$/m);
  assert.match(t, /uses: actions\/checkout@v4\n\s+with:\n\s+ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}\n\s+fetch-depth: 0\n\s+persist-credentials: false/);
});

test('nunca hace checkout de la cabeza ni ejecuta código del PR', () => {
  const t = texto().split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.equal((t.match(/actions\/checkout@/g) ?? []).length, 1, 'debe haber un solo checkout');
  assert.doesNotMatch(t, /ref: \$\{\{ github\.(event\.pull_request\.head|head_ref)/);
  assert.doesNotMatch(t, /\b(npm|npx|node|pnpm|yarn|bash 009|source 009)\b/);
  assert.doesNotMatch(t, /\bgit (checkout|switch|merge|pull)\b/);
});

test('la regla de la zona es exactamente 009-2026-CEREBRO-IDC/* y los valores del evento van por env', () => {
  const t = texto();
  assert.match(t, /^ {16}009-2026-CEREBRO-IDC\/\*\) ;;$/m);
  assert.equal((t.match(/\) ;;$/gm) ?? []).length, 1, 'solo una regla abierta permitida');
  assert.match(t, /PR_NUMBER: \$\{\{ github\.event\.pull_request\.number \}\}/);
  assert.match(t, /BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/);
  assert.match(t, /HEAD_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(t, /git -c core\.quotepath=off diff --no-renames --name-only -z/);
  assert.match(t, /git fetch --no-tags --quiet origin "\+refs\/pull\/\$\{PR_NUMBER\}\/head:refs\/remotes\/pr\/head"/);
  // extraerRun falla si algún run trae ${{ }}
  assert.ok(extraerRun(t, PASO_1).length > 0);
  assert.ok(extraerRun(t, PASO_2).length > 0);
});

// ---- Paso 1: regla y autoprueba por mutación ---------------------------------------------

test('el paso 1 corre en local, sale con 0 y deja frontera.sh con las dos funciones', () => {
  const r = correrPaso1(texto());
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /✅ La regla de la frontera muerde/);
  const funciones = readFileSync(join(r.tmp, 'frontera.sh'), 'utf8');
  assert.match(funciones, /fuera_de_frontera/);
  assert.match(funciones, /diff_rutas/);
});

test('mutación: con la regla abierta (`*) ;;`) el paso 1 sale distinto de 0 y nombra los mutantes vivos', () => {
  const t = texto();
  const mutado = t.replace(`${ZONA}/*) ;;`, '*) ;;');
  assert.notEqual(mutado, t, 'la mutación no cambió nada');
  const r = correrPaso1(mutado);
  assert.notEqual(r.status, 0, r.salida);
  assert.match(r.salida, /MUTANTE VIVO/);
});

test('mutación: sin --no-renames el renombre 002 -> 009 pasa y el paso 1 lo delata', () => {
  const t = texto();
  const mutado = t.replace('diff --no-renames --name-only', 'diff --name-only');
  assert.notEqual(mutado, t, 'la mutación no cambió nada');
  const r = correrPaso1(mutado);
  assert.notEqual(r.status, 0, r.salida);
  assert.match(r.salida, /MUTANTE VIVO: un renombre/);
});

// ---- Paso 2 de punta a punta con un origin desnudo local --------------------------------

const BASE = {
  '002-2026-PROTECCION-INFANTIL/src/page.tsx': 'pi\n',
  '008-2026-INVERSIONES/AGENTS.md': 'inv\n',
  [`${ZONA}/AGENTS.md`]: 'cerebro\n',
  [`${ZONA}/src/a.mjs`]: 'export const a = 1;\n',
  '.github/workflows/cerebro.yml': 'name: x\n',
  '.github/workflows/cerebro-frontera.yml': 'name: y\n',
  '.github/workflows/verificar-base-pr.yml': 'name: z\n',
  'AGENTS.md': 'raiz\n',
};

/** Escribe los archivos de `archivos` ({ruta: contenido}) bajo `dir`. */
function escribirArchivos(dir, archivos) {
  for (const [ruta, contenido] of Object.entries(archivos)) {
    mkdirSync(dirname(join(dir, ruta)), { recursive: true });
    writeFileSync(join(dir, ruta), contenido);
  }
}

/** Arma el origin desnudo con la base en main, el clon del runner y el paso 1 ya corrido. */
function crearEscenario() {
  const dir = temporal();
  const origen = join(dir, 'origin.git');
  const trabajo = join(dir, 'trabajo');
  const runner = join(dir, 'runner');
  mkdirSync(trabajo);
  git(dir, dir, 'init', '-q', '--bare', origen);
  git(trabajo, dir, 'init', '-q');
  escribirArchivos(trabajo, BASE);
  git(trabajo, dir, 'add', '-A');
  git(trabajo, dir, 'commit', '-qm', 'base');
  const base = git(trabajo, dir, 'rev-parse', 'HEAD');
  git(trabajo, dir, 'remote', 'add', 'origin', origen);
  git(trabajo, dir, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
  git(dir, dir, 'clone', '-q', origen, runner);
  const p1 = correrPaso1(texto());
  assert.equal(p1.status, 0, p1.salida);
  return { dir, trabajo, runner, base, tmp: p1.tmp };
}

let escenario;
const esc = () => (escenario ??= crearEscenario());
let contadorPR = 0;

/** Abre un «PR»: aplica `cambios` sobre la base, lo sube a refs/pull/N/head y devuelve { numero, sha }. */
function abrirPR({ escribir = {}, borrar = [], mover = [] }) {
  const e = esc();
  contadorPR += 1;
  git(e.trabajo, e.dir, 'checkout', '-q', '--detach', e.base);
  git(e.trabajo, e.dir, 'clean', '-fdq');
  escribirArchivos(e.trabajo, escribir);
  for (const ruta of borrar) git(e.trabajo, e.dir, 'rm', '-q', ruta);
  for (const [de, a] of mover) {
    mkdirSync(dirname(join(e.trabajo, a)), { recursive: true });
    git(e.trabajo, e.dir, 'mv', de, a);
  }
  git(e.trabajo, e.dir, 'add', '-A');
  git(e.trabajo, e.dir, 'commit', '-qm', `pr ${contadorPR}`);
  const sha = git(e.trabajo, e.dir, 'rev-parse', 'HEAD');
  git(e.trabajo, e.dir, 'push', '-q', 'origin', `HEAD:refs/pull/${contadorPR}/head`);
  return { numero: contadorPR, sha };
}

/** Corre el paso 2 en el clon del runner; `headSha` permite simular un evento con otra cabeza. */
function correrPaso2(pr, headSha = pr.sha) {
  const e = esc();
  const env = entorno(e.dir, { RUNNER_TEMP: e.tmp, PR_NUMBER: String(pr.numero), BASE_SHA: e.base, HEAD_SHA: headSha });
  return bash(extraerRun(texto(), PASO_2), e.runner, env);
}

const PASAN = {
  'solo archivos nuevos y editados de 009': { escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', [`${ZONA}/AGENTS.md`]: 'nuevo\n' } },
  '009 con tildes y espacios en la ruta': { escribir: { [`${ZONA}/configuración con tilde.md`]: 'x\n', [`${ZONA}/año/señal.md`]: 'x\n' } },
  'mover un archivo dentro de 009': { mover: [[`${ZONA}/src/a.mjs`, `${ZONA}/lib/a.mjs`]] },
};

for (const [nombre, cambios] of Object.entries(PASAN)) {
  test(`paso 2 pasa: ${nombre}`, () => {
    const r = correrPaso2(abrirPR(cambios));
    assert.equal(r.status, 0, r.salida);
    assert.match(r.salida, /✅ Todos los cambios están dentro de 009-2026-CEREBRO-IDC\//);
  });
}

const FALLAN = {
  '009 más cerebro.yml': [{ escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', '.github/workflows/cerebro.yml': 'name: otro\n' } }, '.github/workflows/cerebro.yml'],
  '009 más cerebro-frontera.yml': [{ escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', '.github/workflows/cerebro-frontera.yml': 'name: otro\n' } }, '.github/workflows/cerebro-frontera.yml'],
  '009 más verificar-base-pr.yml': [{ escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', '.github/workflows/verificar-base-pr.yml': 'name: otro\n' } }, '.github/workflows/verificar-base-pr.yml'],
  '009 más el AGENTS.md de la raíz': [{ escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', 'AGENTS.md': 'otro\n' } }, 'AGENTS.md'],
  '009 más 008': [{ escribir: { [`${ZONA}/src/b.mjs`]: 'b\n', '008-2026-INVERSIONES/AGENTS.md': 'otro\n' } }, '008-2026-INVERSIONES/AGENTS.md'],
  'carpeta parecida 009-2026-CEREBRO-IDC-falso': [{ escribir: { '009-2026-CEREBRO-IDC-falso/x': 'x\n' } }, '009-2026-CEREBRO-IDC-falso/x'],
  'renombre de 002 a 009 (delata el origen)': [{ mover: [['002-2026-PROTECCION-INFANTIL/src/page.tsx', `${ZONA}/page.tsx`]] }, '002-2026-PROTECCION-INFANTIL/src/page.tsx'],
  'borrar un archivo de 002': [{ borrar: ['002-2026-PROTECCION-INFANTIL/src/page.tsx'] }, '002-2026-PROTECCION-INFANTIL/src/page.tsx'],
};

for (const [nombre, [cambios, ofensora]] of Object.entries(FALLAN)) {
  test(`paso 2 falla: ${nombre}`, () => {
    const r = correrPaso2(abrirPR(cambios));
    assert.equal(r.status, 1, r.salida);
    assert.match(r.salida, /Fuera de la frontera de 009/);
    assert.ok(r.salida.split('\n').includes(`  - ${ofensora}`), `no lista «  - ${ofensora}»:\n${r.salida}`);
    assert.doesNotMatch(r.salida, /✅/);
  });
}

test('H5: rutas con ::comando, salto de línea o bidi no inician ninguna línea con «::» y salen solo en ASCII imprimible', () => {
  const rutas = ['::error title=x::pwn', '::stop-commands::tok', 'a\n::error::x', `bidi\u202etxt`, 'ñandú.md'];
  const pr = abrirPR({ escribir: Object.fromEntries(rutas.map((r) => [r, 'x\n'])) });
  const r = correrPaso2(pr);
  assert.equal(r.status, 1, r.salida);
  const lineas = r.salida.split('\n');
  assert.ok(lineas.length > 0);
  for (const l of lineas) assert.doesNotMatch(l, /^::/, `línea que el runner leería como comando: ${l}`);
  const listadas = lineas.filter((l) => l.startsWith('  - '));
  assert.equal(listadas.length, rutas.length, r.salida);
  for (const l of listadas) assert.match(l, /^ {2}- [ -~]*$/, `ruta con caracteres no imprimibles: ${l}`);
  assert.ok(listadas.includes('  - ::error title=x::pwn'));
  assert.ok(listadas.includes('  - a?::error::x'));
  assert.ok(listadas.some((l) => /^ {2}- bidi\?+txt$/.test(l)), r.salida);
});

test('paso 2 falla si HEAD_SHA del evento no es la cabeza traída', () => {
  const pr = abrirPR(PASAN['solo archivos nuevos y editados de 009']);
  const r = correrPaso2(pr, esc().base);
  assert.equal(r.status, 1, r.salida);
  assert.match(r.salida, /La cabeza traída no es la del evento/);
});

test('paso 2 falla si el PR no existe en origin (no hay verde por falta de datos)', () => {
  const r = correrPaso2({ numero: 9999, sha: esc().base });
  assert.notEqual(r.status, 0, r.salida);
  assert.doesNotMatch(r.salida, /✅/);
});
