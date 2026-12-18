// Corredor de pruebas de 009 · candado «no hay verde vacío» de CI (npm test).
// Busca los *.test.mjs de 009 y corre cada archivo con `node --test` (reporter TAP).
// Falla si: no hay archivos; falta una prueba obligatoria; un archivo tiene 0 pruebas;
// hay pruebas falladas, canceladas, saltadas o pendientes; el código de salida no es 0;
// existe un *.test.js, *.test.cjs, *.test.ts o *.test.mts (no se corren: no quedan fuera en
// silencio); no se puede recorrer la carpeta o leer el .nvmrc; o el Node no es el mayor del .nvmrc.
// Ante un fallo muestra el detalle: líneas `not ok` y su bloque de error del TAP (40 líneas como
// máximo), el stderr acotado, y `status` y `signal` del proceso.
//
// SALVAGUARDAS: el corredor pasa CEREBRO_PROFUNDIDAD=<n+1> a cada hijo; si la variable ya viene
// puesta y la raíz es la de 009 o la contiene, se niega («corredor anidado»): una prueba que lance
// el corredor sobre 009 no puede entrar en recursión. Cada archivo corre en su propio grupo de
// procesos (`detached`) y, tras el timeout o al terminar, se mata el grupo entero; además Node recibe
// `--test-timeout` (menor que el de spawnSync) para cortar la prueba colgada. Todo enlace simbólico
// dentro de la raíz da rojo (no se sigue).
// Límites de esas salvaguardas: la de recursión es de buena fe (un hijo lanzado con un entorno limpio,
// sin CEREBRO_PROFUNDIDAD, la evade, y una raíz DENTRO de 009 no se bloquea); y `detached` deja al hijo
// fuera del Ctrl-C de la terminal: en local, un Ctrl-C no lo corta hasta que venza su `--test-timeout`.
//
// LÍMITE CONOCIDO: un `process.exit(0)` a mitad de un archivo oculta las pruebas siguientes de
// ese archivo (Node sale sin correrlas y el TAP queda limpio). Lo que no se ejecuta no se cuenta:
// los guardianes obligatorios y el conteo de pruebas por archivo lo acotan, pero no lo eliminan.
//
// Uso: node scripts/ci/correr-pruebas.mjs [--raiz <carpeta>] [--obligatorias <a,b,...>]
// (las opciones existen para probar el corredor; el CI lo llama sin ellas).
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ_009 = resolve(AQUI, '..', '..');
const CARPETAS_IGNORADAS = new Set(['node_modules', '.git']);
const TIEMPO_MAXIMO_MS = 120_000;
const MAXIMO_LINEAS_DETALLE = 40;
const MAXIMO_CARACTERES_STDERR = 2_000;
const ES_PRUEBA_OCULTA = /\.(test|spec)\.(js|cjs|ts|mts|tsx|jsx)$|\.spec\.mjs$/;

/** Opciones del proceso hijo: tope de tiempo, corte sin posibilidad de ignorarlo y búfer explícito. */
export const OPCIONES_DE_PROCESO = Object.freeze({
  timeout: TIEMPO_MAXIMO_MS,
  killSignal: 'SIGKILL',
  maxBuffer: 64 * 1024 * 1024,
});

/**
 * Pruebas que SIEMPRE deben existir (rutas relativas a la raíz de 009).
 * Lista única: cada frente que agrega un guardián de CI lo suma aquí.
 */
export const OBLIGATORIAS = Object.freeze([
  'scripts/ci/correr-pruebas.test.mjs',
  'scripts/ci/pruebas-shell.test.mjs',
  'scripts/ci/verificar-base.test.mjs',
  'scripts/ci/flujo-yaml.test.mjs',
  'scripts/ci/frontera-009.test.mjs',
  'scripts/ci/cerebro-yml.test.mjs',
  'pruebas/sin-nombre-dueno.test.mjs',
  'pruebas/recolector/nombre-dueno-no-fuga.test.mjs',
  'pruebas/agents-estructura.test.mjs',
]);

