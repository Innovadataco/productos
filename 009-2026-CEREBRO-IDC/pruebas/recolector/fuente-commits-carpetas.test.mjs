// Lector de commits de 24 h, repo `codigo`: un commit pertenece a TODAS las carpetas de proyecto que toca (`carpetas`), y `carpeta` es la primera de ellas o null.
// La pertenencia sale de la misma consulta que usa la etapa (`git log --first-parent -- <carpeta>`), no de la lista de rutas del commit.
// Aqui tambien: las redes del lector (cabeceras sin asunto, repo omitido, una carpeta que falla), el aviso unico y el atajo de la punta igual.
// Repos git temporales con datos inventados (sin plutil, sin rutas del Mac).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as fuente from '../../recolector/fuente-commits.mjs';
import { crearUltimosCommits } from '../../recolector/ultimos-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { derivarEventos } from '../../recolector/monitor-eventos.mjs';
import { CARPETA_PROYECTO_MONITOR, HORA_MS, MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { cortar, TOPE_TITULO } from '../../recolector/texto.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, borrarArchivo, entorno, revParse } from './apoyo/repo-git.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS;
const VENTANA = 24 * HORA_MS;
const [C002, C006, C007, C008, C009, C010] = Object.keys(CARPETA_PROYECTO_MONITOR);
const CANONICAS = [C002, C006, C007, C008, C009, C010];
const AVISO = 'aviso: commits leidos en parte';
const SIN_PUNTAS = { codigo: null, gestion: null, odin: null };
const ARCHIVOS_DE_010 = 33;
const real = crearGit({ entorno: entorno(AHORA) });

async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA - 100 * HORA_MS });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    return fn({ rutas, repos, d });
  });
}

const rango = (puntas) => ({ desdeMs: AHORA - VENTANA, hastaMs: AHORA, ...(puntas ? { puntas } : {}) });
const deRepo = (r, repo) => r.valor.filter((c) => c.repo === repo);
const hace = (ms) => AHORA - ms;
const gitDe = (ruta, args, ms) => execFileSync('git', args, { cwd: ruta, env: entorno(ms), encoding: 'utf8' });
const resumen = (r, repo = 'codigo') => deRepo(r, repo).map((c) => [c.ms - AHORA, c.carpeta, c.carpetas]);

/** Un git que registra cada llamada y hace fallar las que `falla(ruta, args)` elija; nunca lanza. */
function gitConFallas({ falla = () => false, demoraMs = () => 0 } = {}) {
  const llamadas = [];
  const git = async (ruta, args) => {
    llamadas.push({ ruta, args });
    const espera = demoraMs(ruta, args);
    if (espera > 0) await new Promise((resolver) => { setTimeout(resolver, espera); });
    return falla(ruta, args) ? { ok: false, codigo: 'SALIDA' } : real(ruta, args);
  };
  return { git, llamadas };
}

const formatoDe = (args) => args.find((a) => a.startsWith('--format=')) ?? '';
const esLog = (args) => args[0] === 'log';
const conAsunto = (args) => esLog(args) && formatoDe(args).includes('%s');
const cabecera = (args) => esLog(args) && formatoDe(args).includes('%ct');
const deCarpeta = (args, carpeta) => esLog(args) && args.at(-2) === '--' && args.at(-1) === carpeta;
const esGrep = (args) => args.some((a) => a.startsWith('--grep'));
const esDe = (ruta, nombre) => path.basename(ruta) === nombre;

function lectorCon(repos, git, registrar) {
  return fuente.crearLectorGit({ git, repos, ...(registrar === undefined ? {} : { registrar }) });
}
const espia = () => {
  const avisos = [];
  return { avisos, registrar: (linea) => { avisos.push(linea); } };
};

// ---------- 1, 2, 5, 6: a que carpetas pertenece un commit ----------

test('(1) caso .github + 010: 2 rutas de .github y 33 de 010 dan un commit de 010; la ventana trae los 3 commits de 010 (antes salian 2)', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.codigo, { archivos: { [`${C010}/a.txt`]: '1' }, mensaje: 'uno', ms: hace(5 * HORA_MS) });
    const archivos = { '.github/workflows/uno.yml': '1', '.github/workflows/dos.yml': '1' };
    for (let i = 0; i < ARCHIVOS_DE_010; i += 1) archivos[`${C010}/modulo/archivo-${i}.txt`] = String(i);
    confirmar(rutas.codigo, { archivos, mensaje: 'esqueleto', ms: hace(4 * HORA_MS) });
    confirmar(rutas.codigo, { archivos: { [`${C010}/b.txt`]: '1' }, mensaje: 'tres', ms: hace(3 * HORA_MS) });
    const r = await lectorCon(repos, real)(rango());
    assert.equal(r.ok, true);
    assert.deepEqual(resumen(r), [[-3 * HORA_MS, C010, [C010]], [-4 * HORA_MS, C010, [C010]], [-5 * HORA_MS, C010, [C010]]]);
  });
});

