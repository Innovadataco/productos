// Lector de commits de 24 h con commits ENORMES: un asunto de varios MiB o cientos de miles de rutas ya no hacen fallar la fuente (antes, la salida de `git log` pasaba el tope
// de 8 MiB de `git.mjs`, la fuente daba FUENTE y no se entregaba la corrida). Casos pesados, por eso van en un archivo propio (el corredor corta cada archivo a los 120 s).
// Repos git temporales con datos inventados, armados con `git fast-import` (un solo blob). Sin plutil ni rutas del Mac.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import * as fuente from '../../recolector/fuente-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { CARPETA_PROYECTO_MONITOR, HORA_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { TOPE_TITULO } from '../../recolector/texto.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';
import { asuntoEnorme, confirmarGrande, confirmarSerie, rutasLargas } from './apoyo/repo-grande.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS;
const VENTANA = 24 * HORA_MS;
const [C002, , , , C009, C010] = Object.keys(CARPETA_PROYECTO_MONITOR);
const AVISO = 'aviso: commits leidos en parte';
const MIB = 2 ** 20;
const ASUNTO_NOVE_MIB = 9 * MIB;
const TOPE_SALIDA_GIT = 8 * MIB;
const CANTIDAD_RUTAS = 150001;
const LARGO_RUTA = 100;
const ANCHO_PEDIDO = 2 * TOPE_TITULO + 40; // el ancho que el lector pide a git (`MARGEN_ANCHO` = 40)
const CANTIDAD_SERIE = 5003;
const MAXIMO_COMMITS = CANTIDAD_SERIE - 3;
const git = crearGit({ entorno: entorno(AHORA) });
const hace = (ms) => AHORA - ms;

async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: hace(100 * HORA_MS) });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    const avisos = [];
    const lector = fuente.crearLectorGit({ git, repos, registrar: (linea) => { avisos.push(linea); } });
    return fn({ rutas, repos, lector, avisos });
  });
}

const leer = (lector) => lector({ desdeMs: AHORA - VENTANA, hastaMs: AHORA });
const deRepo = (r, repo) => r.valor.filter((c) => c.repo === repo);

test('(11) un asunto de 9 MiB en codigo, gestion y odin: la lectura sale entera, con todos los commits y el asunto cortado a 300 con «…»; sin aviso', async () => {
  await conRepos(async ({ rutas, lector, avisos }) => {
    const enorme = asuntoEnorme('a', ASUNTO_NOVE_MIB);
    assert.ok(enorme.length > TOPE_SALIDA_GIT, 'el asunto solo ya pasa el tope de salida de git');
    for (const repo of ['codigo', 'gestion', 'odin']) {
      const carpeta = repo === 'codigo' ? [`${C009}/a.txt`] : ['a.txt'];
      confirmarGrande(rutas[repo], { rutas: carpeta, mensaje: 'antes', ms: hace(3 * HORA_MS) });
      confirmarGrande(rutas[repo], { rutas: carpeta, mensaje: enorme, ms: hace(2 * HORA_MS) });
      confirmarGrande(rutas[repo], { rutas: carpeta, mensaje: 'despues', ms: hace(HORA_MS) });
    }
    const r = await leer(lector);
    assert.equal(r.ok, true);
    for (const repo of ['codigo', 'gestion', 'odin']) {
      const commits = deRepo(r, repo);
      assert.deepEqual(commits.map((c) => c.ms - AHORA), [-HORA_MS, -2 * HORA_MS, -3 * HORA_MS], repo);
      assert.deepEqual(commits.map((c) => c.asunto.length), ['despues'.length, 300, 'antes'.length], repo);
      assert.ok(commits[1].asunto.endsWith('…'));
      assert.equal(commits[1].asunto, `x${'a'.repeat(298)}…`);
    }
    assert.deepEqual(deRepo(r, 'codigo').map((c) => c.carpetas), [[C009], [C009], [C009]]);
    assert.deepEqual(avisos, []);
  });
});

