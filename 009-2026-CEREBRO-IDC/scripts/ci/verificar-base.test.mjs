// Pruebas de .github/workflows/verificar-base-pr.yml (convención de ramas con prefijo cerebro).
// Los bloques `run` se sacan del YAML con flujo-yaml.mjs y se corren con bash, con las
// variables de entorno que les pasa el workflow: se prueba el texto que estará en main.
// Cubre: ramas que pasan y que fallan, base distinta de main e inyección por nombre de rama o base.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extraerRun } from './flujo-yaml.mjs';
import { crearTemporales } from './temporales.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const YML = join(AQUI, '..', '..', '..', '.github', 'workflows', 'verificar-base-pr.yml');
const TEXTO = readFileSync(YML, 'utf8');
const PASO_BASE = 'Rama base debe ser main';
const PASO_RAMA = 'Rama de trabajo debe cumplir convención';
const tmp = crearTemporales();

after(() => tmp.cerrar());

/** Corre el bloque `run` de un paso como lo hace GitHub (`bash -e`), con `env` y nada más. */
function correrPaso(nombre, env) {
  const r = spawnSync('bash', ['-e', '-c', extraerRun(TEXTO, nombre)], {
    env: { PATH: process.env.PATH, ...env }, encoding: 'utf8',
  });
  return { status: r.status, salida: `${r.stdout}${r.stderr}` };
}

const rama = (BRANCH) => correrPaso(PASO_RAMA, { BRANCH });
const base = (BASE_REF) => correrPaso(PASO_BASE, { BASE_REF });

test('pasan las ramas work/cerebro-<slug> con minúsculas, números y guiones', () => {
  for (const b of ['work/cerebro-ci', 'work/cerebro-arranque', 'work/cerebro-a1-b']) {
    const r = rama(b);
    assert.equal(r.status, 0, `${b} debe pasar: ${r.salida}`);
  }
});

test('fallan las ramas cerebro mal formadas o de otro tipo', () => {
  const malas = [
    'work/cerebro-', 'work/cerebro-CI', 'work/cerebro--x', 'work/cerebro_x', 'work/cerebroo-x',
    'work/cerebro-ci/x', 'work/cerebro-SPEC-1-x', 'cerebro-ci', 'main',
  ];
  for (const b of malas) {
    const r = rama(b);
    assert.equal(r.status, 1, `${b} debe fallar (salió ${r.status}): ${r.salida}`);
    assert.match(r.salida, /no cumple convención/);
  }
});

test('la rama es un dato: comillas y $() en el nombre no ejecutan nada', () => {
  const dir = tmp.crear('inyeccion');
  const marca = join(dir, 'marca');
  const ramas = [
    `work/cerebro-x";touch ${marca};echo "`,
    `work/cerebro-$(touch ${marca})`,
    `work/cerebro-x';touch ${marca};'`,
    `work/cerebro-\`touch ${marca}\``,
  ];
  for (const b of ramas) {
    const r = rama(b);
    assert.equal(r.status, 1, `debe fallar: ${b}`);
    assert.equal(existsSync(marca), false, `se ejecutó código del nombre de rama: ${b}`);
  }
});

test('la base distinta de main sale con 1 y la base main con 0', () => {
  assert.equal(base('main').status, 0);
  for (const b of ['develop', 'work/cerebro-ci', 'main2', '']) {
    assert.equal(base(b).status, 1, `la base «${b}» debe fallar`);
  }
});

test('la base es un dato: $() y comillas en la base no ejecutan nada', () => {
  const dir = tmp.crear('inyeccion');
  const marca = join(dir, 'marca');
  for (const b of [`$(touch ${marca})`, `x";touch ${marca};echo "`, `x'; touch ${marca}; '`]) {
    const r = base(b);
    assert.equal(r.status, 1, `debe fallar: ${b}`);
    assert.equal(existsSync(marca), false, `se ejecutó código de la base: ${b}`);
  }
});

test('el workflow pasa base y rama por env: y conserva el disparador de PR', () => {
  assert.match(TEXTO, /^\s+BASE_REF: \$\{\{ github\.base_ref \}\}$/m);
  assert.match(TEXTO, /^\s+BRANCH: \$\{\{ github\.head_ref \}\}$/m);
  assert.match(TEXTO, /pull_request:\n\s+types: \[opened, edited, synchronize, reopened\]/);
});
