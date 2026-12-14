// Pruebas de .github/workflows/cerebro.yml (CI de 009: candado de datos reales, pruebas y compuerta `cerebro-gate`).
// Revisión fija del texto con control positivo por mutación en memoria (cada mutación DEBE producir
// problemas; el texto real, ninguno) y el paso de la compuerta sacado del YAML y corrido con bash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { extraerRun, nombresDePasosConRun, cuentaRuns } from './flujo-yaml.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const YML = join(AQUI, '..', '..', '..', '.github', 'workflows', 'cerebro.yml');
const CONDICION = "github.event_name == 'push' || startsWith(github.head_ref, 'work/cerebro-')";
const PASO_COMPUERTA = 'Exigir éxito en todos los jobs';
const RUTAS_PUSH = [
  '009-2026-CEREBRO-IDC/**',
  '.github/workflows/cerebro.yml',
  '.github/workflows/cerebro-frontera.yml',
  '.github/workflows/verificar-base-pr.yml',
];

const texto = () => readFileSync(YML, 'utf8');
const sinComentarios = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

/** Líneas del bloque que empieza en `inicio` (regex de la línea) hasta la siguiente clave de su mismo nivel o menor. */
function bloque(t, inicio) {
  const lineas = sinComentarios(t).split('\n');
  const i = lineas.findIndex((l) => inicio.test(l));
  if (i < 0) return null;
  const nivel = lineas[i].length - lineas[i].trimStart().length;
  const fin = lineas.slice(i + 1).findIndex((l) => l.trim() !== '' && l.length - l.trimStart().length <= nivel);
  return lineas.slice(i, fin < 0 ? undefined : i + 1 + fin).join('\n');
}

/** Lista de problemas del texto del workflow (vacía si cumple todo lo que debe cumplir). */
function problemas(t) {
  const p = [];
  const on = bloque(t, /^on:\s*$/);
  const pr = on && bloque(on, /^ {2}pull_request:/);
  if (!pr) p.push('falta el disparador pull_request');
  else if (pr.trim() !== 'pull_request:') p.push('pull_request lleva filtros (paths/branches/types): el check obligatorio no reportaría');
  if (/\b(paths-ignore|branches-ignore)\b/.test(on ?? '')) p.push('hay paths-ignore o branches-ignore');
  const push = on && bloque(on, /^ {2}push:/);
  if (!push || !/branches: \[main\]/.test(push)) p.push('push debe ser solo a main');
  for (const ruta of RUTAS_PUSH) if (!push || !push.includes(`- "${ruta}"`)) p.push(`push sin la ruta ${ruta}`);
  if (!/^permissions:\n {2}contents: read$/m.test(t)) p.push('faltan permisos de solo lectura');
  const jobs = ['candado-datos-reales-009', 'pruebas-009', 'cerebro-gate'].map((n) => [n, bloque(t, new RegExp(`^ {2}${n}:`))]);
  for (const [n, b] of jobs) {
    if (!b) { p.push(`falta el job ${n}`); continue; }
    if (!/^ {4}timeout-minutes: \d+$/m.test(b)) p.push(`${n} sin timeout-minutes`);
    const esperada = n === 'cerebro-gate' ? `if: always() && (${CONDICION})` : `if: ${CONDICION}`;
    if (!b.split('\n').includes(`    ${esperada}`)) p.push(`${n} sin la condición exacta: ${esperada}`);
  }
  p.push(...problemasDeJobs(Object.fromEntries(jobs)));
  return p;
}

function problemasDeJobs({ 'candado-datos-reales-009': c, 'pruebas-009': u, 'cerebro-gate': g }) {
  const p = [];
  if (c) {
    if (!/persist-credentials: false/.test(c)) p.push('candado: checkout con credenciales');
    const iPrueba = c.indexOf('bash 009-2026-CEREBRO-IDC/scripts/ci/candado-datos-reales.test.sh');
    const iCandado = c.search(/bash 009-2026-CEREBRO-IDC\/scripts\/ci\/candado-datos-reales\.sh$/m);
    if (iPrueba < 0 || iCandado < 0 || iPrueba > iCandado) p.push('candado: faltan su prueba por mutación y el candado, en ese orden');
  }
  if (u) {
    if (!/node-version-file: 009-2026-CEREBRO-IDC\/\.nvmrc/.test(u)) p.push('pruebas: node-version-file debe ser el .nvmrc de 009');
    if (/^\s+cache:/m.test(u)) p.push('pruebas: no debe usar cache: (cero dependencias)');
    if (/\bnpm (ci|install|i)\b/.test(u)) p.push('pruebas: no debe instalar dependencias');
    if (!/run: npm run lint\n\s+working-directory: 009-2026-CEREBRO-IDC/.test(u)) p.push('pruebas: falta npm run lint en 009');
    if (!/run: npm test\n\s+working-directory: 009-2026-CEREBRO-IDC/.test(u)) p.push('pruebas: falta npm test en 009');
    if (!/persist-credentials: false/.test(u)) p.push('pruebas: checkout con credenciales');
  }
  if (g) {
    if (!/needs: \[candado-datos-reales-009, pruebas-009\]/.test(g)) p.push('compuerta: debe depender de los dos jobs');
    if (!/RESULTADOS: \$\{\{ join\(needs\.\*\.result, ' '\) \}\}/.test(g)) p.push('compuerta: RESULTADOS debe ir por env');
    if (/actions\/checkout/.test(g)) p.push('compuerta: no necesita checkout');
  }
  return p;
}