test('(12) un commit de unas 150 mil rutas largas (mas de 8 MiB de nombres): sale ok, con sus carpetas, y los demas commits y repos completos; sin aviso', async () => {
  await conRepos(async ({ rutas, lector, avisos }) => {
    const enormes = [...rutasLargas(C009, CANTIDAD_RUTAS - 1, LARGO_RUTA), `${C010}/ultima.txt`];
    assert.ok(enormes.join('\n').length > TOPE_SALIDA_GIT, 'los nombres solos pasan el tope de salida de git');
    confirmarGrande(rutas.codigo, { rutas: [`${C002}/a.txt`], mensaje: 'antes', ms: hace(3 * HORA_MS) });
    confirmarGrande(rutas.codigo, { rutas: enormes, mensaje: 'enorme', ms: hace(2 * HORA_MS) });
    confirmarGrande(rutas.codigo, { rutas: ['.github/w.yml'], mensaje: 'despues', ms: hace(HORA_MS) });
    confirmarGrande(rutas.odin, { rutas: ['a.md'], mensaje: 'auto-sync 10:00', ms: hace(HORA_MS) });
    confirmarGrande(rutas.gestion, { rutas: ['a.md'], mensaje: 'doc', ms: hace(HORA_MS) });
    const r = await leer(lector);
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'codigo').map((c) => [c.asunto, c.carpeta, c.carpetas]), [
      ['despues', null, []], ['enorme', C009, [C009, C010]], ['antes', C002, [C002]],
    ]);
    assert.deepEqual(deRepo(r, 'odin').map((c) => [c.asunto, c.autoSync]), [['auto-sync 10:00', true]]);
    assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['doc']);
    assert.deepEqual(avisos, []);
  });
});

const HOSTILES = [
  ['ancho cero (U+200B)', '\u200b'],
  ['secuencias ANSI', '\u001b[31m'],
  ['marcas combinantes (U+0301)', '\u0301'],
  ['bytes UTF-8 invalidos', Buffer.from([0xff, 0xfe])],
];

/**
 * Si el git de ESTE entorno acota el asunto hostil con `%<(N,trunc)` (la misma llamada de cabeceras del lector): la salida cabe en el tope de `git.mjs`.
 * Segun la version de git, `trunc` cuenta o no estos caracteres; la prueba mide primero y afirma lo que corresponde, sin saltarse nada.
 */
async function git_acota_las_cabeceras(ruta) {
  const punta = await git(ruta, ['rev-parse', '--verify', '--quiet', 'main^{commit}']);
  const medida = await git(ruta, ['log', '--first-parent', '-n', String(MAXIMO_COMMITS), `--format=%x00%H%x09%ct%x09%<(${ANCHO_PEDIDO},trunc)%s%x00`, `--since=${new Date(AHORA - VENTANA - SEGUNDO_MS).toISOString()}`, punta.valor.trim(), '--']);
  return medida.ok && medida.valor.length < TOPE_SALIDA_GIT;
}

