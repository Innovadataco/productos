// Lector de commits de 24 h: el formato de `git log` NO se puede forjar. El asunto de un commit lo controla quien commitea, asi que un asunto con el
// separador viejo (U+0001), tabuladores o la forma `<sha>\t<hora>\t<asunto>` no fabrica registros extra (antes fabricaba un commit con hora forjada y,
// en el repo `codigo`, con las carpetas del commit real), y un asunto con CR, U+2028 o U+2029 ya no hace desaparecer su commit.
// Repos git temporales con datos inventados (sin plutil, sin rutas del Mac).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearLectorGit } from '../../recolector/fuente-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { HORA_MS, MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS; // en segundos exactos: git guarda la hora del commit en segundos
const VENTANA = 24 * HORA_MS;
const HACE_UNA_HORA_Y_PICO = HORA_MS + 11 * MINUTO_MS;
const HACE_TRES_HORAS_Y_PICO = 3 * HORA_MS + 7 * MINUTO_MS;
const CARPETA_PI = '002-2026-PROTECCION-INFANTIL';
const CARPETA_CEREBRO = '009-2026-CEREBRO-IDC';
const SHA_FORJADO = 'c0ffee1234'.repeat(4);
const HORA_FORJADA_S = Math.floor((AHORA - 5 * MINUTO_MS - 13 * SEGUNDO_MS) / SEGUNDO_MS);
const REGISTRO_FALSO = `\u0001${SHA_FORJADO}\t${HORA_FORJADA_S}\tfalso`;
const TAMANO_ENORME = 1024 * 1024 + 37;
const TOPE_ASUNTO = 300;
const ZONA = '+0130';
const git = crearGit({ entorno: entorno(AHORA) });

/** Tres repos inventados con un commit base viejo (fuera de la ventana de 24 h) y el lector sobre ellos. */
async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA - 100 * HORA_MS });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    return fn({ rutas, repos, lector: crearLectorGit({ git, repos }), d });
  });
}

const leer = (lector, puntas) => lector({ desdeMs: AHORA - VENTANA, hastaMs: AHORA, ...(puntas ? { puntas } : {}) });
const deRepo = (r, repo) => r.valor.filter((c) => c.repo === repo);
const gitDe = (ruta, args, ms, input) => execFileSync('git', args, { cwd: ruta, env: entorno(ms), encoding: 'utf8', ...(input === undefined ? {} : { input }) });

test('un asunto con el separador viejo y la forma de un registro NO fabrica un commit en gestion/odin: queda UN commit, con la hora real', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: `cambio real ${REGISTRO_FALSO}`, ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const r = await leer(lector);
    assert.equal(r.ok, true);
    const odin = deRepo(r, 'odin');
    assert.equal(odin.length, 1, 'ni un registro extra');
    assert.equal(odin[0].ms, AHORA - HACE_UNA_HORA_Y_PICO, 'la hora del commit real, no la forjada');
    assert.equal(odin[0].asunto.includes(SHA_FORJADO), false);
  });
});

test('en el repo codigo, un asunto con la forma de un registro no fabrica un commit con las carpetas del commit real', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${CARPETA_PI}/a.txt`]: '1' }, mensaje: `arreglo ${REGISTRO_FALSO}`, ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const codigo = deRepo(await leer(lector), 'codigo');
    assert.deepEqual(codigo.map((c) => [c.ms - AHORA, c.carpeta, c.autoSync]), [[-HACE_UNA_HORA_Y_PICO, CARPETA_PI, false]], 'un solo commit: el real, con su hora y su carpeta');
  });
});

test('un asunto que empieza con el separador viejo y un registro falso de auto-sync: un solo commit y NO es de auto-sync', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${CARPETA_CEREBRO}/a.txt`]: '1' }, mensaje: `${REGISTRO_FALSO.replace('falso', 'auto-sync 12:00')}`, ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const codigo = deRepo(await leer(lector), 'codigo');
    assert.equal(codigo.length, 1);
    assert.equal(codigo[0].autoSync, false, 'el registro falso no decide el auto-sync del real');
    assert.equal(codigo[0].carpeta, CARPETA_CEREBRO);
  });
});