test('(2) un commit con varias carpetas de proyecto las lleva todas, en el orden canonico, y `carpeta` es la primera; la lista y el commit van congelados', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const casos = [[C009, C002], [C010, C006], [C010, C009, C008, C007, C006, C002], [C010, C009]];
    casos.forEach((carpetas, i) => {
      const archivos = Object.fromEntries([...carpetas.map((c) => [`${c}/x-${i}.txt`, String(i)]), ['.github/w.yml', String(i)], ['README.md', String(i)]]);
      confirmar(rutas.codigo, { archivos, mensaje: `varias ${i}`, ms: hace((10 - i) * HORA_MS) });
    });
    const r = await lectorCon(repos, real)(rango());
    assert.deepEqual(resumen(r), [
      [-7 * HORA_MS, C009, [C009, C010]],
      [-8 * HORA_MS, C002, CANONICAS],
      [-9 * HORA_MS, C006, [C006, C010]],
      [-10 * HORA_MS, C002, [C002, C009]],
    ]);
    for (const c of deRepo(r, 'codigo')) {
      assert.ok(Object.isFrozen(c) && Object.isFrozen(c.carpetas));
      assert.equal(c.carpeta, c.carpetas[0]);
    }
  });
});

test('(5, 6) un commit que solo toca .github, la raiz u otra carpeta cuenta, pero sin carpeta de proyecto: carpetas [] y carpeta null', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const solos = [['.github/w.yml', 'workflow'], ['README.md', 'raiz'], ['docs/guia.md', 'otra'], ['carpeta-ñandú/a.txt', 'no ascii'], [`${C010}-otra/a.txt`, 'prefijo parecido']];
    solos.forEach(([ruta, mensaje], i) => confirmar(rutas.codigo, { archivos: { [ruta]: String(i) }, mensaje, ms: hace((10 - i) * HORA_MS) }));
    const r = await lectorCon(repos, real)(rango());
    assert.equal(deRepo(r, 'codigo').length, solos.length, 'todos cuentan');
    for (const c of deRepo(r, 'codigo')) {
      assert.deepEqual([c.carpeta, c.carpetas], [null, []], c.asunto);
    }
  });
});

test('en gestion y odin el commit no lleva `carpetas` y su carpeta es null, aunque toque una carpeta de proyecto', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.gestion, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'g', ms: hace(HORA_MS) });
    confirmar(rutas.odin, { archivos: { [`${C010}/a.txt`]: '1' }, mensaje: 'o', ms: hace(HORA_MS) });
    const r = await lectorCon(repos, real)(rango());
    for (const c of [...deRepo(r, 'gestion'), ...deRepo(r, 'odin')]) {
      assert.equal(c.carpeta, null);
      assert.equal(Object.hasOwn(c, 'carpetas'), false);
    }
    assert.equal(r.valor.length, 2);
  });
});

// ---------- 7, 8, 9: rutas citadas, merges y renombres ----------

test('(7) un archivo con tabulador, comilla, barra invertida, CR o salto de linea en el nombre no cambia a que carpetas pertenece el commit', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const nombres = ['f\tt.txt', 'e"q.txt', 'g\\h.txt', 'i\rj.txt', 'c\nd.txt', 'm\t"\\\r\nn.txt', '"entre-comillas".txt'];
    nombres.forEach((nombre, i) => {
      const archivos = { [`.github/${nombre}`]: 'x', [`${C010}/${nombre}`]: 'x' };
      confirmar(rutas.codigo, { archivos, mensaje: `citada ${i}`, ms: hace((20 - i) * HORA_MS) });
    });
    const r = await lectorCon(repos, real)(rango());
    assert.equal(deRepo(r, 'codigo').length, nombres.length);
    for (const c of deRepo(r, 'codigo')) assert.deepEqual([c.carpeta, c.carpetas], [C010, [C010]], c.asunto);
  });
});