for (const [nombre, unidad] of HOSTILES) {
  test(`(13, 14) un asunto de 9 MiB de ${nombre}: si el git del entorno no lo acota, red A (commits sin asunto, auto-sync que sigue, UN aviso); si lo acota, la lectura sale entera con su asunto y sin aviso`, async () => {
    await conRepos(async ({ rutas, lector, avisos }) => {
      confirmarGrande(rutas.codigo, { rutas: [`${C002}/a.txt`], mensaje: 'normal', ms: hace(3 * HORA_MS) });
      confirmarGrande(rutas.codigo, { rutas: [`${C009}/a.txt`, `${C010}/a.txt`], mensaje: asuntoEnorme(unidad, ASUNTO_NOVE_MIB), ms: hace(2 * HORA_MS) });
      confirmarGrande(rutas.odin, { rutas: ['a.md'], mensaje: 'auto-sync 10:00', ms: hace(3 * HORA_MS) });
      confirmarGrande(rutas.odin, { rutas: ['a.md'], mensaje: asuntoEnorme(unidad, ASUNTO_NOVE_MIB), ms: hace(2 * HORA_MS) });
      confirmarGrande(rutas.odin, { rutas: ['a.md'], mensaje: 'auto-sync 11:00', ms: hace(HORA_MS) });
      confirmarGrande(rutas.gestion, { rutas: ['a.md'], mensaje: 'doc normal', ms: hace(HORA_MS) });
      const acotaCodigo = await git_acota_las_cabeceras(rutas.codigo);
      const acotaOdin = await git_acota_las_cabeceras(rutas.odin);
      const r = await leer(lector);
      assert.equal(r.ok, true);
      const codigo = deRepo(r, 'codigo');
      const odin = deRepo(r, 'odin');
      assert.deepEqual(codigo.map((c) => [c.ms - AHORA, c.carpetas]), [[-2 * HORA_MS, [C009, C010]], [-3 * HORA_MS, [C002]]]);
      assert.deepEqual(odin.map((c) => [c.ms - AHORA, c.autoSync]), [[-HORA_MS, true], [-2 * HORA_MS, false], [-3 * HORA_MS, true]]);
      if (acotaCodigo) {
        assert.ok(codigo[0].asunto.startsWith('x') && codigo[0].asunto.length <= TOPE_TITULO, 'git acoto el asunto: sale con su asunto, cortado');
        assert.equal(codigo[1].asunto, 'normal');
      } else {
        assert.deepEqual(codigo.map((c) => c.asunto), ['', ''], 'red A: sin asunto');
      }
      assert.deepEqual(odin.map((c) => c.asunto === ''), acotaOdin ? [false, false, false] : [true, true, true]);
      assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['doc normal'], 'un repo sano conserva sus asuntos');
      assert.deepEqual(avisos, acotaCodigo && acotaOdin ? [] : [AVISO]);
    });
  });
}

test('un commit enorme en la ventana no cambia las puntas: avanzan con la lectura que salio bien', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const primera = await lector({ desdeMs: AHORA - VENTANA, hastaMs: AHORA, puntas: { codigo: null, gestion: null, odin: null } });
    confirmarGrande(rutas.codigo, { rutas: [`${C009}/a.txt`], mensaje: asuntoEnorme('a', ASUNTO_NOVE_MIB), ms: hace(HORA_MS) });
    const segunda = await lector({ desdeMs: AHORA - VENTANA, hastaMs: AHORA, puntas: primera.puntas });
    assert.equal(segunda.ok, true);
    assert.notEqual(segunda.puntas.codigo, primera.puntas.codigo);
    assert.deepEqual(deRepo(segunda, 'codigo').map((c) => [c.nuevo, c.asunto.length]), [[true, 300]]);
  });
});

test(`el tope de commits sigue valiendo: con ${CANTIDAD_SERIE} commits de 009 en la ventana salen ${MAXIMO_COMMITS}, cada uno con su carpeta, y sin aviso`, async () => {
  await conRepos(async ({ rutas, lector, avisos }) => {
    confirmarSerie(rutas.codigo, { cantidad: CANTIDAD_SERIE, carpeta: C009, msInicial: hace(VENTANA - HORA_MS), pasoMs: SEGUNDO_MS });
    const r = await leer(lector);
    assert.equal(r.ok, true);
    const codigo = deRepo(r, 'codigo');
    assert.equal(codigo.length, MAXIMO_COMMITS);
    assert.ok(codigo.every((c) => c.carpeta === C009 && c.carpetas.length === 1));
    assert.equal(codigo[0].asunto, `serie ${CANTIDAD_SERIE - 1}`);
    assert.deepEqual(avisos, []);
  });
});