test('un asunto con el separador viejo en un commit REAL cuenta como UN solo commit, con el asunto cortado antes del separador', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'antes\u0001despues', ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const odin = deRepo(await leer(lector), 'odin');
    assert.equal(odin.length, 1);
    assert.equal(odin[0].asunto, 'antes');
    assert.equal(odin[0].asunto.includes('\u0001'), false, 'el separador viejo no sale en el asunto');
  });
});

test('un asunto con tabuladores, o que ES un registro `<sha>\\t<hora>\\t<texto>` sin separador, queda como UN commit con su asunto completo', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const parecido = `${SHA_FORJADO}\t${HORA_FORJADA_S}\tfalso`;
    confirmar(rutas.odin, { archivos: { a: '2' }, mensaje: parecido, ms: AHORA - HACE_TRES_HORAS_Y_PICO });
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'con\ttabs\t\tseguidos', ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const odin = deRepo(await leer(lector), 'odin');
    assert.deepEqual(odin.map((c) => [c.ms - AHORA, c.asunto]), [[-HACE_UNA_HORA_Y_PICO, 'con\ttabs\t\tseguidos'], [-HACE_TRES_HORAS_Y_PICO, parecido]]);
  });
});

for (const [nombre, caracter] of [
  ['CR', '\r'], ['U+2028', '\u2028'], ['U+2029', '\u2029'], ['U+0085', '\u0085'], ['ESC', '\u001b'], ['BEL', '\u0007'], ['STX', '\u0002'], ['DEL', '\u007f'], ['tabulador vertical', '\u000b'],
]) {
  test(`un asunto con ${nombre} NO hace desaparecer su commit ni fabrica otro: queda UN commit con su asunto`, async () => {
    await conRepos(async ({ rutas, lector }) => {
      const asunto = `antes${caracter}despues`;
      confirmar(rutas.codigo, { archivos: { [`${CARPETA_PI}/a.txt`]: '1' }, mensaje: asunto, ms: AHORA - HACE_UNA_HORA_Y_PICO });
      confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: asunto, ms: AHORA - HACE_UNA_HORA_Y_PICO });
      const r = await leer(lector);
      for (const repo of ['codigo', 'odin']) {
        const lista = deRepo(r, repo);
        assert.equal(lista.length, 1, `${repo}: un commit`);
        assert.equal(lista[0].ms, AHORA - HACE_UNA_HORA_Y_PICO);
        assert.equal(lista[0].asunto, asunto);
      }
      assert.equal(deRepo(r, 'codigo')[0].carpeta, CARPETA_PI);
    });
  });
}

test('un asunto de 1 MB: un solo commit, con el asunto cortado al tope; y con un registro falso al final tampoco se fabrica otro', async () => {
  await conRepos(async ({ rutas, lector, d }) => {
    const enorme = 'a'.repeat(TAMANO_ENORME);
    for (const [n, mensaje] of [[0, enorme], [1, `${enorme}${REGISTRO_FALSO}`]]) {
      const archivo = path.join(d, `mensaje-${n}.txt`);
      fs.writeFileSync(archivo, mensaje);
      gitDe(rutas.odin, ['commit', '-q', '--allow-empty', '--no-verify', '-F', archivo], AHORA - HACE_UNA_HORA_Y_PICO + n * MINUTO_MS);
    }
    const odin = deRepo(await leer(lector), 'odin');
    assert.equal(odin.length, 2, 'dos commits: ninguno fabricado');
    assert.deepEqual(odin.map((c) => c.ms - AHORA).sort((a, b) => a - b), [-HACE_UNA_HORA_Y_PICO, -HACE_UNA_HORA_Y_PICO + MINUTO_MS]);
    for (const c of odin) {
      assert.equal(c.asunto.length, TOPE_ASUNTO);
      assert.ok(c.asunto.endsWith('…'));
    }
  });
});

test('un asunto con NUL (objeto de commit armado a mano): git lo corta en el NUL y queda UN commit', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const arbol = gitDe(rutas.odin, ['rev-parse', 'HEAD^{tree}'], AHORA).trim();
    const padre = gitDe(rutas.odin, ['rev-parse', 'HEAD'], AHORA).trim();
    const segundos = Math.floor((AHORA - HACE_UNA_HORA_Y_PICO) / SEGUNDO_MS);
    const cuerpo = `tree ${arbol}\nparent ${padre}\nauthor p <p@example.invalid> ${segundos} ${ZONA}\ncommitter p <p@example.invalid> ${segundos} ${ZONA}\n\nnul\0${REGISTRO_FALSO}\n`;
    const sha = gitDe(rutas.odin, ['hash-object', '-t', 'commit', '-w', '--stdin', '--literally'], AHORA, cuerpo).trim();
    gitDe(rutas.odin, ['update-ref', 'refs/heads/main', sha], AHORA);
    const odin = deRepo(await leer(lector), 'odin');
    assert.equal(odin.length, 1);
    assert.equal(odin[0].ms, AHORA - HACE_UNA_HORA_Y_PICO);
    assert.equal(odin[0].asunto.includes(SHA_FORJADO), false);
  });
});