test('(8) un merge sin squash cuenta una vez, con las carpetas de lo que fusiono, y los commits de la rama no salen (first-parent)', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const repo = rutas.codigo;
    gitDe(repo, ['checkout', '-q', '-b', 'rama-inventada'], hace(9 * HORA_MS));
    confirmar(repo, { archivos: { [`${C006}/r1.txt`]: '1' }, mensaje: 'rama uno', ms: hace(8 * HORA_MS) });
    confirmar(repo, { archivos: { [`${C007}/r2.txt`]: '1' }, mensaje: 'rama dos', ms: hace(7 * HORA_MS) });
    gitDe(repo, ['checkout', '-q', 'main'], hace(6 * HORA_MS));
    confirmar(repo, { archivos: { '.github/w.yml': '1' }, mensaje: 'en main', ms: hace(5 * HORA_MS) });
    gitDe(repo, ['merge', '-q', '--no-ff', '--no-verify', '-m', 'fusion', 'rama-inventada'], hace(4 * HORA_MS));
    const r = await lectorCon(repos, real)(rango());
    assert.deepEqual(resumen(r), [[-4 * HORA_MS, C006, [C006, C007]], [-5 * HORA_MS, null, []]]);
  });
});

test('(9) un archivo movido de 009 a 010 cuenta para las dos carpetas, igual que la etapa (que mira origen y destino)', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const contenido = 'linea inventada de contenido que se repite\n'.repeat(20);
    confirmar(rutas.codigo, { archivos: { [`${C009}/movido.txt`]: contenido }, mensaje: 'crea', ms: hace(5 * HORA_MS) });
    borrarArchivo(rutas.codigo, `${C009}/movido.txt`);
    confirmar(rutas.codigo, { archivos: { [`${C010}/movido.txt`]: contenido }, mensaje: 'mueve', ms: hace(4 * HORA_MS) });
    const r = await lectorCon(repos, real)(rango());
    assert.deepEqual(resumen(r), [[-4 * HORA_MS, C009, [C009, C010]], [-5 * HORA_MS, C009, [C009]]]);
    const etapa = await crearUltimosCommits({ git: real, repo: repos.codigo })(AHORA);
    assert.deepEqual(etapa.valor.map((c) => [c.carpeta, c.ms - AHORA]).sort(), [[C009, -4 * HORA_MS], [C010, -4 * HORA_MS]]);
  });
});

// ---------- 10: la tira y la etapa dicen lo mismo ----------

test('(10) en una historia mixta, el ultimo commit de cada carpeta segun el lector es el que da la etapa (la misma consulta)', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const pasos = [
      [[C009], 'a'], [['.github/w.yml', C009], 'b'], [[C002, C009], 'c'], [['README.md'], 'd'], [[C008, C010], 'e'], [[C006], 'auto-sync 10:00'],
      [[C010, '.github/x.yml'], 'f'], [[C009], 'auto-sync 11:00'], [[C007, C002], 'g'], [['docs/z.md'], 'h'],
    ];
    pasos.forEach(([partes, mensaje], i) => {
      const archivos = Object.fromEntries(partes.map((p) => [p.includes('.') ? p : `${p}/f-${i}.txt`, String(i)]));
      confirmar(rutas.codigo, { archivos, mensaje, ms: hace((30 - i) * MINUTO_MS) });
    });
    const lector = await lectorCon(repos, real)(rango());
    const etapa = await crearUltimosCommits({ git: real, repo: repos.codigo })(AHORA);
    const deLaEtapa = Object.fromEntries(etapa.valor.map((c) => [c.carpeta, c.ms]));
    const deLaTira = {};
    for (const c of deRepo(lector, 'codigo').filter((x) => !x.autoSync)) {
      for (const carpeta of c.carpetas) deLaTira[carpeta] = Math.max(deLaTira[carpeta] ?? 0, c.ms);
    }
    assert.deepEqual(deLaTira, deLaEtapa);
    assert.deepEqual(Object.keys(deLaTira).sort(), [C002, C007, C008, C009, C010], '006 solo tiene un commit de auto-sync: no cuenta ni en la tira ni en la etapa');
  });
});

// ---------- 15: los asuntos normales no cambian ----------

