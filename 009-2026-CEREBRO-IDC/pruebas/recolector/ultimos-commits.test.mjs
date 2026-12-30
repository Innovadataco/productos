// Lector del ULTIMO commit de origin/main por carpeta de producto, SIN ventana de tiempo, solo para la etapa:
// cuenta todo commit que toque la carpeta (no solo si es la primera), sin auto-sync y sin fecha futura; una carpeta que no existe es «sin commit»
// y no falla; con la misma punta de main no vuelve a ejecutar git. Repos git temporales con datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearUltimosCommits, TOPE_POR_CARPETA } from '../../recolector/ultimos-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { CARPETA_PRODUCTO, HORA_MS, DIA_MS, MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS; // en segundos exactos: git guarda la hora del commit en segundos
const CARPETAS = Object.keys(CARPETA_PRODUCTO);
const [C002, C006, C007, C008, C009] = CARPETAS;
const CARPETA_AUSENTE = '010-2026-VIGIA-SOCIAL';
const git = crearGit({ entorno: entorno(AHORA) });
const hace = (ms) => AHORA - ms;
const SEIS_DIAS_Y_PICO = 6 * DIA_MS + 17 * MINUTO_MS;
const TRES_DIAS_Y_PICO = 3 * DIA_MS + 41 * MINUTO_MS;
const DOS_HORAS_Y_PICO = 2 * HORA_MS + 7 * MINUTO_MS;
const VEINTICINCO_HORAS = 25 * HORA_MS + 13 * MINUTO_MS;

/** Un repo `codigo` inventado con `origin/main` en su punta (un commit base sin carpeta de producto), y el lector sobre el. */
async function conRepo(fn, { carpetas } = {}) {
  return conTemporal(async (d) => {
    const ruta = crearRepo(path.join(d, 'codigo'));
    confirmar(ruta, { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: hace(30 * DIA_MS) });
    const subir = () => fijarRefRemoto(ruta, 'origin/main', revParse(ruta, 'HEAD'));
    const crear = (gitUsado = git, opciones = {}) => crearUltimosCommits({ git: gitUsado, repo: { ruta, ref: 'origin/main' }, ...(carpetas ? { carpetas } : {}), ...opciones });
    subir();
    return fn({ ruta, subir, crear, leer: crear() });
  });
}

const porCarpeta = (r) => Object.fromEntries(r.valor.map((c) => [c.carpeta, c.ms]));

test('devuelve el ULTIMO commit de cada carpeta, sin ventana: uno de 6 dias y otro de 25 h salen igual que uno de hoy', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'viejo 009', ms: hace(SEIS_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C009}/b.txt`]: '2' }, mensaje: 'nuevo 009', ms: hace(TRES_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C002}/a.txt`]: '1' }, mensaje: 'pi', ms: hace(VEINTICINCO_HORAS) });
    confirmar(ruta, { archivos: { [`${C008}/a.txt`]: '1' }, mensaje: 'inv', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    const r = await leer(AHORA);
    assert.equal(r.ok, true);
    assert.deepEqual(porCarpeta(r), { [C009]: hace(TRES_DIAS_Y_PICO), [C002]: hace(VEINTICINCO_HORAS), [C008]: hace(DOS_HORAS_Y_PICO) });
    assert.ok(r.valor.every((c) => c.repo === 'codigo' && c.autoSync === false), 'con la forma de un commit del lector (repo codigo, sin auto-sync)');
  });
});

test('cuenta todo commit que TOQUE la carpeta, no solo si es la primera que toca (defecto B3)', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, {
      archivos: { '.github/flujo.yml': '1', [`${C006}/a.txt`]: '1', [`${C008}/a.txt`]: '1', [`${C009}/a.txt`]: '1' }, mensaje: 'toca varias', ms: hace(DOS_HORAS_Y_PICO),
    });
    subir();
    const r = await leer(AHORA);
    assert.deepEqual(porCarpeta(r), { [C006]: hace(DOS_HORAS_Y_PICO), [C008]: hace(DOS_HORAS_Y_PICO), [C009]: hace(DOS_HORAS_Y_PICO) });
  });
});

