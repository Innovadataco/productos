// Orden 30-12-D · F3 (integracion): el aviso del lector de commits llega al log de la corrida y un commit ENORME ya no tumba la entrega.
// (22) dos fallas en la misma lectura dejan UNA linea fija, exacta, sin repo, ruta ni texto (el lector se monta con `dependenciasReales`, como en el arranque).
// (23) corrida COMPLETA de `recolectar` sobre repos git temporales con un commit enorme (150 mil rutas o un asunto de 9 MiB) mas commits normales de 009 y 010 y un commit
// `.github` + 010 como a4e4937e6: se entregan foto.json y monitor.json validos, con los commits normales, y el log solo trae la linea fija (si algo se omitio).
// Datos inventados, repos en temporales, git real inyectado; sin plutil ni rutas del Mac. Los casos enormes se arman con `git fast-import` (apoyo/repo-grande.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { AVISO_COMMITS_EN_PARTE } from '../../recolector/fuente-commits.mjs';
import { CARPETA_PROYECTO_MONITOR, MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { TOPE_TITULO } from '../../recolector/texto.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asuntoEnorme, confirmarGrande, rutasLargas } from './apoyo/repo-grande.mjs';
import './apoyo/sin-rss.mjs';

const [C002, C006, , , C009, C010] = Object.keys(CARPETA_PROYECTO_MONITOR);
const AVISO = 'aviso: commits leidos en parte';
const MIB = 2 ** 20;
const ASUNTO_NOVE_MIB = 9 * MIB;
const TOPE_SALIDA_GIT = 8 * MIB;
const CANTIDAD_RUTAS = 150001;
const LARGO_RUTA = 100;
const ARCHIVOS_DE_010 = 33;
const ARCHIVOS_DE_GITHUB = 2;
const RETRASO_ESPERA_MS = 20;

// Minutos antes de AHORA (15:00 UTC = 10:00 en Bogota: todo lo de abajo cae en el dia de hoy).
const HACE = { github010: 373, normal010: 311, normal009: 251, enorme: 137, despues: 43, gestion: 97, odin: 59 };
const hace = (min) => AHORA - min * MINUTO_MS;
const git = crearGit({ entorno: entorno(AHORA) });
const ASUNTO_NORMAL_009 = 'cambio normal inventado de cerebro';
const ASUNTO_NORMAL_010 = 'cambio normal inventado de vigia';
const ASUNTO_GITHUB = 'flujo y vigia inventados';
const ASUNTO_ENORME = 'commit enorme inventado';

const esDeCarpeta = (args, carpeta) => args.at(-1) === carpeta && args.at(-2) === '--';

/**
 * El `git` real con fallas inyectadas: la consulta de pertenencia de las carpetas dadas y, si `cabecerasDeOdin`, la lectura de cabeceras CON asunto del repo de ODIN
 * (la red A la repite sin asunto) devuelven un error de git. Con esas dos fuentes la lectura tiene fallas en dos repos distintos.
 */
function gitConFallas(carpetas, { cabecerasDeOdin = false } = {}) {
  const cabecerasConAsunto = (repo, args) => cabecerasDeOdin && path.basename(repo) === 'odin' && args.some((a) => a.includes('%<('));
  return async (repo, args) => (carpetas.some((c) => esDeCarpeta(args, c)) || cabecerasConAsunto(repo, args) ? { ok: false, codigo: 'SALIDA' } : git(repo, args));
}

const llevaAsunto = (args) => args.some((a) => a.includes('%<('));
const esDeRepo = (repo, nombre) => path.basename(repo) === nombre;

/** El git real que ademas anota si cada llamada de cabeceras CON asunto de `codigo` salio bien (la misma llamada que hace el lector). */
function gitEspia() {
  const cabeceras = [];
  return { cabeceras, git: async (repo, args) => {
    const r = await git(repo, args);
    if (esDeRepo(repo, 'codigo') && llevaAsunto(args)) cabeceras.push(r.ok === true);
    return r;
  } };
}

/** Un git que falla la PRIMERA llamada de cabeceras con asunto de cada repo (determinista: fuerza la red A sin depender del git del entorno). */
function gitSinPrimerasCabeceras() {
  const caidos = new Set();
  return async (repo, args) => {
    if (llevaAsunto(args) && !caidos.has(repo)) { caidos.add(repo); return { ok: false, codigo: 'SALIDA' }; }
    return git(repo, args);
  };
}

/** Los commits normales de `codigo` (se arman con `confirmar` del escenario), mas uno de gestion y un auto-sync de ODIN. */
function escenarioBase(d) {
  const archivosDe010 = Object.fromEntries(Array.from({ length: ARCHIVOS_DE_010 }, (_, i) => [`${C010}/a/archivo-${i}.txt`, `v${i}`]));
  const archivosGithub = Object.fromEntries(Array.from({ length: ARCHIVOS_DE_GITHUB }, (_, i) => [`.github/workflows/flujo-${i}.yml`, `v${i}`]));
  return montarEscenario(d, {
    ahoraMs: AHORA,
    commitsCodigo: [
      { archivos: { ...archivosGithub, ...archivosDe010 }, ms: hace(HACE.github010), mensaje: ASUNTO_GITHUB },
      { archivos: { [`${C010}/n.txt`]: 'n' }, ms: hace(HACE.normal010), mensaje: ASUNTO_NORMAL_010 },
      { archivos: { [`${C009}/n.txt`]: 'n' }, ms: hace(HACE.normal009), mensaje: ASUNTO_NORMAL_009 },
    ],
    commitsGestion: [{ archivos: { 'doc.md': 'd' }, ms: hace(HACE.gestion), mensaje: 'doc normal inventado' }],
    commitsOdin: [{ archivos: { 'nota.md': 'n' }, ms: hace(HACE.odin), mensaje: 'auto-sync 10:00' }],
  });
}

/** Una corrida completa de `recolectar`; devuelve el log (lo que llega a `registrar`), el resultado y los dos archivos entregados. */
async function correr(d, { esc, gitUsado = git, registrar } = {}) {
  const lineas = [];
  const config = esc.config;
  const base = dependenciasReales({ config, validarFoto, git: gitUsado, registrar: registrar ?? ((l) => lineas.push(l)) });
  const deps = {
    ...base,
    leerDespliegues: async () => ({ ok: true, valor: [] }),
    leerDespliegueActivo: async () => ({ ok: true, valor: { ms: AHORA - 90 * MINUTO_MS, producto: 'cerebro', sha12: '3c9e7a1d5b42' } }),
  };
  const resultado = await recolectar({ config, ahoraMs: AHORA, deps });
  const leer = (nombre) => (fs.existsSync(path.join(esc.rutas.entrega, nombre)) ? fs.readFileSync(path.join(esc.rutas.entrega, nombre), 'utf8') : null);
  return { lineas, resultado, textoFoto: leer('foto.json'), textoMonitor: leer('monitor.json') };
}

const cuantas = (lineas, linea) => lineas.filter((l) => l === linea).length;
const eventosDe = (monitor, tipo) => monitor.eventos.filter((e) => e.tipo === tipo);
const parDe = (e) => `${e.proyecto}@${e.hace_min}`;

// ---- (22) el cableado: una linea por lectura ------------------------------------------------------------------------------
test('(22) fallas en dos repos y en dos carpetas en la misma lectura de `leerCommits` (montado por dependenciasReales) dejan UNA linea fija en el log, sin repo, ruta ni texto', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const lineas = [];
    const deps = dependenciasReales({ config: esc.config, validarFoto, git: gitConFallas([C009, C010], { cabecerasDeOdin: true }), registrar: (l) => lineas.push(l) });
    const r = await deps.leerCommits({ desdeMs: AHORA - 24 * HORA_MS, hastaMs: AHORA });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.filter((c) => c.repo === 'gestion').map((c) => c.asunto), ['doc normal inventado'], 'un repo sin fallas sale entero');
    assert.deepEqual(lineas, [AVISO_COMMITS_EN_PARTE]);
    assert.equal(AVISO_COMMITS_EN_PARTE, AVISO);
    for (const marca of [d, 'codigo', 'odin', 'gestion', C009, C010, ASUNTO_NORMAL_009]) assert.equal(lineas.some((l) => l.includes(marca)), false, marca);
  });
});