const ASUNTOS_NORMALES = [
  'feat: normal', 'a    b   c', `x  \u0001y`, 'auto-sync 12:00', '«ñandú» <b> & "c"',
  'a'.repeat(TOPE_TITULO - 1), 'a'.repeat(TOPE_TITULO), 'a'.repeat(TOPE_TITULO + 1), 'a'.repeat(640), 'a'.repeat(641), 'a'.repeat(700),
  '漢'.repeat(TOPE_TITULO - 1), '漢'.repeat(TOPE_TITULO), '漢'.repeat(TOPE_TITULO + 1), '漢'.repeat(320), '漢'.repeat(321), '漢'.repeat(400),
  '😀'.repeat(149), '😀'.repeat(150), '😀'.repeat(151), '😀'.repeat(320), '😀'.repeat(330),
  'e\u0301'.repeat(149), 'e\u0301'.repeat(150), 'e\u0301'.repeat(151), 'e\u0301'.repeat(400),
  `a${'漢'.repeat(298)}😀`, `${'a'.repeat(298)}😀😀`, `${'漢'.repeat(299)}e\u0301e\u0301`,
];

test('(15) asuntos normales, CJK, emoji, combinantes y largos de 299, 300, 301 y mas del ancho pedido a git salen como siempre (cortar a 300), sin relleno', async () => {
  await conRepos(async ({ rutas, repos }) => {
    ASUNTOS_NORMALES.forEach((asunto, i) => {
      confirmar(rutas.codigo, { archivos: { [`${C009}/a-${i}.txt`]: '1' }, mensaje: asunto, ms: hace((60 - i) * MINUTO_MS) });
      confirmar(rutas.odin, { archivos: { [`a-${i}.txt`]: '1' }, mensaje: asunto, ms: hace((60 - i) * MINUTO_MS) });
    });
    const r = await lectorCon(repos, real)(rango());
    for (const repo of ['codigo', 'odin']) {
      // Lo de siempre: el `%s` de git sin acotar, partido en el primer U+0001 y cortado a 300. (Se lee de git porque git de macOS recompone los combinantes en NFC; el de Linux, no.)
      const sinAcotar = gitDe(rutas[repo], ['log', '--first-parent', '--format=%s%x00', '-n', String(ASUNTOS_NORMALES.length)], AHORA).split('\0').slice(0, -1).map((a) => a.replace(/^\n/, ''));
      const esperados = sinAcotar.map((a) => cortar(a.split('\u0001')[0], TOPE_TITULO));
      assert.equal(esperados.length, ASUNTOS_NORMALES.length);
      assert.deepEqual(deRepo(r, repo).map((c) => c.asunto), esperados, repo);
      assert.deepEqual(deRepo(r, repo).map((c) => c.autoSync), esperados.map((a) => a.startsWith('auto-sync')), `${repo}: auto-sync`);
      assert.ok(esperados.some((a) => a.length === TOPE_TITULO) && esperados.some((a) => a.length < TOPE_TITULO - 1));
    }
  });
});

// ---------- 16, 17, 18, 19: las redes ----------

test('(16) si falla la consulta de CUALQUIER carpeta, ese repo se omite (red B): su punta no avanza, no sale nada de el, los otros repos salen y hay UN aviso', async () => {
  await conHistoria(async ({ repos, rutas, previa }) => {
    confirmar(rutas.codigo, { archivos: { [`${C002}/a.txt`]: '1', [`${C009}/b.txt`]: '1' }, mensaje: '002 y 009', ms: hace(2 * HORA_MS) });
    const { git } = gitConFallas({ falla: (_ruta, args) => deCarpeta(args, C009) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'codigo'), []);
    assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['nuevo gestion']);
    assert.deepEqual(deRepo(r, 'odin').map((c) => c.asunto), ['nuevo odin']);
    assert.equal(r.puntas.codigo, previa.puntas.codigo, 'la punta no avanza: lo omitido llega como nuevo en la corrida buena siguiente');
    assert.deepEqual(avisos, [AVISO]);
    const buena = await lectorCon(repos, real)(rango(r.puntas));
    const porAsunto = deRepo(buena, 'codigo').map((c) => [c.asunto, c.nuevo, c.carpetas]).sort((a, b) => a[0].localeCompare(b[0]));
    assert.deepEqual(porAsunto, [['002 y 009', true, [C002, C009]], ['nuevo codigo', true, [C009]]]);
  });
});