test('una RUTA con el separador viejo y la forma de un registro no fabrica un commit en codigo', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const nombre = `${REGISTRO_FALSO}/x.txt`;
    confirmar(rutas.codigo, { archivos: { [nombre]: '1', [`${CARPETA_PI}/z.txt`]: '1' }, mensaje: 'archivo raro', ms: AHORA - HACE_UNA_HORA_Y_PICO });
    const codigo = deRepo(await leer(lector), 'codigo');
    assert.equal(codigo.length, 1);
    assert.equal(codigo[0].ms, AHORA - HACE_UNA_HORA_Y_PICO);
  });
});

test('un MERGE con un asunto forjado conserva su unico registro y las carpetas de lo que fusiono (-m)', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const repo = rutas.codigo;
    gitDe(repo, ['checkout', '-q', '-b', 'rama-inventada'], AHORA - 5 * HORA_MS);
    confirmar(repo, { archivos: { '006-2026-BI-INTELIGENCIA-NEGOCIO/b.txt': '1' }, mensaje: 'en rama', ms: AHORA - 4 * HORA_MS });
    gitDe(repo, ['checkout', '-q', 'main'], AHORA - 3 * HORA_MS);
    confirmar(repo, { archivos: { '.github/w.yml': '1' }, mensaje: 'en main', ms: AHORA - 2 * HORA_MS });
    gitDe(repo, ['merge', '-q', '--no-ff', '--no-verify', '-m', `fusion ${REGISTRO_FALSO}`, 'rama-inventada'], AHORA - HORA_MS);
    const codigo = deRepo(await leer(lector), 'codigo');
    assert.deepEqual(codigo.map((c) => [c.ms - AHORA, c.carpeta]), [[-HORA_MS, '006-2026-BI-INTELIGENCIA-NEGOCIO'], [-2 * HORA_MS, null]]);
  });
});

test('con punta guardada, un asunto forjado no marca como nuevo ni inventa commits: lo nuevo es lo que git trae', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const sinPuntas = { codigo: null, gestion: null, odin: null };
    const primera = await leer(lector, sinPuntas);
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: `llega ${REGISTRO_FALSO}`, ms: AHORA - HACE_TRES_HORAS_Y_PICO });
    const r = await leer(lector, primera.puntas);
    const odin = deRepo(r, 'odin');
    assert.equal(odin.length, 1);
    assert.deepEqual(odin.filter((c) => c.nuevo).map((c) => c.ms - AHORA), [-HACE_TRES_HORAS_Y_PICO]);
  });
});

test('commits normales: la lista (repo, hora, carpeta, auto-sync, asunto y nuevo) es la de siempre', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { 'README.md': '1' }, mensaje: 'docs: raiz', ms: AHORA - HACE_TRES_HORAS_Y_PICO });
    confirmar(rutas.codigo, { archivos: { [`${CARPETA_CEREBRO}/z.txt`]: '1', '.github/w.yml': '1' }, mensaje: 'fix: dos «ñandú» <b>', ms: AHORA - 2 * HORA_MS });
    confirmar(rutas.codigo, { archivos: { [`${CARPETA_PI}/a.txt`]: '1' }, mensaje: 'feat: uno', ms: AHORA - HACE_UNA_HORA_Y_PICO });
    confirmar(rutas.odin, { archivos: { 'x.md': '1' }, mensaje: 'auto-sync 12:00', ms: AHORA - 4 * HORA_MS });
    confirmar(rutas.gestion, { archivos: { '01-PROYECTOS/y.md': '1' }, mensaje: 'doc', ms: AHORA - 5 * HORA_MS });
    const r = await leer(lector, { codigo: null, gestion: null, odin: null });
    assert.deepEqual(r.valor.map((c) => [c.repo, c.ms - AHORA, c.carpeta, c.autoSync, c.asunto, c.nuevo]), [
      ['codigo', -HACE_UNA_HORA_Y_PICO, CARPETA_PI, false, 'feat: uno', true],
      ['codigo', -2 * HORA_MS, CARPETA_CEREBRO, false, 'fix: dos «ñandú» <b>', true],
      ['codigo', -HACE_TRES_HORAS_Y_PICO, null, false, 'docs: raiz', true],
      ['gestion', -5 * HORA_MS, null, false, 'doc', true],
      ['odin', -4 * HORA_MS, null, true, 'auto-sync 12:00', true],
    ]);
  });
});