test('(22) una lectura sin fallas no deja ninguna linea de commits en el log', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const lineas = [];
    const deps = dependenciasReales({ config: esc.config, validarFoto, git, registrar: (l) => lineas.push(l) });
    const r = await deps.leerCommits({ desdeMs: AHORA - 24 * HORA_MS, hastaMs: AHORA });
    assert.equal(r.ok, true);
    assert.deepEqual(lineas, []);
  });
});

test('(22) en la corrida completa, fallas en dos repos y dos carpetas dejan UNA linea en el log y la foto y el monitor salen validos', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const { lineas, resultado, textoFoto, textoMonitor } = await correr(d, { esc, gitUsado: gitConFallas([C009, C010], { cabecerasDeOdin: true }) });
    assert.equal(resultado.ok, true, JSON.stringify(resultado));
    assert.equal(cuantas(lineas, AVISO), 1, JSON.stringify(lineas));
    assert.equal(validarFoto(textoFoto).ok, true);
    assert.equal(validarMonitor(textoMonitor).ok, true);
    for (const marca of [d, C009, C010]) assert.equal(lineas.some((l) => l.includes(marca)), false);
  });
});

test('(22) sin `registrar` el aviso sale por el log de siempre (stderr), una sola vez y sin repo ni ruta', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const dichas = [];
    const original = process.stderr.write;
    process.stderr.write = (trozo, ...resto) => {
      if (String(trozo).startsWith('aviso: commits')) { dichas.push(String(trozo)); return true; }
      return original.call(process.stderr, trozo, ...resto);
    };
    try {
      const deps = dependenciasReales({ config: esc.config, validarFoto, git: gitConFallas([C009, C010]) });
      const r = await deps.leerCommits({ desdeMs: AHORA - 24 * HORA_MS, hastaMs: AHORA });
      assert.equal(r.ok, true);
      await new Promise((resolver) => { setTimeout(resolver, RETRASO_ESPERA_MS); });
    } finally {
      process.stderr.write = original;
    }
    assert.deepEqual(dichas, [`${AVISO}\n`]);
  });
});