test('si la consulta de una carpeta falla, el repo se omite sea cual sea la carpeta (las seis)', async () => {
  for (const carpeta of CANONICAS) {
    await conRepos(async ({ rutas, repos }) => {
      confirmar(rutas.codigo, { archivos: { [`${carpeta}/a.txt`]: '1' }, mensaje: 'toca una', ms: hace(HORA_MS) });
      const { git } = gitConFallas({ falla: (_ruta, args) => deCarpeta(args, carpeta) });
      const { avisos, registrar } = espia();
      const r = await lectorCon(repos, git, registrar)(rango());
      assert.equal(r.ok, true, carpeta);
      assert.deepEqual(deRepo(r, 'codigo'), [], carpeta);
      assert.deepEqual(avisos, [AVISO], carpeta);
    });
  }
});

test('(16b) la consulta de 008 cae y un commit de 008 y 009 trae un asunto sin palabras reservadas: ni su texto ni ningun evento de ese repo sale en esa lectura, y la punta guardada queda intacta', async () => {
  await conHistoria(async ({ repos, rutas, previa }) => {
    const ASUNTO = 'ajuste de la tabla de periodos';
    confirmar(rutas.codigo, { archivos: { [`${C008}/a.txt`]: '1', [`${C009}/a.txt`]: '1' }, mensaje: ASUNTO, ms: hace(MINUTO_MS) });
    const { git } = gitConFallas({ falla: (_ruta, args) => deCarpeta(args, C008) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    const salida = derivarEventos({ leidos: { commits: { commits: r.valor }, sesiones: { registros: [], mensajes: [] }, historial: [] }, despliegues: [], ahoraMs: AHORA });
    assert.equal(JSON.stringify(salida).includes(ASUNTO), false, 'el asunto del commit de 008 no sale por ningun lado');
    assert.deepEqual(salida.historial.filter((e) => e.proyecto === '009' && e.tipo === 'COMMIT'), [], 'ningun evento COMMIT de codigo sale en esa lectura');
    assert.deepEqual(deRepo(r, 'codigo'), []);
    assert.equal(r.puntas.codigo, previa.puntas.codigo, 'punta guardada intacta');
    assert.deepEqual(avisos, [AVISO]);
    const buena = await lectorCon(repos, real)(rango(r.puntas));
    const delCaso = deRepo(buena, 'codigo').find((c) => c.asunto === ASUNTO);
    assert.deepEqual([delCaso.carpetas, delCaso.nuevo], [[C008, C009], true], 'la lectura buena siguiente lo trae completo y como nuevo');
  });
});

test('(16c) si la consulta de una carpeta falla solo al leer el rango punta..actual, el repo se omite y hay UN aviso (la ventana de 24 h fue bien)', async () => {
  await conHistoria(async ({ repos, previa }) => {
    const { git, llamadas } = gitConFallas({ falla: (_ruta, args) => deCarpeta(args, C009) && args.some((a) => a.includes('..')) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.ok(llamadas.some((l) => esDe(l.ruta, 'codigo') && deCarpeta(l.args, C009) && l.args.some((a) => a.includes('..'))), 'la consulta del rango se hizo');
    assert.deepEqual(deRepo(r, 'codigo'), []);
    assert.equal(r.puntas.codigo, previa.puntas.codigo);
    assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['nuevo gestion']);
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('(16d) las seis consultas de pertenencia llevan el MISMO filtro que las cabeceras: --since y la punta en la ventana, punta guardada..actual en el rango', async () => {
  await conHistoria(async ({ repos, rutas, previa }) => {
    confirmar(rutas.codigo, { archivos: { [`${C010}/z.txt`]: '1' }, mensaje: 'otro', ms: hace(MINUTO_MS) });
    const { git, llamadas } = gitConFallas();
    await lectorCon(repos, git)(rango(previa.puntas));
    const deCodigo = llamadas.filter((l) => esDe(l.ruta, 'codigo') && esLog(l.args));
    const filtroDe = (l) => l.args.slice(l.args.findIndex((a) => a.startsWith('--format=')) + 1, l.args.lastIndexOf('--'));
    const cabeceras = deCodigo.filter((l) => cabecera(l.args));
    assert.equal(cabeceras.length, 2, 'ventana y rango');
    assert.equal(cabeceras.every((l) => l.args.at(-1) === '--'), true);
    const filtros = cabeceras.map(filtroDe);
    assert.ok(filtros.some((f) => f.length === 2 && f[0].startsWith('--since=')), 'la ventana lleva --since y la punta');
    assert.ok(filtros.some((f) => f.length === 1 && f[0].includes('..')), 'el rango lleva guardada..actual');
    for (const filtro of filtros) {
      const porCarpeta = deCodigo.filter((l) => !cabecera(l.args) && l.args.at(-2) === '--' && CANONICAS.includes(l.args.at(-1)) && JSON.stringify(filtroDe(l)) === JSON.stringify(filtro));
      assert.deepEqual(porCarpeta.map((l) => l.args.at(-1)).sort(), [...CANONICAS].sort(), `las seis carpetas con el filtro ${JSON.stringify(filtro)}`);
    }
    assert.equal(deCodigo.filter((l) => !cabecera(l.args) && CANONICAS.includes(l.args.at(-1))).length, 12, 'ninguna consulta de carpeta sin ese filtro');
  });
});

test('(14) red A, con un git INYECTADO que falla la llamada de cabeceras con asunto (determinista, no depende de la version de git): se repiten sin asunto, se repiten sin asunto y el auto-sync se decide aparte; salen todos los commits y hay UN aviso', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'auto-sync 10:00', ms: hace(3 * HORA_MS) });
    confirmar(rutas.odin, { archivos: { a: '2' }, mensaje: 'cambio normal con auto-sync en medio', ms: hace(2 * HORA_MS) });
    confirmar(rutas.odin, { archivos: { a: '3' }, mensaje: 'auto-sync 11:00', ms: hace(HORA_MS) });
    confirmar(rutas.codigo, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'auto-sync de codigo', ms: hace(HORA_MS) });
    const { git } = gitConFallas({ falla: (_ruta, args) => conAsunto(args) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango());
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'odin').map((c) => [c.ms - AHORA, c.autoSync, c.asunto]), [[-HORA_MS, true, ''], [-2 * HORA_MS, false, ''], [-3 * HORA_MS, true, '']]);
    assert.deepEqual(deRepo(r, 'codigo').map((c) => [c.carpetas, c.autoSync, c.asunto]), [[[C009], true, '']]);
    assert.equal(deRepo(r, 'gestion').length, 0);
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('(14c) red A solo al leer el rango punta..actual: la lectura sale (el asunto de lo que esta en la ventana viene de ella) y hay UN aviso', async () => {
  await conHistoria(async ({ repos, previa }) => {
    const { git } = gitConFallas({ falla: (ruta, args) => esDe(ruta, 'odin') && conAsunto(args) && args.some((a) => a.includes('..')) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'odin').map((c) => [c.nuevo, c.asunto]), [[true, 'nuevo odin']]);
    assert.deepEqual(deRepo(r, 'codigo').map((c) => c.asunto), ['nuevo codigo']);
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('(14b) red A incompleta: si tambien falla la consulta del auto-sync, ese repo se omite (no se inventa que nada es auto-sync) y su punta no avanza', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const previa = await lectorCon(repos, real)(rango(SIN_PUNTAS));
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'auto-sync 10:00', ms: hace(HORA_MS) });
    confirmar(rutas.gestion, { archivos: { a: '1' }, mensaje: 'doc', ms: hace(HORA_MS) });
    const { git } = gitConFallas({ falla: (ruta, args) => esDe(ruta, 'odin') && (conAsunto(args) || esGrep(args)) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'odin'), []);
    assert.equal(r.puntas.odin, previa.puntas.odin);
    assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['doc']);
    assert.deepEqual(avisos, [AVISO]);
  });
});

test('un git que LANZA una excepcion en una consulta de carpeta cuenta como falla de esa consulta: el repo se omite y avisa', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.codigo, { archivos: { [`${C009}/a.txt`]: '1', [`${C010}/a.txt`]: '1' }, mensaje: 'dos', ms: hace(HORA_MS) });
    const git = async (ruta, args) => {
      if (deCarpeta(args, C009)) throw new Error('git roto');
      return real(ruta, args);
    };
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango());
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'codigo'), []);
    assert.deepEqual(avisos, [AVISO]);
  });
});