const porCodigo = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Archivos y enlaces simbólicos bajo `raiz` (sin node_modules ni .git), con rutas relativas y «/»,
 * ordenados por código. Los enlaces no se siguen: se listan aparte para poder rechazar los que
 * tienen nombre de prueba.
 */
function listarArchivos(raiz) {
  const archivos = [];
  const enlaces = [];
  const rel = (dir, e) => relative(raiz, join(dir, e.name)).split('\\').join('/');
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && !CARPETAS_IGNORADAS.has(e.name)) recorrer(join(dir, e.name));
      else if (e.isFile()) archivos.push(rel(dir, e));
      else if (e.isSymbolicLink()) enlaces.push(rel(dir, e));
    }
  };
  recorrer(raiz);
  return { archivos: archivos.sort(porCodigo), enlaces: enlaces.sort(porCodigo) };
}

/** Lista (ordenada por código, no por locale) de los *.test.mjs bajo `raiz`. Lanza si no puede recorrer. */
export function buscarPruebas(raiz) {
  return listarArchivos(raiz).archivos.filter((r) => r.endsWith('.test.mjs'));
}

/** Errores de pruebas que este corredor NO corre (otros formatos, *.spec.*) y de todo enlace simbólico. */
function erroresDeOcultas({ archivos, enlaces }) {
  return [
    ...archivos.filter((r) => ES_PRUEBA_OCULTA.test(r)).map((r) =>
      `${r}: este corredor solo corre *.test.mjs; renómbrela o agregue su corredor (no se corre en silencio)`),
    ...enlaces.map((r) => `${r}: enlace simbólico (no se sigue ni se corre; use un archivo o carpeta real)`),
  ];
}

/** Lee un contador del resumen TAP (`# tests 3`): la ÚLTIMA coincidencia; null si no está. */
function contador(salida, nombre) {
  const todas = [...salida.matchAll(new RegExp(`^# ${nombre} (\\d+)\\s*$`, 'gm'))];
  return todas.length > 0 ? Number(todas[todas.length - 1][1]) : null;
}