// ---- la salida de git con otra forma que la del formato pedido no produce registros (git simulado: solo se prueba el lector) ----

const SHA_REAL = 'a1b2c3d4e5'.repeat(4);
const HORA_REAL_S = Math.floor((AHORA - HACE_UNA_HORA_Y_PICO) / SEGUNDO_MS);

/** Un git simulado: `rev-parse` da una punta, `rev-list` nada y `log` la salida dada (la misma para los tres repos). */
const gitSimulado = (salidaLog) => async (_ruta, args) => {
  if (args[0] === 'rev-parse') return { ok: true, valor: `${SHA_REAL}\n` };
  if (args[0] === 'log') return { ok: true, valor: salidaLog };
  return { ok: true, valor: '' };
};

async function leerSimulado(salidaLog) {
  const repos = Object.fromEntries(['codigo', 'gestion', 'odin'].map((n) => [n, { ruta: path.resolve(path.sep, 'repo-inventado', n), ref: 'main' }]));
  return crearLectorGit({ git: gitSimulado(salidaLog), repos })({ desdeMs: AHORA - VENTANA, hastaMs: AHORA });
}

/** La salida de `git log` con el formato del lector: cada registro va entre NUL y su cola (rutas) tras el segundo NUL. */
const registro = (cabecera, cola = '\n') => `\0${cabecera}\0${cola}`;
const cabeceraDe = (sha, hora, asunto) => `${sha}\t${hora}\t${asunto}`;

test('formato: un registro bien formado se lee; el sha de 41 hex, el de mayusculas, el de 39, una hora de 13 cifras o una cabecera sin asunto se ignoran', async () => {
  const buenos = registro(cabeceraDe(SHA_REAL, HORA_REAL_S, 'bueno'));
  const malos = [
    cabeceraDe(`${SHA_REAL}a`, HORA_REAL_S, 'sha de 41'), cabeceraDe(SHA_REAL.toUpperCase(), HORA_REAL_S, 'mayusculas'), cabeceraDe(SHA_REAL.slice(0, 39), HORA_REAL_S, 'sha de 39'),
    cabeceraDe(SHA_REAL, `${HORA_REAL_S}000`, 'hora de 13 cifras'), cabeceraDe(SHA_REAL, '', 'sin hora'), `${SHA_REAL}\t${HORA_REAL_S}`, 'basura sin forma',
  ].map((c) => registro(c)).join('');
  const r = await leerSimulado(`${malos}${buenos}`);
  assert.equal(r.ok, true);
  assert.deepEqual([...new Set(r.valor.map((c) => c.asunto))], ['bueno']);
  assert.equal(r.valor.length, 3, 'uno por repo');
});

test('formato: la salida con el formato VIEJO (separador U+0001 y saltos de linea, sin NUL) no produce ningun registro', async () => {
  const vieja = `\u0001${cabeceraDe(SHA_REAL, HORA_REAL_S, 'viejo')}\n\n${CARPETA_PI}/a.txt\n\u0001${cabeceraDe(SHA_FORJADO, HORA_FORJADA_S, 'otro')}\n`;
  const r = await leerSimulado(vieja);
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor, []);
});

test('formato: un asunto con U+0001 dentro de un registro bien formado no parte el registro (aunque imite otro)', async () => {
  const r = await leerSimulado(registro(cabeceraDe(SHA_REAL, HORA_REAL_S, `real${REGISTRO_FALSO}`)));
  assert.equal(r.ok, true);
  assert.deepEqual(r.valor.map((c) => [c.ms, c.asunto]), Array(3).fill([HORA_REAL_S * SEGUNDO_MS, 'real']));
});