/** Tres commits por repo antes de la corrida previa y tres despues, para probar el avance de las puntas. */
async function conHistoria(fn) {
  return conRepos(async (contexto) => {
    const { rutas, repos } = contexto;
    const lector = lectorCon(repos, real);
    const previa = await lector(rango(SIN_PUNTAS));
    for (const [repo, archivo] of [['codigo', `${C009}/n.txt`], ['gestion', 'g.md'], ['odin', 'o.md']]) {
      confirmar(rutas[repo], { archivos: { [archivo]: 'nuevo' }, mensaje: `nuevo ${repo}`, ms: hace(HORA_MS) });
    }
    return fn({ ...contexto, previa });
  });
}

test('(17) si fallan las cabeceras y la red A en codigo, ese repo se omite, su punta es la guardada y gestion y odin salen; hay UN aviso', async () => {
  await conHistoria(async ({ repos, rutas, previa }) => {
    const { git } = gitConFallas({ falla: (ruta, args) => esDe(ruta, 'codigo') && cabecera(args) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.deepEqual(deRepo(r, 'codigo'), []);
    assert.deepEqual(deRepo(r, 'gestion').map((c) => c.asunto), ['nuevo gestion']);
    assert.deepEqual(deRepo(r, 'odin').map((c) => c.asunto), ['nuevo odin']);
    assert.equal(r.puntas.codigo, previa.puntas.codigo, 'no avanza');
    assert.equal(r.puntas.gestion, revParse(rutas.gestion, 'main'));
    assert.equal(r.puntas.odin, revParse(rutas.odin, 'main'));
    assert.deepEqual(avisos, [AVISO]);
    const sinGuardada = await lectorCon(repos, git)(rango(SIN_PUNTAS));
    assert.equal(sinGuardada.puntas.codigo, null, 'sin punta guardada no inventa una');
  });
});

test('(18) la corrida siguiente a un repo omitido trae sus commits como nuevos, una sola vez', async () => {
  await conHistoria(async ({ repos, previa }) => {
    const { git } = gitConFallas({ falla: (ruta, args) => esDe(ruta, 'codigo') && cabecera(args) });
    const omitida = await lectorCon(repos, git)(rango(previa.puntas));
    const lector = lectorCon(repos, real);
    const tercera = await lector(rango(omitida.puntas));
    assert.deepEqual(deRepo(tercera, 'codigo').map((c) => [c.asunto, c.nuevo]), [['nuevo codigo', true]]);
    assert.deepEqual([...deRepo(tercera, 'gestion'), ...deRepo(tercera, 'odin')].map((c) => c.nuevo), [false, false], 'lo que ya se vio no vuelve a ser nuevo');
    const cuarta = await lector(rango(tercera.puntas));
    assert.deepEqual(cuarta.valor.map((c) => c.nuevo), [false, false, false]);
  });
});

test('(19) si los tres repos fallan en las cabeceras y en la red A, la fuente falla (FUENTE) y no hay aviso', async () => {
  await conRepos(async ({ repos }) => {
    const { git } = gitConFallas({ falla: (_ruta, args) => cabecera(args) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango());
    assert.deepEqual({ ...r }, { ok: false, codigo: 'FUENTE' });
    assert.deepEqual(avisos, []);
  });
});

test('un `rev-parse` que falla en un repo sigue siendo FUENTE (fallo del entorno, no un commit enorme)', async () => {
  await conRepos(async ({ repos }) => {
    const { git } = gitConFallas({ falla: (ruta, args) => esDe(ruta, 'odin') && args[0] === 'rev-parse' });
    assert.deepEqual({ ...(await lectorCon(repos, git)(rango())) }, { ok: false, codigo: 'FUENTE' });
  });
});

// ---------- 20, 21: la punta ----------

test('(20) un commit de mas de 24 h que llega despues entra como nuevo, con sus carpetas', async () => {
  await conRepos(async ({ rutas, repos }) => {
    const lector = lectorCon(repos, real);
    const primera = await lector(rango(SIN_PUNTAS));
    confirmar(rutas.codigo, { archivos: { '.github/w.yml': '1', [`${C010}/a.txt`]: '1' }, mensaje: 'viejo que llega tarde', ms: hace(50 * HORA_MS) });
    const r = await lector(rango(primera.puntas));
    assert.deepEqual(deRepo(r, 'codigo').map((c) => [c.asunto, c.nuevo, c.carpetas]), [['viejo que llega tarde', true, [C010]]]);
  });
});

test('(21) con la punta guardada igual a la actual no hay nada nuevo: ni `rev-list` ni la segunda lectura; 8 llamadas en codigo y 2 en cada otro repo', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.codigo, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'a', ms: hace(HORA_MS) });
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'o', ms: hace(HORA_MS) });
    const primera = await lectorCon(repos, real)(rango(SIN_PUNTAS));
    const { git, llamadas } = gitConFallas();
    const r = await lectorCon(repos, git)(rango(primera.puntas));
    assert.deepEqual(r.valor.map((c) => c.nuevo), [false, false]);
    assert.equal(llamadas.some((l) => l.args[0] === 'rev-list'), false);
    const por = (nombre) => llamadas.filter((l) => esDe(l.ruta, nombre)).length;
    assert.deepEqual([por('codigo'), por('gestion'), por('odin')], [8, 2, 2]);
  });
});

