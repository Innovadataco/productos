// Pruebas de flujo-yaml.mjs: extrae el bloque `run` de un paso de un workflow por su `name:`.
// Falla si el paso no existe, si hay dos con el mismo nombre o si el bloque trae `${{`.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as flujo from './flujo-yaml.mjs';

const { extraerRun } = flujo;

const YAML = [
  'name: ejemplo',
  'jobs:',
  '  uno:',
  '    steps:',
  '      - name: Primero',
  '        run: |',
  '          if [ -n "$X" ]; then',
  '              echo "sangría interna"',
  '          fi',
  '',
  '          echo fin',
  '      - name: Segundo',
  '        env:',
  '          V: ${{ github.base_ref }}',
  '        run: |-',
  '          echo "$V"',
  '      - name: Tercero',
  '        run: echo en-una-linea',
  '      - name: Sin run',
  '        uses: actions/checkout@v4',
  '      - name: Con expresión',
  '        run: |',
  '          echo "${{ github.head_ref }}"',
  '      - name: Repetido',
  '        run: echo a',
  '      - name: Repetido',
  '        run: echo b',
  '',
].join('\n');

test('extrae el bloque y le quita la sangría, conservando la interna y las líneas en blanco', () => {
  const bloque = extraerRun(YAML, 'Primero');
  assert.equal(bloque, 'if [ -n "$X" ]; then\n    echo "sangría interna"\nfi\n\necho fin\n');
});

test('el bloque termina donde empieza el paso siguiente (el env va ANTES del run en este paso)', () => {
  assert.equal(extraerRun(YAML, 'Segundo'), 'echo "$V"\n');
});

// H1: las claves hermanas que vienen DESPUÉS de `run: |` no son parte del bloque.
const H1 = [
  'steps:',
  '  - name: Con hermanas después',
  '    run: |',
  '        echo uno',
  '          echo dos',
  '',
  '        echo tres',
  '    shell: bash',
  '    env:',
  '      A: b',
  '  - name: Siguiente',
  '    run: echo x',
  '',
].join('\n');

test('H1: el run | no arrastra shell:, env: ni otras claves hermanas posteriores; la sangría base es la del bloque', () => {
  assert.equal(extraerRun(H1, 'Con hermanas después'), 'echo uno\n  echo dos\n\necho tres\n');
});

test('H1: el run |- sin más líneas antes de una hermana tampoco la arrastra', () => {
  const y = 'steps:\n  - name: X\n    run: |-\n      echo a\n    working-directory: d\n';
  assert.equal(extraerRun(y, 'X'), 'echo a\n');
});

test('H1: un run | cuyo cuerpo está vacío por tener enseguida una hermana falla', () => {
  const y = 'steps:\n  - name: X\n    run: |\n    shell: bash\n';
  assert.throws(() => extraerRun(y, 'X'), /vacío/);
});

// H2: solo cuenta el `run:` al nivel de las claves hermanas de `name:`.
test('H2: un run: dentro de with: no se toma por el run del paso', () => {
  const y = 'steps:\n  - name: X\n    with:\n      run: otro\n    run: echo real\n';
  assert.equal(extraerRun(y, 'X'), 'echo real\n');
});

test('H2: un run: dentro de env: no se toma por el run del paso', () => {
  const y = 'steps:\n  - name: X\n    env:\n      run: otro\n    run: echo real\n';
  assert.equal(extraerRun(y, 'X'), 'echo real\n');
});

test('H2: un paso que solo tiene run: anidado (en with:/env:) no tiene run', () => {
  const y = 'steps:\n  - name: X\n    with:\n      run: otro\n';
  assert.throws(() => extraerRun(y, 'X'), /no tiene run/);
});

test('H2: dos run: al nivel del paso es un error', () => {
  const y = 'steps:\n  - name: X\n    run: echo a\n    run: echo b\n';
  assert.throws(() => extraerRun(y, 'X'), /más de un run/);
});

// H3: escalares no soportados fallan con error explícito, no se interpretan mal.
test('H3: acepta |, |- y |+ y rechaza >, >-, |2, comillas y | con comentario', () => {
  const con = (valor) => `steps:\n  - name: X\n    run: ${valor}\n      echo a\n`;
  for (const ok of ['|', '|-', '|+']) assert.equal(extraerRun(con(ok), 'X'), 'echo a\n', ok);
  for (const mal of ['>', '>-', '|2', '|-2', '| # comentario', '"echo a"', "'echo a'"]) {
    assert.throws(() => extraerRun(con(mal), 'X'), /no soportado/, mal);
  }
});

