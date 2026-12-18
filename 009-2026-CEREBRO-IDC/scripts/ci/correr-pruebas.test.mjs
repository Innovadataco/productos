// Pruebas del corredor de pruebas de 009 (candado: no hay verde vacío en CI).
// Cada caso arma una raíz temporal con archivos *.test.mjs inventados y comprueba que el
// corredor falle donde debe (0 archivos, 0 pruebas, fallo, skip/todo, falta una obligatoria,
// Node distinto del .nvmrc) y pase cuando todo está bien.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, readFileSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { crearTemporales } from './temporales.mjs';
import * as corredor from './correr-pruebas.mjs';

const { correr, buscarPruebas, matarGrupo, OBLIGATORIAS, OPCIONES_DE_PROCESO } = corredor;

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ_009 = join(AQUI, '..', '..');
const CORREDOR = join(AQUI, 'correr-pruebas.mjs');
const MAYOR_ACTUAL = String(process.versions.node.split('.')[0]);
const tmp = crearTemporales();

after(() => tmp.cerrar());

const CON_UNA = "import test from 'node:test';\ntest('uno', () => {});\n";

/** Crea una raíz temporal con `archivos` ({ruta: contenido}) y un .nvmrc (por omisión, el Node actual). */
function crearRaiz(archivos, nvmrc = `${MAYOR_ACTUAL}\n`) {
  const raiz = tmp.crear('corredor');
  if (nvmrc !== null) writeFileSync(join(raiz, '.nvmrc'), nvmrc);
  for (const [ruta, contenido] of Object.entries(archivos)) {
    mkdirSync(dirname(join(raiz, ruta)), { recursive: true });
    writeFileSync(join(raiz, ruta), contenido);
  }
  return raiz;
}

const conMensaje = (res, fragmento) =>
  assert.ok(res.errores.some((e) => e.includes(fragmento)), `esperaba «${fragmento}» en: ${JSON.stringify(res.errores)}`);

test('falla cuando no hay ningún archivo de prueba (CLI sale con 1)', () => {
  const raiz = crearRaiz({});
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'no hay archivos');
  const cli = spawnSync(process.execPath, [CORREDOR, '--raiz', raiz, '--obligatorias', ''], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
});

test('falla cuando un archivo no tiene ninguna prueba (0 pruebas = rojo)', () => {
  const raiz = crearRaiz({ 'a.test.mjs': "import test from 'node:test';\n" });
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, '0 pruebas');
});

test('falla cuando un archivo solo tiene un describe vacío', () => {
  const raiz = crearRaiz({ 'a.test.mjs': "import { describe } from 'node:test';\ndescribe('g', () => {});\n" });
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, '0 pruebas');
});

test('falla cuando una prueba falla', () => {
  const raiz = crearRaiz({
    'a.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('mala', () => assert.equal(1, 2));\n",
  });
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'fallaron');
});

test('falla con pruebas saltadas (skip) o pendientes (todo)', () => {
  const skip = crearRaiz({ 'a.test.mjs': `${CON_UNA}test('s', { skip: true }, () => {});\n` });
  const todo = crearRaiz({ 'a.test.mjs': `${CON_UNA}test('t', { todo: true }, () => {});\n` });
  const rSkip = correr({ raiz: skip, obligatorias: [] });
  const rTodo = correr({ raiz: todo, obligatorias: [] });
  assert.equal(rSkip.ok, false);
  conMensaje(rSkip, 'saltadas');
  assert.equal(rTodo.ok, false);
  conMensaje(rTodo, 'pendientes');
});

test('falla cuando falta una prueba obligatoria de la lista', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const res = correr({ raiz, obligatorias: ['a.test.mjs', 'falta.test.mjs'] });
  assert.equal(res.ok, false);
  conMensaje(res, 'falta la prueba obligatoria: falta.test.mjs');
});

test('falla cuando el Node que corre no es el mayor del .nvmrc, o no hay .nvmrc', () => {
  const otro = String(Number(MAYOR_ACTUAL) + 1);
  const distinto = correr({ raiz: crearRaiz({ 'a.test.mjs': CON_UNA }, `v${otro}\n`), obligatorias: [] });
  assert.equal(distinto.ok, false);
  conMensaje(distinto, 'Node');
  const sin = correr({ raiz: crearRaiz({ 'a.test.mjs': CON_UNA }, null), obligatorias: [] });
  assert.equal(sin.ok, false);
  conMensaje(sin, '.nvmrc');
});