// ---- (23) corrida completa con un commit enorme --------------------------------------------------------------------------
/** Agrega al escenario el commit enorme (con `fast-import`) y un commit normal de 009 despues de el, y mueve `origin/main` de codigo a la punta. */
function agregarEnorme(esc, { rutas, mensaje }) {
  const repo = esc.rutas.codigo;
  confirmarGrande(repo, { rutas, mensaje, ms: hace(HACE.enorme) });
  confirmarGrande(repo, { rutas: [`${C009}/despues.txt`], mensaje: 'cambio posterior inventado', ms: hace(HACE.despues) });
  fijarRefRemoto(repo, 'origin/main', revParse(repo, 'main'));
}

/** Lo que toda corrida con un commit enorme debe cumplir: sale ok, los dos archivos validan y los commits normales estan en el monitor. */
function verificarEntrega({ resultado, textoFoto, textoMonitor }, { conPosterior = true } = {}) {
  assert.equal(resultado.ok, true, JSON.stringify(resultado));
  assert.equal(typeof textoFoto, 'string', 'foto.json entregada');
  assert.equal(typeof textoMonitor, 'string', 'monitor.json entregado');
  assert.equal(validarFoto(textoFoto).ok, true, 'foto valida');
  const m = validarMonitor(textoMonitor);
  assert.equal(m.ok, true, `monitor valido (${m.codigo})`);
  const monitor = JSON.parse(textoMonitor);
  const pares = new Set(eventosDe(monitor, 'COMMIT').map(parDe));
  for (const par of [`010@${HACE.github010}`, `010@${HACE.normal010}`, `009@${HACE.normal009}`, ...(conPosterior ? [`009@${HACE.despues}`] : [])]) assert.ok(pares.has(par), `evento ${par}`);
  assert.equal(pares.has(`002@${HACE.github010}`), false);
  return { monitor, pares, foto: JSON.parse(textoFoto) };
}

const sinTextos = (lineas, d, marcas) => {
  for (const marca of [d, 'codigo', 'odin', 'gestion', C009, C010, ASUNTO_NORMAL_009, ...marcas]) assert.equal(lineas.some((l) => l.includes(marca)), false, marca);
};

test('(23) un commit de 150 mil rutas (mas de 8 MiB de nombres): la corrida completa entrega foto y monitor validos, con los commits normales y sin aviso', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const rutas = [...rutasLargas(C009, CANTIDAD_RUTAS - 1, LARGO_RUTA), `${C010}/ultima.txt`];
    assert.ok(rutas.join('\n').length > TOPE_SALIDA_GIT, 'los nombres solos pasan el tope de salida de git');
    agregarEnorme(esc, { rutas, mensaje: ASUNTO_ENORME });
    const corrida = await correr(d, { esc });
    const { pares, foto } = verificarEntrega(corrida);
    assert.ok(pares.has(`009@${HACE.enorme}`) && pares.has(`010@${HACE.enorme}`), 'el enorme toca 009 y 010: un evento por proyecto');
    assert.deepEqual(corrida.lineas.filter((l) => l.startsWith('aviso: commits')), []);
    assert.equal(foto.nodos.github.commits_hoy, 7, 'cinco commits de codigo, uno de gestion y uno de ODIN (el auto-sync tambien es un commit)');
    sinTextos(corrida.lineas, d, ['segmento-largo', ASUNTO_ENORME]);
  });
});

