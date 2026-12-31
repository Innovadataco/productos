import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearLectorGit } from '../../recolector/fuente-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';
import { instantanea } from './apoyo/instantanea.mjs';

const AHORA = 1_800_000_000_000;
const HORA = 3_600_000;
const git = crearGit({ entorno: entorno(AHORA) });

async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA - 100 * HORA });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    const lector = crearLectorGit({ git, repos });
    return fn({ rutas, repos, lector, d });
  });
}

const rango = (desdeMs, hastaMs = AHORA) => ({ desdeMs, hastaMs });
const claves = (r) => r.valor.map((c) => `${c.repo}:${c.ms - AHORA}:${c.carpeta}:${c.autoSync}`);

test('commits: cada commit trae repo, hora, primera carpeta y si es auto-sync', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { '002-2026-PROTECCION-INFANTIL/a.txt': '1' }, mensaje: 'uno', ms: AHORA - HORA });
    confirmar(rutas.odin, { archivos: { 'x.md': '1' }, mensaje: 'auto-sync 12:00', ms: AHORA - 2 * HORA });
    confirmar(rutas.gestion, { archivos: { '01-PROYECTOS/y.md': '1' }, mensaje: 'doc', ms: AHORA - 3 * HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.equal(r.ok, true);
    assert.deepEqual(claves(r).sort(), [
      `codigo:${-HORA}:002-2026-PROTECCION-INFANTIL:false`,
      `odin:${-2 * HORA}:null:true`,
      `gestion:${-3 * HORA}:null:false`,
    ].sort());
    assert.ok(Object.isFrozen(r));
  });
});

test('commits: la carpeta es la primera de las carpetas de proyecto que toca el commit (en el orden de los proyectos); .github y la raiz no cuentan', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { '009-2026-CEREBRO-IDC/z.txt': '1', '.github/w.yml': '1' }, mensaje: 'dos', ms: AHORA - HORA });
    confirmar(rutas.codigo, { archivos: { 'README.md': '1' }, mensaje: 'raiz', ms: AHORA - 2 * HORA });
    confirmar(rutas.codigo, { archivos: { '006-2026-BI-INTELIGENCIA-NEGOCIO/a/b/c.txt': '1', '008-2026-INVERSIONES/q.txt': '1' }, mensaje: 'tres', ms: AHORA - 3 * HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    // El ultimo commit creado es el primero de la lista (orden de la cadena de git).
    assert.deepEqual(r.valor.map((c) => c.carpeta), ['006-2026-BI-INTELIGENCIA-NEGOCIO', null, '009-2026-CEREBRO-IDC']);
    assert.deepEqual(r.valor.map((c) => c.carpetas), [['006-2026-BI-INTELIGENCIA-NEGOCIO', '008-2026-INVERSIONES'], [], ['009-2026-CEREBRO-IDC']]);
  });
});

test('commits: en gestion y odin la carpeta siempre es null', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.gestion, { archivos: { '002-2026-PROTECCION-INFANTIL/a.txt': '1' }, mensaje: 'g', ms: AHORA - HORA });
    confirmar(rutas.odin, { archivos: { '002-2026-PROTECCION-INFANTIL/a.txt': '1' }, mensaje: 'o', ms: AHORA - HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.deepEqual(r.valor.map((c) => c.carpeta), [null, null]);
  });
});

test('commits: el rango es inclusivo en ambos extremos y excluye lo de fuera', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const desde = AHORA - 10 * HORA;
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'antes', ms: desde - 1000 });
    confirmar(rutas.odin, { archivos: { 'a': '2' }, mensaje: 'justo desde', ms: desde });
    confirmar(rutas.odin, { archivos: { 'a': '3' }, mensaje: 'dentro', ms: AHORA - HORA });
    confirmar(rutas.odin, { archivos: { 'a': '4' }, mensaje: 'justo hasta', ms: AHORA });
    confirmar(rutas.odin, { archivos: { 'a': '5' }, mensaje: 'despues', ms: AHORA + 1000 });
    const r = await lector(rango(desde));
    assert.deepEqual(r.valor.map((c) => c.ms).sort((a, b) => a - b), [desde, AHORA - HORA, AHORA]);
  });
});