test('pasa y cuenta las pruebas cuando todo está bien (CLI sale con 0)', () => {
  const dos = "import test from 'node:test';\ntest('a', () => {});\ntest('b', () => {});\n";
  const raiz = crearRaiz({ 'a.test.mjs': dos, 'sub/b.test.mjs': CON_UNA });
  const res = correr({ raiz, obligatorias: ['a.test.mjs'] });
  assert.deepEqual(res.errores, []);
  assert.equal(res.ok, true);
  assert.equal(res.totalPruebas, 3);
  const cli = spawnSync(process.execPath, [CORREDOR, '--raiz', raiz, '--obligatorias', 'a.test.mjs'], { encoding: 'utf8' });
  assert.equal(cli.status, 0);
  assert.match(cli.stdout, /3 pruebas en 2 archivos/);
});

test('package.json apunta a los guardianes (lint y corredor) y no trae dependencias', () => {
  const pkg = JSON.parse(readFileSync(join(RAIZ_009, 'package.json'), 'utf8'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.scripts.test, 'node scripts/ci/correr-pruebas.mjs');
  assert.equal(pkg.scripts.lint, 'bash scripts/ci/lint.sh');
  assert.equal(pkg.engines.node, '>=22 <23');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(readFileSync(join(RAIZ_009, '.nvmrc'), 'utf8').trim(), '22');
});

test('la lista obligatoria incluye las nueve pruebas guardianas, sin repetidos', () => {
  const nueve = [
    'scripts/ci/correr-pruebas.test.mjs', 'scripts/ci/pruebas-shell.test.mjs', 'scripts/ci/verificar-base.test.mjs',
    'scripts/ci/flujo-yaml.test.mjs', 'scripts/ci/frontera-009.test.mjs', 'scripts/ci/cerebro-yml.test.mjs',
    'pruebas/sin-nombre-dueno.test.mjs', 'pruebas/recolector/nombre-dueno-no-fuga.test.mjs',
    'pruebas/agents-estructura.test.mjs',
  ];
  assert.equal(OBLIGATORIAS.length, nueve.length);
  for (const ruta of nueve) {
    assert.ok(OBLIGATORIAS.includes(ruta), `falta en OBLIGATORIAS: ${ruta}`);
  }
  assert.equal(new Set(OBLIGATORIAS).size, OBLIGATORIAS.length, 'hay rutas repetidas');
});

// ---- H6: detalle del fallo, errores del corredor, archivos ocultos y orden ---------------------

const FALLA_CON_MENSAJE =
  "import test from 'node:test';\nimport assert from 'node:assert/strict';\n" +
  "test('mala', () => assert.equal(1, 2, 'MENSAJE-UNICO-ASERCION'));\n";

/** `node` falso (script sh) que imprime `tap` y sale con `codigo`: para casos que el Node real no produce. */
function nodeFalso(tap, codigo, antes = '') {
  const dir = tmp.crear('nodefalso');
  const ruta = join(dir, 'node-falso');
  writeFileSync(ruta, `#!/bin/sh\n${antes}\ncat <<'FIN'\n${tap}FIN\nexit ${codigo}\n`);
  chmodSync(ruta, 0o755);
  return ruta;
}
const RESUMEN = (tests, pass, fail) =>
  `# tests ${tests}\n# suites 0\n# pass ${pass}\n# fail ${fail}\n# cancelled 0\n# skipped 0\n# todo 0\n`;

test('H6: la salida de un fallo trae el «not ok», el mensaje de la aserción, el status y la etiqueta ✗', () => {
  const raiz = crearRaiz({ 'a.test.mjs': FALLA_CON_MENSAJE });
  const cli = spawnSync(process.execPath, [CORREDOR, '--raiz', raiz, '--obligatorias', ''], { encoding: 'utf8' });
  const todo = `${cli.stdout}\n${cli.stderr}`;
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /^✗ a\.test\.mjs: /m, 'el archivo con pruebas fallidas debe llevar ✗');
  assert.match(todo, /not ok 1 - mala/);
  assert.match(todo, /MENSAJE-UNICO-ASERCION/);
  assert.match(todo, /status=1 signal=ninguna/);
});