test('un commit de auto-sync no cuenta: manda el anterior; si solo hay auto-sync, la carpeta queda sin commit', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C008}/a.txt`]: '1' }, mensaje: 'cambio real', ms: hace(TRES_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C008}/b.txt`]: '1' }, mensaje: 'auto-sync 12:00', ms: hace(DOS_HORAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C007}/a.txt`]: '1' }, mensaje: 'auto-sync 12:01', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C008]: hace(TRES_DIAS_Y_PICO) });
  });
});

test('un commit con fecha FUTURA no cuenta (manda el anterior) y, pasado el tiempo, el mismo commit ya vale sin volver a ejecutar git', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    const futuro = AHORA + 5 * HORA_MS + 11 * MINUTO_MS;
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'anterior', ms: hace(TRES_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C009}/b.txt`]: '1', [`${C002}/a.txt`]: '1' }, mensaje: 'con hora adelantada', ms: futuro });
    subir();
    const llamadas = [];
    const leer = crear(async (repo, args) => { llamadas.push(args[0]); return git(repo, args); });
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO) }, 'el futuro se ignora; 002 solo tenia un commit futuro');
    const antes = llamadas.length;
    assert.deepEqual(porCarpeta(await leer(futuro + 1)), { [C009]: futuro, [C002]: futuro });
    assert.equal(llamadas.length - antes, 1, 'solo el rev-parse de la punta: el resultado crudo esta en memoria');
  });
});

test('un commit justo en ahoraMs cuenta y uno 1 ms despues no', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'justo', ms: AHORA });
    confirmar(ruta, { archivos: { [`${C006}/a.txt`]: '1' }, mensaje: 'un segundo despues', ms: AHORA + SEGUNDO_MS });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: AHORA });
  });
});

test('una carpeta que no existe en main es «sin commit» y NO falla la corrida (010 aun no existe)', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'cambio', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    const leer = crear(git, { carpetas: [...CARPETAS, CARPETA_AUSENTE] });
    const r = await leer(AHORA);
    assert.equal(r.ok, true);
    assert.deepEqual(porCarpeta(r), { [C009]: hace(DOS_HORAS_Y_PICO) });
  });
});

test('solo cuenta origin/main: un commit local que main no tiene no entra', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'en main', ms: hace(TRES_DIAS_Y_PICO) });
    subir();
    confirmar(ruta, { archivos: { [`${C009}/b.txt`]: '1' }, mensaje: 'solo local', ms: hace(DOS_HORAS_Y_PICO) });
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO) });
  });
});

test('un repo sin ningun commit de producto da una lista vacia, no una falla', async () => {
  await conRepo(async ({ leer }) => {
    const r = await leer(AHORA);
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor, []);
  });
});

test('CACHE: con la misma punta de main no se vuelve a ejecutar git; dandole la punta ya conocida, ni siquiera rev-parse', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1', [`${C002}/a.txt`]: '1' }, mensaje: 'cambio', ms: hace(TRES_DIAS_Y_PICO) });
    subir();
    const llamadas = [];
    const leer = crear(async (repo, args) => { llamadas.push(args.join(' ')); return git(repo, args); });
    const primera = await leer(AHORA);
    const costoFrio = llamadas.length;
    assert.ok(costoFrio >= 1 + CARPETAS.length, 'una lectura de la punta y una consulta por carpeta');
    const segunda = await leer(AHORA + MINUTO_MS);
    assert.equal(llamadas.length - costoFrio, 1, 'misma punta: solo la lectura de la punta');
    assert.deepEqual(segunda.valor, primera.valor);
    const punta = revParse(ruta, 'refs/remotes/origin/main');
    const tercera = await leer(AHORA + 2 * MINUTO_MS, { punta });
    assert.equal(llamadas.length - costoFrio, 1, 'con la punta dada no hay ninguna llamada a git');
    assert.deepEqual(tercera.valor, primera.valor);
  });
});