test('con la punta guardada distinta (un commit mas) se lee tambien el rango: 16 llamadas en codigo y 4 en cada otro repo', async () => {
  await conHistoria(async ({ repos, previa }) => {
    const { git, llamadas } = gitConFallas();
    const r = await lectorCon(repos, git)(rango(previa.puntas));
    assert.deepEqual(r.valor.map((c) => c.nuevo), [true, true, true]);
    const por = (nombre) => llamadas.filter((l) => esDe(l.ruta, nombre)).length;
    assert.deepEqual([por('codigo'), por('gestion'), por('odin')], [16, 4, 4]);
  });
});

test('si falla `rev-list` de la punta guardada, se vuelve a la ventana de 24 h (sin aviso) y todos salen como nuevos', async () => {
  await conHistoria(async ({ repos, previa }) => {
    const { git } = gitConFallas({ falla: (_ruta, args) => args[0] === 'rev-list' });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango(previa.puntas));
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.map((c) => c.nuevo), [true, true, true]);
    assert.deepEqual(avisos, []);
  });
});

// ---------- 22: el aviso ----------

test('(22) dos fallas en la misma lectura dan UNA sola linea de aviso, exacta, sin repo, ruta ni texto', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.codigo, { archivos: { [`${C006}/a.txt`]: '1', [`${C009}/a.txt`]: '1' }, mensaje: 'dos carpetas', ms: hace(HORA_MS) });
    confirmar(rutas.odin, { archivos: { a: '1' }, mensaje: 'o', ms: hace(HORA_MS) });
    const { git } = gitConFallas({ falla: (ruta, args) => deCarpeta(args, C006) || deCarpeta(args, C009) || (esDe(ruta, 'odin') && conAsunto(args)) });
    const { avisos, registrar } = espia();
    const r = await lectorCon(repos, git, registrar)(rango());
    assert.equal(r.ok, true);
    assert.deepEqual(avisos, ['aviso: commits leidos en parte']);
    assert.equal(fuente.AVISO_COMMITS_EN_PARTE, 'aviso: commits leidos en parte');
  });
});