test('H6: el detalle del fallo está acotado a 40 líneas', () => {
  const muchas = "import test from 'node:test';\nimport assert from 'node:assert/strict';\n" +
    Array.from({ length: 30 }, (_, i) => `test('m${i}', () => assert.equal(1, 2));`).join('\n') + '\n';
  const raiz = crearRaiz({ 'a.test.mjs': muchas });
  const cli = spawnSync(process.execPath, [CORREDOR, '--raiz', raiz, '--obligatorias', ''], { encoding: 'utf8' });
  const detalle = cli.stderr.split('\n').filter((l) => !l.startsWith('❌'));
  assert.ok(detalle.length <= 60, `detalle sin acotar: ${detalle.length} líneas`);
  assert.match(cli.stderr, /líneas más/);
});

test('H6: un node inexistente da error del corredor (rama r.error), no una excepción', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const res = correr({ raiz, obligatorias: [], node: join(tmpdir(), 'no-existe-este-node') });
  assert.equal(res.ok, false);
  conMensaje(res, 'no se pudo correr');
});

test('H6: código distinto de 0 con TAP limpio es rojo y dice el código', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const res = correr({ raiz, obligatorias: [], node: nodeFalso(RESUMEN(1, 1, 0), 3) });
  assert.equal(res.ok, false);
  conMensaje(res, 'terminó con código 3');
});

test('H6: process.exitCode = 1 en un after() también deja el corredor en rojo', () => {
  const raiz = crearRaiz({ 'a.test.mjs': "import test, { after } from 'node:test';\ntest('uno', () => {});\nafter(() => { process.exitCode = 1; });\n" });
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'terminó con código 1');
});

test('H6: los contadores TAP son los de la ÚLTIMA coincidencia, no los de una línea anterior', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const tap = `${RESUMEN(9, 0, 9)}${RESUMEN(1, 1, 0)}`;
  const res = correr({ raiz, obligatorias: [], node: nodeFalso(tap, 0) });
  assert.deepEqual(res.errores, []);
  assert.equal(res.totalPruebas, 1);
});

test('H6: un .nvmrc ilegible (es una carpeta) dice «no se pudo leer», no «falta»', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA }, null);
  mkdirSync(join(raiz, '.nvmrc'));
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'no se pudo leer el .nvmrc');
  assert.ok(!res.errores.some((e) => e.includes('falta el archivo')), JSON.stringify(res.errores));
});

test('H6: un *.test.js, *.test.cjs, *.test.ts o *.test.mts dentro de 009 es rojo (no se queda fuera en silencio)', () => {
  for (const nombre of ['x.test.js', 'sub/x.test.cjs', 'sub/hondo/x.test.ts', 'x.test.mts']) {
    const raiz = crearRaiz({ 'a.test.mjs': CON_UNA, [nombre]: 'x\n' });
    const res = correr({ raiz, obligatorias: [] });
    assert.equal(res.ok, false, nombre);
    conMensaje(res, nombre);
  }
  const ignorado = crearRaiz({ 'a.test.mjs': CON_UNA, 'node_modules/p/x.test.js': 'x\n', '.git/x.test.ts': 'x\n' });
  assert.equal(correr({ raiz: ignorado, obligatorias: [] }).ok, true);
});

test('H6: la lista de archivos sale en orden por código (no por locale) y es determinista', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA, 'B.test.mjs': CON_UNA, 'é.test.mjs': CON_UNA, 'sub/c.test.mjs': CON_UNA, 'Z/d.test.mjs': CON_UNA });
  assert.deepEqual(buscarPruebas(raiz), ['B.test.mjs', 'Z/d.test.mjs', 'a.test.mjs', 'sub/c.test.mjs', 'é.test.mjs']);
});

test('H6: correr no lanza si no puede recorrer la raíz: devuelve un error del corredor', () => {
  const res = correr({ raiz: join(tmpdir(), 'cerebro-no-existe-esta-raiz'), obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'no se pudo recorrer');
});

test('R2: con un timeout inyectado, un hijo colgado se corta con SIGKILL y el corredor vuelve en menos de 5 s', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const dir = tmp.crear('nodelento');
  const lento = join(dir, 'node-lento');
  writeFileSync(lento, '#!/bin/sh\nexec sleep 30\n');
  chmodSync(lento, 0o755);
  const t0 = Date.now();
  const res = correr({ raiz, obligatorias: [], node: lento, tiempoMaximoMs: 300 });
  assert.ok(Date.now() - t0 < 5000, `tardó ${Date.now() - t0} ms`);
  assert.equal(res.ok, false);
  assert.equal(res.archivos[0].signal, 'SIGKILL');
  conMensaje(res, 'SIGKILL');
});

test('R2: OBLIGATORIAS está congelada', () => {
  assert.ok(Object.isFrozen(OBLIGATORIAS));
});