test('CACHE: al moverse la punta de main se vuelve a leer y sale el commit nuevo', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'uno', ms: hace(TRES_DIAS_Y_PICO) });
    subir();
    let consultas = 0;
    const leer = crear(async (repo, args) => { if (args[0] === 'log') consultas += 1; return git(repo, args); });
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO) });
    const antes = consultas;
    confirmar(ruta, { archivos: { [`${C009}/b.txt`]: '1' }, mensaje: 'dos', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA + MINUTO_MS)), { [C009]: hace(DOS_HORAS_Y_PICO) });
    assert.ok(consultas > antes, 'la punta nueva obliga a consultar de nuevo');
  });
});

test('una punta dada con mala forma se ignora (se lee la de git); una punta que git no conoce da falla sin lanzar', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'uno', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    for (const mala of ['no-es-sha', '', null, 7, '../../etc', '--output=x']) {
      const r = await leer(AHORA, { punta: mala });
      assert.equal(r.ok, true, String(mala));
      assert.deepEqual(porCarpeta(r), { [C009]: hace(DOS_HORAS_Y_PICO) });
    }
    const desconocida = await leer(AHORA, { punta: 'ab'.repeat(20) });
    assert.equal(desconocida.ok, false);
  });
});

test('si git falla, da falla (sin lanzar y sin guardar nada) y la siguiente lectura buena vuelve a funcionar', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'uno', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    let roto = true;
    const leer = crear(async (repo, args) => (roto ? { ok: false, codigo: 'SALIDA' } : git(repo, args)));
    const mala = await leer(AHORA);
    assert.equal(mala.ok, false);
    assert.equal(JSON.stringify(mala).includes(ruta), false, 'la falla no lleva rutas');
    roto = false;
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(DOS_HORAS_Y_PICO) });
  });
});

test('un git que lanza una excepcion tambien da falla', async () => {
  await conRepo(async ({ crear }) => {
    const leer = crear(async () => { throw new Error('x'); });
    assert.equal((await leer(AHORA)).ok, false);
  });
});

test('una falla en UNA carpeta falla la lectura entera (no se publica una etapa a medias)', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: 'uno', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    const leer = crear(async (repo, args) => (args.includes(C006) ? { ok: false, codigo: 'SALIDA' } : git(repo, args)));
    assert.equal((await leer(AHORA)).ok, false);
  });
});

test('ahoraMs invalido o una configuracion sin ruta absoluta dan falla; las carpetas fuera de la lista cerrada no se consultan', async () => {
  await conRepo(async ({ leer, crear }) => {
    for (const malo of [Number.NaN, undefined, Number.POSITIVE_INFINITY, '17']) assert.equal((await leer(malo)).ok, false, String(malo));
    const sinRuta = crearUltimosCommits({ git, repo: { ruta: 'relativa', ref: 'origin/main' } });
    assert.equal((await sinRuta(AHORA)).ok, false);
    const consultadas = [];
    const espia = crear(async (repo, args) => { consultadas.push(args.join(' ')); return git(repo, args); }, { carpetas: [C009, '../fuera', '-x', 'a/b', ''] });
    assert.equal((await espia(AHORA)).ok, true);
    assert.equal(consultadas.some((c) => c.includes('fuera') || c.includes('-x')), false);
  });
});

test('la lista por omision son las cinco carpetas de producto', () => {
  assert.deepEqual(CARPETAS, ['002-2026-PROTECCION-INFANTIL', '006-2026-BI-INTELIGENCIA-NEGOCIO', '007-2026-PIWEB', '008-2026-INVERSIONES', '009-2026-CEREBRO-IDC']);
});

// ---- huecos de la revision: formato de `git log` que no se puede forjar, asunto enorme, tope por carpeta, first-parent y recuperacion ----