test('sin fallas no hay aviso; y un `registrar` ausente, que no es funcion, que lanza o que rechaza no tumba la lectura', async () => {
  await conRepos(async ({ rutas, repos }) => {
    confirmar(rutas.codigo, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'a', ms: hace(HORA_MS) });
    const sano = espia();
    assert.equal((await lectorCon(repos, real, sano.registrar)(rango())).ok, true);
    assert.deepEqual(sano.avisos, []);
    const { git } = gitConFallas({ falla: (_ruta, args) => deCarpeta(args, C009) });
    for (const registrar of [undefined, 'no soy funcion', () => { throw new Error('lanza'); }, async () => { throw new Error('rechaza'); }]) {
      const r = await lectorCon(repos, git, registrar)(rango());
      assert.equal(r.ok, true);
      assert.equal(r.valor.length, 0, 'codigo se omite; gestion y odin no tienen nada en 24 h');
    }
    await new Promise((resolver) => { setTimeout(resolver, 20); });
  });
});

test('el resultado sale en el orden de los repos (codigo, gestion, odin) aunque uno responda mas tarde', async () => {
  await conRepos(async ({ rutas, repos }) => {
    for (const repo of ['codigo', 'gestion', 'odin']) confirmar(rutas[repo], { archivos: { a: '1' }, mensaje: repo, ms: hace(HORA_MS) });
    const { git } = gitConFallas({ demoraMs: (ruta) => (esDe(ruta, 'codigo') ? 60 : 0) });
    const r = await lectorCon(repos, git)(rango());
    assert.deepEqual(r.valor.map((c) => c.repo), ['codigo', 'gestion', 'odin']);
    assert.deepEqual(Object.keys(r.puntas), ['codigo', 'gestion', 'odin']);
  });
});