test('commits: de un merge solo cuenta el commit de main (first-parent), no los de la rama', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const repo = rutas.codigo;
    confirmar(repo, { archivos: { '002-2026-PROTECCION-INFANTIL/base.txt': '1' }, mensaje: 'base', ms: AHORA - 9 * HORA });
    const env = (ms) => entorno(ms);
    execFileSync('git', ['checkout', '-q', '-b', 'rama'], { cwd: repo, env: env(AHORA - 8 * HORA) });
    confirmar(repo, { archivos: { '002-2026-PROTECCION-INFANTIL/r1.txt': '1' }, mensaje: 'r1', ms: AHORA - 8 * HORA });
    confirmar(repo, { archivos: { '002-2026-PROTECCION-INFANTIL/r2.txt': '1' }, mensaje: 'r2', ms: AHORA - 7 * HORA });
    execFileSync('git', ['checkout', '-q', 'main'], { cwd: repo, env: env(AHORA - 6 * HORA) });
    execFileSync('git', ['merge', '-q', '--no-ff', '-m', 'merge', 'rama'], { cwd: repo, env: env(AHORA - 6 * HORA) });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.equal(r.valor.filter((c) => c.repo === 'codigo').length, 2);
  });
});

test('commits: usa la referencia configurada (origin/main) y no ve lo que solo esta en main local', async () => {
  await conRepos(async ({ rutas, repos, d }) => {
    const sha = confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'subido', ms: AHORA - 5 * HORA });
    fijarRefRemoto(rutas.odin, 'origin/main', sha);
    confirmar(rutas.odin, { archivos: { 'a': '2' }, mensaje: 'local', ms: AHORA - HORA });
    const lector = crearLectorGit({ git, repos: { ...repos, odin: { ruta: rutas.odin, ref: 'origin/main' } } });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.deepEqual(r.valor.map((c) => c.ms), [AHORA - 5 * HORA]);
    assert.ok(d && revParse(rutas.odin, 'HEAD'));
  });
});

test('commits: repo inexistente, referencia ausente o configuracion mala dan FUENTE', async () => {
  await conRepos(async ({ rutas, repos, d }) => {
    const mal = (cambio) => crearLectorGit({ git, repos: { ...repos, ...cambio } });
    const falla = { ok: false, codigo: 'FUENTE' };
    assert.deepEqual({ ...(await mal({ odin: { ruta: path.join(d, 'no-existe'), ref: 'main' } })(rango(0))) }, falla);
    assert.deepEqual({ ...(await mal({ odin: { ruta: rutas.odin, ref: 'origin/main' } })(rango(0))) }, falla);
    assert.deepEqual({ ...(await mal({ odin: { ruta: rutas.odin, ref: '--output=/tmp/x' } })(rango(0))) }, falla);
    assert.deepEqual({ ...(await mal({ odin: { ruta: 'relativa', ref: 'main' } })(rango(0))) }, falla);
    assert.deepEqual({ ...(await mal({ odin: undefined })(rango(0))) }, falla);
    assert.deepEqual({ ...(await crearLectorGit({ git, repos: {} })(rango(0))) }, falla);
  });
});

test('commits: un rango mal formado da FUENTE', async () => {
  await conRepos(async ({ lector }) => {
    for (const r of [rango(NaN), rango(AHORA, AHORA - 1), { desdeMs: 'a', hastaMs: 1 }, {}]) {
      assert.deepEqual({ ...(await lector(r)) }, { ok: false, codigo: 'FUENTE' });
    }
  });
});

test('commits: sale el asunto, pero ni el cuerpo del mensaje ni el autor ni el hash ni los archivos', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const sha = confirmar(rutas.codigo, { archivos: { '002-2026-PROTECCION-INFANTIL/archivo-inventado-abc.txt': '1' }, mensaje: 'asunto-inventado-777\n\ncuerpo-inventado-888', ms: AHORA - HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    const texto = JSON.stringify(r.valor);
    for (const dato of ['cuerpo-inventado', 'archivo-inventado', 'Prueba', 'example.invalid', sha.slice(0, 8)]) assert.equal(texto.includes(dato), false, dato);
    assert.ok(texto.includes('asunto-inventado-777'));
    assert.deepEqual(Object.keys(r.valor[0]).sort(), ['asunto', 'autoSync', 'carpeta', 'carpetas', 'ms', 'nuevo', 'repo']);
  });
});