test('H3: un run de una línea entre comillas, o sin valor, se rechaza como no soportado', () => {
  assert.throws(() => extraerRun('steps:\n  - name: X\n    run: "echo a"\n', 'X'), /no soportado/);
  assert.throws(() => extraerRun("steps:\n  - name: X\n    run: 'echo a'\n", 'X'), /no soportado/);
  assert.throws(() => extraerRun('steps:\n  - name: X\n    run:\n      echo a\n', 'X'), /no soportado/);
});

test('H3: un escalar plano con comentario « #» se rechaza (el YAML lo recortaría)', () => {
  assert.throws(() => extraerRun('steps:\n  - name: X\n    run: echo a # nota\n', 'X'), /no soportado/);
});

test('H3: un archivo con CRLF da un error claro y no «no existe el paso»', () => {
  const y = 'steps:\n  - name: X\n    run: echo a\n'.split('\n').join('\r\n');
  assert.throws(() => extraerRun(y, 'X'), /CRLF no soportado/);
});

test('acepta un run de una sola línea', () => {
  assert.equal(extraerRun(YAML, 'Tercero'), 'echo en-una-linea\n');
});

test('falla si el paso no existe (el nombre es exacto, sin coincidencias parciales)', () => {
  assert.throws(() => extraerRun(YAML, 'Prim'), /no existe/);
  assert.throws(() => extraerRun(YAML, 'primero'), /no existe/);
});

test('falla si hay dos pasos con el mismo nombre', () => {
  assert.throws(() => extraerRun(YAML, 'Repetido'), /más de un paso/);
});

test('falla si el paso no tiene run', () => {
  assert.throws(() => extraerRun(YAML, 'Sin run'), /no tiene run/);
});

test('falla si el bloque trae una expresión ${{ }} (inyección)', () => {
  assert.throws(() => extraerRun(YAML, 'Con expresión'), /\$\{\{/);
});

test('el nombre puede ir entre comillas en el YAML', () => {
  const y = '    steps:\n      - name: "Con comillas"\n        run: echo ok\n';
  assert.equal(extraerRun(y, 'Con comillas'), 'echo ok\n');
});

// H7: lista de TODOS los pasos con run, para que las pruebas de los workflows no dependan de nombres escritos a mano.
test('H7: nombresDePasosConRun lista todos los pasos con run (también los de bloque) y salta los que no tienen', () => {
  assert.deepEqual(flujo.nombresDePasosConRun(YAML), [
    'Primero', 'Segundo', 'Tercero', 'Con expresión', 'Repetido', 'Repetido',
  ]);
});

test('H7: cuentaRuns cuenta cada clave run: de paso, con o sin name, para detectar pasos sin nombre', () => {
  assert.equal(flujo.cuentaRuns(YAML), 6);
  assert.equal(flujo.cuentaRuns('steps:\n  - run: echo a\n  - name: X\n    run: echo b\n'), 2);
});

// Ronda 2
test('R2: un run plano seguido de una línea más sangrada (continuación) se rechaza como no soportado', () => {
  const y = 'steps:\n  - name: X\n    run: echo a\n      && rm -rf b\n';
  assert.throws(() => extraerRun(y, 'X'), /no soportado/);
  const ok = 'steps:\n  - name: X\n    run: echo a\n\n  - name: Y\n    run: echo b\n';
  assert.equal(extraerRun(ok, 'X'), 'echo a\n');
});

test('R2: el estilo flujo (- { name: X, run: ... }, - [ ... ], steps: [ ... ]) se rechaza con un error claro', () => {
  const casos = [
    'steps:\n  - { name: X, run: echo "${{ github.head_ref }}" }\n',
    'steps:\n  - [a, b]\n',
    'steps: [ { name: X, run: echo a } ]\n',
  ];
  for (const y of casos) {
    assert.throws(() => extraerRun(y, 'X'), /estilo flujo no soportado/, y);
    assert.throws(() => flujo.nombresDePasosConRun(y), /estilo flujo no soportado/, y);
  }
});

test('R2: cuentaRuns solo cuenta los run: a la sangría de las claves del paso (no los de env:/with: ni los de un heredoc)', () => {
  const y = [
    'steps:',
    '  - name: A',
    '    env:',
    '      run: otro',
    '    run: |',
    '      cat <<EOF',
    '      run: dentro del heredoc',
    '      EOF',
    '  - name: B',
    '    with:',
    '      run: otro',
    '    run: echo b',
    '  - run: echo c',
    '',
  ].join('\n');
  assert.equal(flujo.cuentaRuns(y), 3);
});