const mutar = (t, de, a) => {
  const m = t.replace(de, a);
  assert.notEqual(m, t, `la mutación no cambió nada: ${de}`);
  return m;
};

test('cerebro.yml existe y no tiene problemas de estructura', () => {
  assert.deepEqual(problemas(texto()), []);
});

test('pull_request no lleva paths, paths-ignore, branches ni types: reporta en todo PR a main', () => {
  const on = bloque(texto(), /^on:\s*$/);
  const pr = bloque(on, /^ {2}pull_request:/);
  assert.equal(pr.trim(), 'pull_request:');
  assert.match(texto(), /^# .*pull_request.*$/m, 'la cabecera debe explicar por qué no hay paths en pull_request');
});

test('la cabecera está en español y explica el filtro por rama dentro del job', () => {
  const cabecera = texto().split('\n').filter((l) => l.startsWith('#')).join('\n');
  assert.match(cabecera, /obligatori/i);
  assert.match(cabecera, /work\/cerebro-/);
  assert.match(cabecera, /dentro de\s+cada job \(`if:`\)/);
});

/** Recorre TODOS los pasos con run de un workflow: ninguno sin nombre y ninguno con ${{ }} (extraerRun lo exige). */
function runsSinExpresiones(t) {
  const nombres = nombresDePasosConRun(t);
  assert.equal(nombres.length, cuentaRuns(t), 'hay pasos con run sin name: o con name repetido que no se pueden revisar');
  for (const nombre of nombres) assert.ok(extraerRun(t, nombre).length > 0, nombre);
  return nombres;
}

test('ningún run trae ${{ }} (todo valor del evento entra por env): se recorren TODOS los pasos con run', () => {
  const nombres = runsSinExpresiones(texto());
  assert.ok(nombres.length >= 5, `esperaba al menos 5 pasos con run, hay ${nombres.length}`);
  assert.ok(nombres.includes(PASO_COMPUERTA));
});

test('lo mismo en cerebro-frontera.yml y verificar-base-pr.yml', () => {
  for (const archivo of ['cerebro-frontera.yml', 'verificar-base-pr.yml']) {
    const nombres = runsSinExpresiones(readFileSync(join(AQUI, '..', '..', '..', '.github', 'workflows', archivo), 'utf8'));
    assert.ok(nombres.length >= 2, `${archivo}: hay ${nombres.length} pasos con run`);
  }
});

test('un paso nuevo con ${{ }} en su run, que no estaba en ninguna lista, se detecta', () => {
  const mutado = mutar(texto(), 'run: npm test', 'run: echo "${{ github.head_ref }}"');
  assert.throws(() => runsSinExpresiones(mutado), /\$\{\{/);
});

test('control positivo: cada mutación del workflow es detectada', () => {
  const t = texto();
  const mutaciones = {
    'paths en pull_request': mutar(t, /^ {2}pull_request:$/m, '  pull_request:\n    paths:\n      - "009-2026-CEREBRO-IDC/**"'),
    'branches en pull_request': mutar(t, /^ {2}pull_request:$/m, '  pull_request:\n    branches: [main]'),
    'sin paths en push': mutar(t, '.github/workflows/verificar-base-pr.yml"', '.github/workflows/otro.yml"'),
    'condición del candado cambiada': mutar(t, /if: github\.event_name == 'push' \|\| startsWith\(github\.head_ref, 'work\/cerebro-'\)/, "if: github.event_name == 'push'"),
    'compuerta sin always()': mutar(t, 'if: always() && (', 'if: ('),
    'sin timeout': mutar(t, /^ {4}timeout-minutes: \d+\n/m, ''),
    'cache en setup-node': mutar(t, /node-version-file: 009-2026-CEREBRO-IDC\/\.nvmrc/, 'node-version-file: 009-2026-CEREBRO-IDC/.nvmrc\n          cache: npm'),
    'sin prueba por mutación del candado': mutar(t, 'bash 009-2026-CEREBRO-IDC/scripts/ci/candado-datos-reales.test.sh', 'true'),
    'checkout con credenciales': mutar(t, 'persist-credentials: false', 'persist-credentials: true'),
    'compuerta sin env': mutar(t, 'RESULTADOS: ${{ join(needs.*.result, \' \') }}', 'RESULTADOS: x'),
  };
  for (const [nombre, mutado] of Object.entries(mutaciones)) {
    assert.notEqual(problemas(mutado).length, 0, `mutación no detectada: ${nombre}`);
  }
});

// ---- El paso de la compuerta, sacado del YAML y corrido ----------------------------------

function compuerta(resultados) {
  const r = spawnSync('bash', ['-e', '-c', extraerRun(texto(), PASO_COMPUERTA)], {
    env: { PATH: process.env.PATH, RESULTADOS: resultados }, encoding: 'utf8',
  });
  return { status: r.status, salida: `${r.stdout}${r.stderr}` };
}

test('la compuerta pasa solo con success en todos los jobs', () => {
  const r = compuerta('success success');
  assert.equal(r.status, 0, r.salida);
  assert.match(r.salida, /✅ cerebro-gate/);
});

test('la compuerta falla con skipped, failure, cancelled o vacío', () => {
  for (const entrada of ['success skipped', 'skipped skipped', 'failure success', 'success failure', 'cancelled', 'success cancelled', '', '   ']) {
    const r = compuerta(entrada);
    assert.equal(r.status, 1, `«${entrada}» debe fallar: ${r.salida}`);
    assert.doesNotMatch(r.salida, /✅/);
  }
});

test('la compuerta trata RESULTADOS como dato: un valor con $() o comillas no ejecuta nada', () => {
  const r = compuerta('success $(echo pwned) ";echo pwned');
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.salida, /^pwned$/m);
});

const WORKFLOWS = ['cerebro.yml', 'cerebro-frontera.yml', 'verificar-base-pr.yml'];
const textoDe = (archivo) => readFileSync(join(AQUI, '..', '..', '..', '.github', 'workflows', archivo), 'utf8');

test('R2: ningún workflow usa estilo flujo en sus pasos (`- {`, `- [`, `steps: [`): el revisor de run no lo ve', () => {
  for (const archivo of WORKFLOWS) {
    const t = sinComentarios(textoDe(archivo));
    assert.doesNotMatch(t, /^\s*-\s*[{[]/m, archivo);
    assert.doesNotMatch(t, /^\s*steps:\s*[{[]/m, archivo);
    assert.doesNotThrow(() => nombresDePasosConRun(t), archivo);
  }
});

/**
 * Problemas de permisos de un workflow: el bloque `permissions:` de nivel de workflow debe ser
 * exactamente `contents: read`, y ningún job puede declarar `permissions:` con escritura.
 */
function problemasDePermisos(t) {
  const lineas = sinComentarios(t).split('\n');
  const p = [];
  const raiz = lineas.findIndex((l) => /^permissions:/.test(l));
  if (raiz < 0) p.push('falta permissions a nivel del workflow');
  else {
    const cuerpo = [];
    for (const l of lineas.slice(raiz + 1)) {
      if (l.trim() === '') continue;
      if (!/^\s/.test(l)) break;
      cuerpo.push(l.trim());
    }
    if (lineas[raiz].trim() !== 'permissions:' || cuerpo.length !== 1 || cuerpo[0] !== 'contents: read') {
      p.push(`permissions de nivel de workflow debe ser exactamente «contents: read» (hay: ${lineas[raiz].trim()} ${cuerpo.join(' | ')})`);
    }
  }
  lineas.forEach((l, i) => {
    if (!/^\s+permissions:/.test(l)) return;
    const nivel = l.length - l.trimStart().length;
    const bloque = [l];
    for (const sig of lineas.slice(i + 1)) {
      if (sig.trim() !== '' && sig.length - sig.trimStart().length <= nivel) break;
      bloque.push(sig);
    }
    if (/write/.test(bloque.join('\n'))) p.push(`un job declara permissions con escritura: ${bloque.join(' ').replace(/\s+/g, ' ')}`);
  });
  return p;
}

test('R2/R3: los tres workflows: permissions de nivel de workflow = exactamente contents: read, y ningún job con escritura', () => {
  for (const archivo of WORKFLOWS) assert.deepEqual(problemasDePermisos(textoDe(archivo)), [], archivo);
});

test('R3: control positivo de permisos: cada mutación es detectada', () => {
  const base = textoDe('cerebro.yml');
  const mutaciones = {
    'permiso extra en el workflow': mutar(base, /^ {2}contents: read$/m, '  contents: read\n  pull-requests: read'),
    'permiso extra de escritura': mutar(base, /^ {2}contents: read$/m, '  contents: read\n  issues: write'),
    'contents: write': mutar(base, /^ {2}contents: read$/m, '  contents: write'),
    'write-all en el workflow': mutar(base, /^permissions:\n {2}contents: read$/m, 'permissions: write-all'),
    'sin permissions': mutar(base, /^permissions:\n {2}contents: read\n/m, ''),
    'job con permissions de escritura': mutar(base, /^ {4}timeout-minutes: 5$/m, '    timeout-minutes: 5\n    permissions:\n      contents: write'),
    'job con permissions write-all en una línea': mutar(base, /^ {4}timeout-minutes: 5$/m, '    timeout-minutes: 5\n    permissions: write-all'),
  };
  for (const [nombre, mutado] of Object.entries(mutaciones)) {
    assert.notEqual(problemasDePermisos(mutado).length, 0, `mutación no detectada: ${nombre}`);
  }
  assert.deepEqual(problemasDePermisos(mutar(base, /^ {4}timeout-minutes: 5$/m, '    timeout-minutes: 5\n    permissions:\n      contents: read')), [], 'un job con solo lectura es válido');
});