test('commits: un mensaje con caracteres de control o con forma de registro no inventa commits', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: `raro\u0001${AHORA / 1000}\tfalso`, ms: AHORA - HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.equal(r.ok, true);
    assert.ok(r.valor.length <= 2);
    assert.ok(r.valor.every((c) => c.repo === 'odin'));
  });
});

test('commits (criterio 7): leer los tres repos no cambia ni un byte ni un mtime de ningun .git', async () => {
  await conRepos(async ({ rutas, lector }) => {
    for (const repo of Object.values(rutas)) {
      confirmar(repo, { archivos: { 'a.txt': '1' }, mensaje: 'x', ms: AHORA - HORA });
      const futuro = new Date(AHORA);
      fs.utimesSync(path.join(repo, 'a.txt'), futuro, futuro);
    }
    const antes = Object.values(rutas).map((r) => instantanea(path.join(r, '.git')));
    assert.equal((await lector(rango(AHORA - 24 * HORA))).ok, true);
    assert.deepEqual(Object.values(rutas).map((r) => instantanea(path.join(r, '.git'))), antes);
  });
});

// ---------- nombres no ASCII y merges (ronda 3, punto 6) ----------

test('commits: una carpeta que no es de proyecto (tambien con nombre no ASCII) da null; un nombre no ASCII dentro de una carpeta de proyecto sigue contando', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { 'carpeta-ñandú/a.txt': '1' }, mensaje: 'x', ms: AHORA - 2 * HORA });
    confirmar(rutas.codigo, { archivos: { '010-2026-VIGIA-SOCIAL/ñandú-é/a.txt': '1' }, mensaje: 'y', ms: AHORA - HORA });
    const r = await lector(rango(AHORA - 24 * HORA));
    assert.deepEqual(r.valor.filter((c) => c.repo === 'codigo').map((c) => [c.carpeta, c.carpetas]), [['010-2026-VIGIA-SOCIAL', ['010-2026-VIGIA-SOCIAL']], [null, []]]);
  });
});

test('commits: un merge sin squash trae la carpeta de lo que fusiono, no vacio', async () => {
  await conRepos(async ({ rutas, lector, d }) => {
    const repo = rutas.codigo;
    const correr = (args, ms) => execFileSync('git', args, { cwd: repo, env: entorno(ms), encoding: 'utf8' });
    correr(['checkout', '-q', '-b', 'rama-inventada'], AHORA - 5 * HORA);
    confirmar(repo, { archivos: { '006-2026-BI-INTELIGENCIA-NEGOCIO/b.txt': '1' }, mensaje: 'en rama', ms: AHORA - 4 * HORA });
    correr(['checkout', '-q', 'main'], AHORA - 3 * HORA);
    confirmar(repo, { archivos: { '.github/w.yml': '1' }, mensaje: 'en main', ms: AHORA - 2 * HORA });
    correr(['merge', '-q', '--no-ff', '--no-verify', '-m', 'fusion', 'rama-inventada'], AHORA - HORA);
    const r = await lector(rango(AHORA - 24 * HORA));
    const fusion = r.valor.find((c) => c.repo === 'codigo' && c.ms === AHORA - HORA);
    assert.equal(fusion?.carpeta, '006-2026-BI-INTELIGENCIA-NEGOCIO');
    assert.ok(d);
  });
});

// ---------- punta de cada repo (ronda 3, punto 10) ----------

const sinPuntas = { codigo: null, gestion: null, odin: null };
const shaDe = (rutas, repo) => revParse(rutas[repo], 'main');