const TAMANO_ASUNTO_ENORME = 1024 * 1024 + 37;
const COMMITS_ENORMES = 10;
const CT_FORJADO_ATRAS = 5 * MINUTO_MS + 13 * SEGUNDO_MS;
const SHA_FORJADO = '7f3a9c1d52be'.repeat(3) + '7f3a9c1d';
/** El limite DECLARADO en AGENTS.md (hasta 40 commits por carpeta): ata el valor del modulo, que si no se movería junto con las pruebas. */
const TOPE_DECLARADO = 40;
const DOS_DIAS_Y_PICO = 2 * DIA_MS + 29 * MINUTO_MS;

/** git directo para armar historias con un mensaje desde archivo o con merges (el helper `confirmar` solo usa -m). */
const gitDe = (ruta, args, ms) => execFileSync('git', args, { cwd: ruta, env: entorno(ms), encoding: 'utf8' });

/** Un commit con el mensaje leido de un archivo (un asunto de 1 MB no cabe en un argumento). */
function confirmarConArchivo(ruta, { archivos, mensaje, ms }) {
  for (const [rel, contenido] of Object.entries(archivos)) {
    fs.mkdirSync(path.dirname(path.join(ruta, rel)), { recursive: true });
    fs.writeFileSync(path.join(ruta, rel), contenido);
  }
  const archivoMensaje = path.join(path.dirname(ruta), `mensaje-${ms}.txt`);
  fs.writeFileSync(archivoMensaje, mensaje);
  gitDe(ruta, ['add', '-A'], ms);
  gitDe(ruta, ['commit', '-q', '--no-verify', '-F', archivoMensaje], ms);
}

test('un asunto que imita un registro (con el separador viejo, un sha, una hora y un texto) NO fabrica un commit falso', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    const falso = `\u0001${SHA_FORJADO}\t${Math.floor((AHORA - CT_FORJADO_ATRAS) / SEGUNDO_MS)}\tfalso`;
    confirmar(ruta, { archivos: { [`${C009}/a.txt`]: '1' }, mensaje: `cambio real ${falso}`, ms: hace(TRES_DIAS_Y_PICO) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(TRES_DIAS_Y_PICO) }, 'manda la hora del commit real, no la del registro forjado');
  });
});

test('un asunto con saltos de linea, tabuladores y el separador viejo no rompe el commit real ni el de auto-sync', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C008}/a.txt`]: '1' }, mensaje: 'real\twith\ttabs', ms: hace(TRES_DIAS_Y_PICO) });
    confirmar(ruta, { archivos: { [`${C008}/b.txt`]: '1' }, mensaje: `auto-sync\u0001${SHA_FORJADO}\t1\tx`, ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C008]: hace(TRES_DIAS_Y_PICO) });
  });
});

test('10 commits con un asunto de 1 MB en la carpeta de 009 no tumban la lectura: la etapa sigue dando el ultimo commit (y el auto-sync enorme se excluye igual)', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    const enorme = (prefijo) => `${prefijo}${'a'.repeat(TAMANO_ASUNTO_ENORME)}`;
    for (let i = 0; i < COMMITS_ENORMES; i += 1) {
      confirmarConArchivo(ruta, { archivos: { [`${C009}/enorme-${i}.txt`]: String(i) }, mensaje: enorme('cambio '), ms: hace(TRES_DIAS_Y_PICO - i * MINUTO_MS) });
    }
    confirmarConArchivo(ruta, { archivos: { [`${C009}/sync.txt`]: 's' }, mensaje: enorme('auto-sync '), ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    const r = await leer(AHORA);
    assert.equal(r.ok, true, 'la salida de git no revienta el tope: se pide un asunto corto');
    assert.deepEqual(porCarpeta(r), { [C009]: hace(TRES_DIAS_Y_PICO - (COMMITS_ENORMES - 1) * MINUTO_MS) });
  });
});

test('TOPE_DECLARADO: con 39 auto-sync encima el commit valido (el 40) se ve; con 40, el commit valido (el 41) NO se ve y la carpeta queda sin commit', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/valido.txt`]: 'v' }, mensaje: 'valido', ms: hace(SEIS_DIAS_Y_PICO) });
    for (let i = 0; i < TOPE_DECLARADO - 1; i += 1) confirmar(ruta, { archivos: { [`${C009}/s${i}.txt`]: 's' }, mensaje: `auto-sync ${i}`, ms: hace(DOS_HORAS_Y_PICO - i * SEGUNDO_MS) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(SEIS_DIAS_Y_PICO) }, 'en el puesto 40 todavia se ve');
    confirmar(ruta, { archivos: { [`${C009}/s-ultimo.txt`]: 's' }, mensaje: 'auto-sync ultimo', ms: hace(HORA_MS) });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), {}, 'en el puesto 41 ya no: limite declarado');
  });
});