test('R2: opciones del proceso: SIGKILL y maxBuffer de 64 MiB', () => {
  assert.equal(OPCIONES_DE_PROCESO.killSignal, 'SIGKILL');
  assert.equal(OPCIONES_DE_PROCESO.maxBuffer, 64 * 1024 * 1024);
});

test('R2: pruebas ocultas de más formatos (.test.tsx, .test.jsx y .spec.*) dan rojo', () => {
  for (const nombre of ['x.test.tsx', 'x.test.jsx', 'x.spec.mjs', 'x.spec.js', 'x.spec.cjs', 'x.spec.ts', 'x.spec.mts', 'sub/x.spec.tsx', 'x.spec.jsx']) {
    const raiz = crearRaiz({ 'a.test.mjs': CON_UNA, [nombre]: 'x\n' });
    const res = correr({ raiz, obligatorias: [] });
    assert.equal(res.ok, false, nombre);
    conMensaje(res, nombre);
  }
});

test('R2: un symlink con nombre de prueba (a un .test.mjs o a lo que sea) da rojo, no se ignora', () => {
  for (const enlace of ['b.test.mjs', 'c.test.js', 'd.spec.ts']) {
    const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
    symlinkSync('a.test.mjs', join(raiz, enlace));
    const res = correr({ raiz, obligatorias: [] });
    assert.equal(res.ok, false, enlace);
    conMensaje(res, `${enlace}: enlace simbólico`);
  }
});

test('R2: --raiz u --obligatorias sin valor, o seguidos de otra opción, dan un error claro (y un valor vacío sí vale)', () => {
  // cwd en un temporal y CEREBRO_PROFUNDIDAD puesta: si la validación de argumentos se rompiera,
  // el corredor toparía con la salvaguarda («corredor anidado») en vez de correr el 009 real otra vez.
  const cwd = tmp.crear('cwd');
  const cli = (...args) => spawnSync(process.execPath, [CORREDOR, ...args], {
    encoding: 'utf8', cwd, env: { PATH: process.env.PATH, CEREBRO_PROFUNDIDAD: '1' },
  });
  for (const args of [['--raiz'], ['--obligatorias'], ['--raiz', '--obligatorias', 'x'], ['--obligatorias', '--raiz', '.']]) {
    const r = cli(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /❌ la opción --(raiz|obligatorias) requiere un valor/, `${args.join(' ')}: ${r.stderr}`);
    assert.doesNotMatch(r.stderr, /at .*\.mjs:\d+/, 'sin traza de pila');
  }
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  assert.equal(cli('--raiz', raiz, '--obligatorias', '').status, 0);
});

/** Corre `fn` con CEREBRO_PROFUNDIDAD = `valor` (undefined la quita) y la restaura siempre. */
function conProfundidad(valor, fn) {
  const antes = process.env.CEREBRO_PROFUNDIDAD;
  if (valor === undefined) delete process.env.CEREBRO_PROFUNDIDAD; else process.env.CEREBRO_PROFUNDIDAD = valor;
  try { return fn(); } finally {
    if (antes === undefined) delete process.env.CEREBRO_PROFUNDIDAD; else process.env.CEREBRO_PROFUNDIDAD = antes;
  }
}

test('R3: con CEREBRO_PROFUNDIDAD puesta, correr sobre RAIZ_009 (o una carpeta que la contiene) da «corredor anidado» y no ejecuta NADA', () => {
  const marca = join(tmp.crear('marca'), 'llamado');
  const falso = nodeFalso(RESUMEN(1, 1, 0), 0, `echo llamado >> ${marca}`);
  for (const raiz of [RAIZ_009, join(RAIZ_009, '..'), join(RAIZ_009, '..', '..')]) {
    const res = conProfundidad('1', () => correr({ raiz, node: falso }));
    assert.equal(res.ok, false, raiz);
    conMensaje(res, 'corredor anidado');
    assert.deepEqual(res.archivos, []);
  }
  assert.ok(!existsSync(marca), 'se llamó a node: el corredor anidado ejecutó pruebas');
});

test('R3: la salvaguarda no estorba en una raíz ajena a 009, ni sin la variable', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  assert.equal(conProfundidad('1', () => correr({ raiz, obligatorias: [] })).ok, true);
  assert.equal(conProfundidad(undefined, () => correr({ raiz, obligatorias: [] })).ok, true);
});