test('commits: devuelve la punta de cada repo como sha hex exacto, fuera de los registros', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: sinPuntas });
    assert.deepEqual(Object.keys(r.puntas).sort(), ['codigo', 'gestion', 'odin']);
    for (const repo of ['codigo', 'gestion', 'odin']) assert.equal(r.puntas[repo], shaDe(rutas, repo));
    assert.match(r.puntas.codigo, /^[0-9a-f]{40}$/);
    assert.ok(Object.isFrozen(r.puntas));
  });
});

test('commits: sin punta guardada manda la ventana por hora y marca nuevos los de la ventana', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'x', ms: AHORA - HORA });
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: sinPuntas });
    assert.deepEqual(r.valor.filter((c) => c.repo === 'odin').map((c) => [c.ms - AHORA, c.nuevo]), [[-HORA, true]]);
  });
});

test('commits: un commit con hora anterior a la corrida que llega despues si es nuevo', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const primera = await lector({ ...rango(AHORA - 24 * HORA), puntas: sinPuntas });
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'llega tarde', ms: AHORA - 5 * HORA });
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: primera.puntas });
    assert.deepEqual(r.valor.filter((c) => c.repo === 'odin' && c.nuevo).map((c) => c.ms - AHORA), [-5 * HORA]);
    assert.equal(r.puntas.odin, shaDe(rutas, 'odin'));
  });
});

test('commits: con punta valida, lo que ya estaba en la punta no es nuevo aunque este en la ventana', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'viejo', ms: AHORA - HORA });
    const primera = await lector({ ...rango(AHORA - 24 * HORA), puntas: sinPuntas });
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: primera.puntas });
    const odin = r.valor.filter((c) => c.repo === 'odin');
    assert.equal(odin.length, 1);
    assert.equal(odin[0].nuevo, false);
  });
});

test('commits: la punta que dejo de ser ancestro (historia reescrita) cae a la ventana de 24 h, sin error', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'se perdera', ms: AHORA - 3 * HORA });
    const primera = await lector({ ...rango(AHORA - 24 * HORA), puntas: sinPuntas });
    execFileSync('git', ['reset', '-q', '--hard', 'HEAD~1'], { cwd: rutas.odin, env: entorno(AHORA) });
    confirmar(rutas.odin, { archivos: { 'b': '1' }, mensaje: 'reescrito', ms: AHORA - 2 * HORA });
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: primera.puntas });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.filter((c) => c.repo === 'odin' && c.nuevo).map((c) => c.ms - AHORA), [-2 * HORA]);
    assert.equal(r.puntas.odin, shaDe(rutas, 'odin'));
  });
});

test('commits: una punta que ya no existe en el repo tambien cae a 24 h, sin error', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'x', ms: AHORA - 2 * HORA });
    const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: { ...sinPuntas, odin: 'a'.repeat(40) } });
    assert.equal(r.ok, true);
    assert.equal(r.valor.filter((c) => c.repo === 'odin' && c.nuevo).length, 1);
  });
});

test('commits: una punta con forma mala (no hex, opcion de git) se ignora y cae a 24 h', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.odin, { archivos: { 'a': '1' }, mensaje: 'x', ms: AHORA - 2 * HORA });
    for (const mala of ['--output=/tmp/x', 'main', 'A'.repeat(40), 'a'.repeat(39), 5, {}]) {
      const r = await lector({ ...rango(AHORA - 24 * HORA), puntas: { ...sinPuntas, odin: mala } });
      assert.equal(r.ok, true);
      assert.equal(r.valor.filter((c) => c.repo === 'odin' && c.nuevo).length, 1);
    }
  });
});

// ---------- fechas fuera de rango (ronda 3, punto 9) ----------

test('commits: una fecha fuera del rango de Date da FUENTE y no lanza RangeError', async () => {
  await conRepos(async ({ lector }) => {
    const falla = { ok: false, codigo: 'FUENTE' };
    const fuera = 8.64e15 + 1;
    assert.deepEqual({ ...(await lector({ desdeMs: fuera, hastaMs: fuera + 1, puntas: sinPuntas })) }, falla);
    assert.deepEqual({ ...(await lector({ desdeMs: -fuera, hastaMs: 0, puntas: sinPuntas })) }, falla);
    assert.deepEqual({ ...(await lector({ desdeMs: 0, hastaMs: Infinity })) }, falla);
  });
});