/** Líneas `not ok` del TAP con su bloque de error (hasta la siguiente prueba), acotadas. */
function detalleDeFallo(salida) {
  const detalle = [];
  let dentro = false;
  for (const linea of salida.split('\n')) {
    if (/^\s*not ok /.test(linea)) dentro = true;
    else if (/^\s*(ok \d|#|1\.\.)/.test(linea)) dentro = false;
    if (dentro) detalle.push(linea);
  }
  if (detalle.length <= MAXIMO_LINEAS_DETALLE) return detalle;
  const resto = detalle.length - MAXIMO_LINEAS_DETALLE;
  return [...detalle.slice(0, MAXIMO_LINEAS_DETALLE), `… (${resto} líneas más)`];
}

/** Líneas para mostrar de un archivo que falló: `not ok` + bloque de error, stderr acotado, status y signal. */
function lineasDeDetalle(a) {
  const lineas = [...(a.detalle ?? [])];
  if (a.stderr) lineas.push('stderr:', ...a.stderr.slice(0, MAXIMO_CARACTERES_STDERR).split('\n'));
  if (a.status !== 0) lineas.push(`proceso: status=${a.status} signal=${a.signal ?? 'ninguna'}`);
  return lineas.map((l) => `    ${l}`);
}

/** Cuántos «ok N - <ruta del archivo>» de primer nivel hay: Node cuenta el archivo sin pruebas como 1. */
function pruebasFantasma(salida, rutas) {
  const lineas = salida.split('\n').filter((l) => /^(not )?ok \d+ - /.test(l));
  return lineas.filter((l) => rutas.has(l.replace(/^(not )?ok \d+ - /, ''))).length;
}

/** Nivel de anidamiento del corredor actual (0 si no viene CEREBRO_PROFUNDIDAD). */
function profundidadActual() {
  const n = Number(process.env.CEREBRO_PROFUNDIDAD);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/**
 * Mata el grupo de procesos de `pid` (nietos que sobrevivieron). No hace nada si `pid` no es un entero
 * mayor que 1 (0, 1 o negativos apuntarían a otros grupos). Solo traga ESRCH (ya no queda ninguno)
 * y EPERM; otro error se relanza. `matar` se inyecta para probarlo sin matar procesos reales.
 */
export function matarGrupo(pid, matar = process.kill) {
  if (!Number.isInteger(pid) || pid <= 1) return;
  try {
    matar(-pid, 'SIGKILL');
  } catch (e) {
    if (e.code !== 'ESRCH' && e.code !== 'EPERM') throw e;
  }
}

/** True si `raiz` es la carpeta de 009 o la contiene (con rutas reales): correr ahí desde un corredor sería recursión. */
function apuntaA009(raiz) {
  const real = (ruta) => { try { return realpathSync(ruta); } catch { return resolve(ruta); } };
  const rel = relative(real(raiz), real(RAIZ_009));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Corre un archivo de pruebas y devuelve su resumen (o un error legible). */
function correrArchivo(raiz, ruta, node, tiempoMaximoMs) {
  const abs = join(raiz, ruta);
  const { NODE_TEST_CONTEXT: _heredado, ...base } = process.env; // si se hereda, el hijo no imprime TAP
  const env = { ...base, CEREBRO_PROFUNDIDAD: String(profundidadActual() + 1) };
  // Node corta la prueba colgada antes que spawnSync (80 % del tiempo); `detached` da al hijo su propio
  // grupo de procesos para matarlo entero (nietos incluidos) cuando spawnSync ya volvió.
  const corteDeNode = Math.max(1, Math.floor(tiempoMaximoMs * 0.8));
  const r = spawnSync(node, ['--test', `--test-timeout=${corteDeNode}`, '--test-reporter=tap', abs], {
    cwd: raiz, env, encoding: 'utf8', ...OPCIONES_DE_PROCESO, timeout: tiempoMaximoMs, detached: true,
  });
  matarGrupo(r.pid);
  const salida = r.stdout ?? '';
  const totales = Object.fromEntries(
    ['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map((n) => [n, contador(salida, n)]),
  );
  const comun = { ruta, status: r.status, signal: r.signal, stderr: (r.stderr ?? '').trim(), detalle: detalleDeFallo(salida) };
  if (r.error) return { ...comun, error: `no se pudo correr: ${r.error.message}${r.signal ? ` (señal ${r.signal})` : ''}` };
  if (Object.values(totales).some((v) => v === null)) return { ...comun, error: 'no se pudo leer el resumen TAP' };
  try {
    const rutas = new Set([abs, ruta, resolve(abs), realpathSync(abs)]);
    return { ...comun, ...totales, pruebas: totales.tests - pruebasFantasma(salida, rutas) };
  } catch (e) {
    return { ...comun, error: `no se pudo resolver la ruta del archivo: ${e.message}` };
  }
}

/** Errores de un archivo ya corrido (lista vacía si está bien). */
function erroresDeArchivo(a) {
  if (a.error) return [`${a.ruta}: ${a.error}`];
  const errores = [];
  if (a.pruebas <= 0) errores.push(`${a.ruta}: 0 pruebas (un archivo sin pruebas no cuenta)`);
  if (a.fail > 0) errores.push(`${a.ruta}: ${a.fail} prueba(s) fallaron`);
  if (a.cancelled > 0) errores.push(`${a.ruta}: ${a.cancelled} prueba(s) canceladas`);
  if (a.skipped > 0) errores.push(`${a.ruta}: ${a.skipped} prueba(s) saltadas (skip)`);
  if (a.todo > 0) errores.push(`${a.ruta}: ${a.todo} prueba(s) pendientes (todo)`);
  if (a.status !== 0) errores.push(`${a.ruta}: node terminó con código ${a.status}${a.signal ? ` (señal ${a.signal})` : ''}`);
  return errores;
}

/** Error si el mayor de Node que corre no es el del .nvmrc (o si no hay .nvmrc). */
function errorDeNode(raiz) {
  let texto;
  try {
    texto = readFileSync(join(raiz, '.nvmrc'), 'utf8');
  } catch (e) {
    return e.code === 'ENOENT' ? 'falta el archivo .nvmrc' : `no se pudo leer el .nvmrc: ${e.message}`;
  }
  const m = /^v?(\d+)/.exec(texto.trim());
  if (!m) return `el .nvmrc no tiene un número de versión válido: «${texto.trim()}»`;
  const actual = process.versions.node.split('.')[0];
  return actual === m[1] ? null : `el Node que corre (v${process.versions.node}) no es el del .nvmrc (${m[1]})`;
}

/**
 * Corre todas las pruebas de `raiz`. No lanza (los fallos de lectura del disco salen como errores
 * del corredor): devuelve { ok, errores, archivos, totalPruebas }.
 * @param {{raiz?: string, obligatorias?: string[], node?: string, tiempoMaximoMs?: number}} [opciones]
 */
export function correr({ raiz = RAIZ_009, obligatorias = OBLIGATORIAS, node = process.execPath, tiempoMaximoMs = OPCIONES_DE_PROCESO.timeout } = {}) {
  const errores = [];
  if (profundidadActual() > 0 && apuntaA009(raiz)) {
    return {
      ok: false, archivos: [], totalPruebas: 0,
      errores: [`corredor anidado: CEREBRO_PROFUNDIDAD=${profundidadActual()} y la raíz ${raiz} es 009 o la contiene; no se corre (recursión)`],
    };
  }
  const nodeMal = errorDeNode(raiz);
  if (nodeMal) errores.push(nodeMal);

  let todos;
  try {
    todos = listarArchivos(raiz);
  } catch (e) {
    return { ok: false, errores: [...errores, `no se pudo recorrer ${raiz}: ${e.message}`], archivos: [], totalPruebas: 0 };
  }
  errores.push(...erroresDeOcultas(todos));
  const rutas = todos.archivos.filter((r) => r.endsWith('.test.mjs'));
  if (rutas.length === 0) errores.push('no hay archivos *.test.mjs: un verde sin pruebas no vale');
  for (const o of obligatorias) {
    if (!rutas.includes(o)) errores.push(`falta la prueba obligatoria: ${o}`);
  }

  const archivos = rutas.map((r) => correrArchivo(raiz, r, node, tiempoMaximoMs));
  for (const a of archivos) errores.push(...erroresDeArchivo(a));
  const totalPruebas = archivos.reduce((suma, a) => suma + (a.pruebas > 0 ? a.pruebas : 0), 0);
  return { ok: errores.length === 0, errores, archivos, totalPruebas };
}

/** Valor de una opción `--nombre valor`, o undefined si no está. Lanza si falta el valor o lo que sigue es otra `--opción`. */
function opcion(args, nombre) {
  const i = args.indexOf(nombre);
  if (i < 0) return undefined;
  const valor = args[i + 1];
  if (valor === undefined || valor.startsWith('--')) throw new Error(`la opción ${nombre} requiere un valor`);
  return valor;
}

function main(args) {
  const raiz = opcion(args, '--raiz');
  const obl = opcion(args, '--obligatorias');
  const res = correr({
    ...(raiz !== undefined && { raiz: resolve(raiz) }),
    ...(obl !== undefined && { obligatorias: obl.split(',').filter(Boolean) }),
  });
  for (const a of res.archivos) {
    console.log(`${erroresDeArchivo(a).length > 0 ? '✗' : '·'} ${a.ruta}: ${a.pruebas ?? '?'} pruebas`);
  }
  if (!res.ok) {
    for (const e of res.errores) console.error(`❌ ${e}`);
    for (const a of res.archivos.filter((x) => erroresDeArchivo(x).length > 0)) {
      console.error(`  detalle de ${a.ruta}:`);
      for (const l of lineasDeDetalle(a)) console.error(l);
    }
    console.error(`❌ correr-pruebas: ${res.errores.length} problema(s).`);
    return 1;
  }
  console.log(`✅ correr-pruebas: ${res.totalPruebas} pruebas en ${res.archivos.length} archivos, todas pasaron.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
}