test('(23) un commit con un asunto de 9 MiB: la corrida completa entrega foto y monitor validos, con los commits normales y sin aviso', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const asunto = asuntoEnorme('a', ASUNTO_NOVE_MIB);
    assert.ok(asunto.length > TOPE_SALIDA_GIT, 'el asunto solo ya pasa el tope de salida de git');
    agregarEnorme(esc, { rutas: [`${C009}/grande.txt`, `${C010}/grande.txt`], mensaje: asunto });
    const corrida = await correr(d, { esc });
    const { pares } = verificarEntrega(corrida);
    assert.ok(pares.has(`009@${HACE.enorme}`) && pares.has(`010@${HACE.enorme}`));
    assert.deepEqual(corrida.lineas.filter((l) => l.startsWith('aviso: commits')), []);
    sinTextos(corrida.lineas, d, ['xaaaa']);
  });
});

test('(23) un asunto de 9 MiB de ancho cero: se mide primero si el git del entorno lo acota; si lo acota, entrega todo sin aviso; si no, red A con UN aviso', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const asunto = asuntoEnorme('\u200b', ASUNTO_NOVE_MIB);
    agregarEnorme(esc, { rutas: [`${C009}/grande.txt`, `${C010}/grande.txt`, `${C002}/grande.txt`, `${C006}/grande.txt`], mensaje: asunto });
    // Medida: la misma lectura y la misma llamada de cabeceras que hara la corrida, con el mismo git. Si esa llamada sale bien, git acoto el asunto.
    const medida = gitEspia();
    const lectura = await dependenciasReales({ config: esc.config, validarFoto, git: medida.git }).leerCommits({ desdeMs: AHORA - 24 * HORA_MS, hastaMs: AHORA });
    assert.equal(lectura.ok, true);
    assert.equal(medida.cabeceras.length, 1, 'una sola llamada de cabeceras con asunto en codigo');
    const gitAcota = medida.cabeceras[0];
    const enorme = lectura.valor.find((c) => c.repo === 'codigo' && c.ms === hace(HACE.enorme));
    assert.deepEqual(enorme.carpetas, [C002, C006, C009, C010]);
    const corrida = await correr(d, { esc });
    const { pares } = verificarEntrega(corrida);
    for (const proyecto of ['002', '006', '009', '010']) assert.ok(pares.has(`${proyecto}@${HACE.enorme}`), `un evento de ${proyecto}`);
    sinTextos(corrida.lineas, d, ['\u200b']);
    if (gitAcota) {
      assert.ok(enorme.asunto.length > 0 && enorme.asunto.length <= TOPE_TITULO, 'git acoto el asunto: el commit sale con su asunto procesado y cortado');
      assert.deepEqual(corrida.lineas.filter((l) => l.startsWith('aviso: commits')), [], 'sin red A no hay aviso');
    } else {
      assert.equal(enorme.asunto, '', 'red A: el commit sale sin asunto');
      assert.equal(cuantas(corrida.lineas, AVISO), 1, JSON.stringify(corrida.lineas.map((l) => l.slice(0, 60))));
      for (const t of [corrida.textoFoto, corrida.textoMonitor]) assert.equal(t.includes('\u200b'), false, 'el asunto no llega a lo entregado');
    }
  });
});

test('(23) red A determinista (la primera llamada de cabeceras de cada repo falla): los commits salen sin asunto, la corrida entrega todo y deja UNA sola linea fija', async () => {
  await conTemporal(async (d) => {
    const esc = await escenarioBase(d);
    const lineas = [];
    const lectura = await dependenciasReales({ config: esc.config, validarFoto, git: gitSinPrimerasCabeceras(), registrar: (l) => lineas.push(l) }).leerCommits({ desdeMs: AHORA - 24 * HORA_MS, hastaMs: AHORA });
    assert.equal(lectura.ok, true);
    assert.deepEqual(lectura.valor.filter((c) => c.repo === 'codigo').map((c) => c.asunto), ['', '', ''], 'sin asunto en los tres commits de codigo');
    assert.deepEqual(lectura.valor.filter((c) => c.repo === 'odin').map((c) => c.autoSync), [true], 'el auto-sync de ODIN sigue como auto-sync');
    assert.deepEqual(lineas, [AVISO]);
    const corrida = await correr(d, { esc, gitUsado: gitSinPrimerasCabeceras() });
    verificarEntrega(corrida, { conPosterior: false });
    assert.equal(cuantas(corrida.lineas, AVISO), 1);
    sinTextos(corrida.lineas, d, []);
  });
});