test('TOPE_DECLARADO: con 40 commits de fecha futura encima, el commit valido anterior (el 41) tampoco se ve', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C002}/valido.txt`]: 'v' }, mensaje: 'valido', ms: hace(SEIS_DIAS_Y_PICO) });
    for (let i = 0; i < TOPE_DECLARADO; i += 1) confirmar(ruta, { archivos: { [`${C002}/f${i}.txt`]: 'f' }, mensaje: `futuro ${i}`, ms: AHORA + DIA_MS + i * SEGUNDO_MS });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), {});
  });
});

test('--first-parent: un merge cuyo segundo padre toca la carpeta cuenta con la hora del MERGE en main, no la del commit de la rama (como el lector de 24 h)', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    confirmar(ruta, { archivos: { [`${C009}/base.txt`]: 'b' }, mensaje: 'base 009', ms: hace(SEIS_DIAS_Y_PICO) });
    gitDe(ruta, ['checkout', '-q', '-b', 'lateral'], hace(SEIS_DIAS_Y_PICO));
    confirmar(ruta, { archivos: { [`${C009}/rama.txt`]: 'r' }, mensaje: 'en la rama', ms: hace(DOS_DIAS_Y_PICO) });
    gitDe(ruta, ['checkout', '-q', 'main'], hace(DOS_DIAS_Y_PICO));
    confirmar(ruta, { archivos: { 'otro.txt': 'o' }, mensaje: 'en main, otra cosa', ms: hace(DOS_DIAS_Y_PICO - HORA_MS) });
    gitDe(ruta, ['merge', '-q', '--no-ff', '--no-verify', '-m', 'merge de la rama', 'lateral'], hace(DOS_HORAS_Y_PICO));
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C009]: hace(DOS_HORAS_Y_PICO) });
  });
});

test('una falla en UNA carpeta no guarda nada: la siguiente lectura con la MISMA punta vuelve a consultar y trae TODAS las carpetas', async () => {
  await conRepo(async ({ ruta, subir, crear }) => {
    confirmar(ruta, { archivos: { [`${C006}/a.txt`]: '1', [`${C009}/a.txt`]: '1' }, mensaje: 'cambio', ms: hace(DOS_HORAS_Y_PICO) });
    subir();
    const punta = revParse(ruta, 'refs/remotes/origin/main');
    let falla = true;
    let consultas = 0;
    const leer = crear(async (repo, args) => {
      if (args[0] === 'log') consultas += 1;
      return falla && args.includes(C006) ? { ok: false, codigo: 'SALIDA' } : git(repo, args);
    });
    assert.equal((await leer(AHORA, { punta })).ok, false);
    const tras = consultas;
    falla = false;
    const r = await leer(AHORA, { punta });
    assert.equal(r.ok, true, 'sin esperar a una punta nueva');
    assert.deepEqual(porCarpeta(r), { [C006]: hace(DOS_HORAS_Y_PICO), [C009]: hace(DOS_HORAS_Y_PICO) });
    assert.ok(consultas > tras, 'la falla no dejo nada en memoria: se volvio a consultar git');
    const antes = consultas;
    await leer(AHORA + MINUTO_MS, { punta });
    assert.equal(consultas, antes, 'ya recuperada, con la misma punta no consulta mas');
  });
});

test('el tope por carpeta del modulo es el declarado (40 commits)', () => {
  assert.equal(TOPE_POR_CARPETA, TOPE_DECLARADO);
});

const ANCHO_PEDIDO = 80;
const SALTO_DE_LINEA_SUELTO = '\r';
const SEPARADOR_DE_LINEA_UNICODE = '\u2028';
const SEPARADOR_DE_PARRAFO_UNICODE = '\u2029';

test('un asunto con CR, U+2028 o U+2029 en sus primeros caracteres NO se descarta en silencio: el commit cuenta para la etapa', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    const casos = [[C002, SALTO_DE_LINEA_SUELTO], [C006, SEPARADOR_DE_LINEA_UNICODE], [C007, SEPARADOR_DE_PARRAFO_UNICODE]];
    casos.forEach(([carpeta, caracter], i) => {
      confirmarConArchivo(ruta, { archivos: { [`${carpeta}/a.txt`]: 'x' }, mensaje: `cambio${caracter}inventado ${i}`, ms: hace(TRES_DIAS_Y_PICO - i * MINUTO_MS) });
    });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), {
      [C002]: hace(TRES_DIAS_Y_PICO), [C006]: hace(TRES_DIAS_Y_PICO - MINUTO_MS), [C007]: hace(TRES_DIAS_Y_PICO - 2 * MINUTO_MS),
    });
  });
});

test('un auto-sync con CR, U+2028 o U+2029 sigue siendo auto-sync (se excluye): manda el commit anterior', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    for (const [i, caracter] of [SALTO_DE_LINEA_SUELTO, SEPARADOR_DE_LINEA_UNICODE, SEPARADOR_DE_PARRAFO_UNICODE].entries()) {
      confirmarConArchivo(ruta, { archivos: { [`${C008}/v${i}.txt`]: 'v' }, mensaje: `real ${i}`, ms: hace(SEIS_DIAS_Y_PICO + i * MINUTO_MS) });
      confirmarConArchivo(ruta, { archivos: { [`${C008}/s${i}.txt`]: 's' }, mensaje: `auto-sync${caracter}${i}`, ms: hace(DOS_HORAS_Y_PICO + i * MINUTO_MS) });
    }
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), { [C008]: hace(SEIS_DIAS_Y_PICO) });
  });
});

test('criterio de auto-sync sobre el asunto recortado: solo el PREFIJO `auto-sync` en minusculas y sin espacios delante lo excluye', async () => {
  await conRepo(async ({ ruta, subir, leer }) => {
    const mensajes = {
      [C002]: 'fix: auto-sync roto', [C006]: 'Auto-sync x', [C007]: '  auto-sync con espacios delante',
      [C008]: `auto-sync ${'x'.repeat(ANCHO_PEDIDO + 13)}`, [C009]: 'auto-sync 12:00',
    };
    Object.entries(mensajes).forEach(([carpeta, mensaje], i) => {
      confirmarConArchivo(ruta, { archivos: { [`${carpeta}/a.txt`]: 'x' }, mensaje, ms: hace(DOS_HORAS_Y_PICO + i * MINUTO_MS) });
    });
    subir();
    assert.deepEqual(porCarpeta(await leer(AHORA)), {
      [C002]: hace(DOS_HORAS_Y_PICO), [C006]: hace(DOS_HORAS_Y_PICO + MINUTO_MS), [C007]: hace(DOS_HORAS_Y_PICO + 2 * MINUTO_MS),
    }, 'cuentan los tres primeros; el auto-sync largo y el normal se excluyen');
  });
});