test('R3: el hijo recibe CEREBRO_PROFUNDIDAD = n + 1 (1 si el padre no la tenía)', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  for (const [padre, esperado] of [[undefined, '1'], ['1', '2'], ['4', '5']]) {
    const salida = join(tmp.crear('prof'), 'valor');
    const falso = nodeFalso(RESUMEN(1, 1, 0), 0, `echo "$CEREBRO_PROFUNDIDAD" > ${salida}`);
    conProfundidad(padre, () => correr({ raiz, obligatorias: [], node: falso }));
    assert.equal(readFileSync(salida, 'utf8').trim(), esperado, `padre=${padre}`);
  }
});

test('R3: tras el timeout no sobrevive ningún proceso: ni el `node --test` ni el archivo de prueba colgado (nieto)', () => {
  const pidArchivo = join(tmp.crear('pid'), 'nieto.pid');
  const colgado = `import test from 'node:test';\nimport { writeFileSync } from 'node:fs';\n` +
    `writeFileSync(${JSON.stringify(pidArchivo)}, String(process.pid));\n` +
    `test('cuelga', () => { setInterval(() => {}, 1000); return new Promise(() => {}); });\n`;
  const raiz = crearRaiz({ 'h.test.mjs': colgado });
  const res = correr({ raiz, obligatorias: [], tiempoMaximoMs: 1500 });
  assert.equal(res.ok, false);
  const pid = Number(readFileSync(pidArchivo, 'utf8'));
  assert.ok(pid > 0, 'el nieto no escribió su PID');
  const vivo = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const limite = Date.now() + 2000;
  while (vivo() && Date.now() < limite) spawnSync('sleep', ['0.1']);
  if (vivo()) { process.kill(pid, 'SIGKILL'); assert.fail(`el nieto ${pid} sobrevivió al timeout`); }
});

test('R3: un symlink a una carpeta da rojo aunque su nombre no sea de prueba', () => {
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA, 'real/x.test.mjs': CON_UNA });
  symlinkSync('real', join(raiz, 'atajo'));
  const res = correr({ raiz, obligatorias: [] });
  assert.equal(res.ok, false);
  conMensaje(res, 'atajo: enlace simbólico');
});

// ---- Ronda 4 ------------------------------------------------------------------------------------

test('R4: el grupo del hijo se mata aunque NO intervenga --test-timeout (node falso: un nieto en segundo plano y el hijo colgado)', () => {
  const pidArchivo = join(tmp.crear('pid4'), 'nieto.pid');
  const dir = tmp.crear('nodefalso4');
  const falso = join(dir, 'node-falso');
  writeFileSync(falso, `#!/bin/sh\nsleep 60 &\necho $! > ${pidArchivo}\nexec sleep 30\n`);
  chmodSync(falso, 0o755);
  const raiz = crearRaiz({ 'a.test.mjs': CON_UNA });
  const t0 = Date.now();
  const res = correr({ raiz, obligatorias: [], node: falso, tiempoMaximoMs: 500 });
  assert.ok(Date.now() - t0 < 5000, `tardó ${Date.now() - t0} ms`);
  assert.equal(res.ok, false);
  const pid = Number(readFileSync(pidArchivo, 'utf8'));
  assert.ok(pid > 1, 'el nieto no escribió su PID');
  const vivo = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const limite = Date.now() + 2000;
  while (vivo() && Date.now() < limite) spawnSync('sleep', ['0.1']);
  if (vivo()) { process.kill(pid, 'SIGKILL'); assert.fail(`el nieto ${pid} sobrevivió: no se mató el grupo`); }
});

test('R4: matarGrupo no mata nada con pid 1, 0, negativo, undefined, NaN o no entero', () => {
  const llamadas = [];
  const matar = (...args) => { llamadas.push(args); };
  for (const pid of [1, 0, -5, undefined, null, NaN, 1.5, '123']) matarGrupo(pid, matar);
  assert.deepEqual(llamadas, []);
  matarGrupo(4242, matar);
  assert.deepEqual(llamadas, [[-4242, 'SIGKILL']]);
});

test('R4: matarGrupo traga solo ESRCH y EPERM; cualquier otro error se relanza', () => {
  const falla = (code) => () => { throw Object.assign(new Error(code), { code }); };
  assert.doesNotThrow(() => matarGrupo(4242, falla('ESRCH')));
  assert.doesNotThrow(() => matarGrupo(4242, falla('EPERM')));
  assert.throws(() => matarGrupo(4242, falla('EINVAL')), /EINVAL/);
});
