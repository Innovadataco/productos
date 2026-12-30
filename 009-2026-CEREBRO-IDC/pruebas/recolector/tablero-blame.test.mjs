// `fecha` de cada fila del TABLERO por `git blame` de la rama main del repo de ODIN (`recolector/fecha-tablero.mjs`), con repos git temporales INVENTADOS.
// Reglas: una sola llamada por punta de main (cache de una entrada); la linea del disco se empareja con la de main por CONTENIDO EXACTO; una linea que main no tiene
// (editada y sin commit) usa la fecha de modificacion del archivo; si blame falla queda la fecha de la celda y NUNCA se lanza; solo sale AAAA-MM-DD (dia de Bogota),
// jamas autor, sha, resumen ni texto de la linea; una fecha futura o invalida se descarta; las filas INV no se tocan. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crearGit } from '../../recolector/git.mjs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import {
  crearFechadorTablero, AVISO_FECHA_BLAME, ARCHIVO_TABLERO_ODIN, TOPE_ARCHIVO_BLAME_BYTES, REINTENTO_BLAME_MS,
} from '../../recolector/fecha-tablero.mjs';
import { MINUTO_MS, HORA_MS, DIA_MS, SEGUNDO_MS, TOPE_BANDEJA_BYTES } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno, revParse } from './apoyo/repo-git.mjs';

const AHORA = Date.parse('2027-03-20T17:00:00Z');
const D1 = Date.parse('2027-02-03T15:30:00Z');
const D2 = Date.parse('2027-02-17T12:10:00Z');
const D3 = Date.parse('2027-03-05T05:00:00Z'); // 00:00 en Bogota
const D3_ANTES = Date.parse('2027-03-05T04:59:00Z'); // 23:59 del dia anterior en Bogota
const D4 = Date.parse('2027-03-12T21:45:00Z');
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const L002 = '| IDC | [002] Protección Infantil | En pausa · 12-02 09:00 | — | — | — | x |';
const L006 = '| IDC | [006] BI | En pausa | — | — | — | x |';
const L009 = '| IDC | [009] Cerebro inventado | Fase A · 28-02 10:00 | PR 1 | — | — | x |';
const LCGR = '| CGR | Tema inventado | En curso | — | — | — | x |';
const LINV = '| INV | Ahorro inventado | En curso | — | — | — | x |';
const tabla = (...lineas) => `# TABLERO inventado\n\n${CABECERA}${lineas.join('\n')}\n`;
const SIN_REGISTRO = () => {};

const fechaDe = (ms) => new Date(ms - 5 * HORA_MS).toISOString().slice(0, 10);
const filasDe = (texto) => parsearTablero(texto, { ahoraMs: AHORA, conLinea: true });
const porCodigo = (filas, codigo, area = 'IDC') => filas.find((f) => f.codigo === codigo && f.area === area);

/** git de verdad, con un espia: cuenta las llamadas por subcomando y guarda los argumentos. */
function espiar(opciones = {}) {
  const real = crearGit({ entorno: entorno(AHORA), ...opciones });
  const llamadas = [];
  const git = async (repo, args) => { llamadas.push(args); return real(repo, args); };
  return { git, llamadas, cuantas: (sub) => llamadas.filter((a) => a[0] === sub).length };
}

/** ODIN inventado: TABLERO.md con cuatro commits en fechas distintas y un commit de BANDEJA posterior que no toca el TABLERO. */
function montarOdin(d) {
  const odin = crearRepo(path.join(d, 'odin'));
  confirmar(odin, { archivos: { 'TABLERO.md': tabla(L002, L006, L009, LCGR, LINV) }, mensaje: 'tablero inicial inventado', ms: D1 });
  confirmar(odin, { archivos: { 'TABLERO.md': tabla(L002, L006, '| IDC | [009] Cerebro inventado | Fase A · 28-02 10:00 | PR 2 | — | — | x |', LCGR, LINV) }, mensaje: 'cambia 009', ms: D2 });
  confirmar(odin, { archivos: { 'TABLERO.md': tabla('| IDC | [002] Protección Infantil | En pausa · 12-02 09:01 | — | — | — | x |', L006, '| IDC | [009] Cerebro inventado | Fase A · 28-02 10:00 | PR 2 | — | — | x |', LCGR, LINV) }, mensaje: 'cambia 002', ms: D3 });
  confirmar(odin, { archivos: { 'BANDEJA.md': '# BANDEJA inventada\n' }, mensaje: 'auto-sync inventado', ms: D4 });
  return odin;
}
const TABLERO_ACTUAL = tabla('| IDC | [002] Protección Infantil | En pausa · 12-02 09:01 | — | — | — | x |', L006, '| IDC | [009] Cerebro inventado | Fase A · 28-02 10:00 | PR 2 | — | — | x |', LCGR, LINV);

const crear = (git, odin, extra = {}) => crearFechadorTablero({ git, repo: { ruta: odin, ref: 'main' }, registrar: extra.registrar ?? SIN_REGISTRO });

test('las constantes: el archivo es TABLERO.md, el aviso es una linea fija sin datos y los topes tienen nombre', () => {
  assert.equal(ARCHIVO_TABLERO_ODIN, 'TABLERO.md');
  assert.match(AVISO_FECHA_BLAME, /^aviso: [a-z0-9 ñ·.-]+$/i);
  assert.ok(TOPE_ARCHIVO_BLAME_BYTES >= TOPE_BANDEJA_BYTES, 'cabe todo TABLERO que el recolector puede leer');
  assert.ok(REINTENTO_BLAME_MS >= MINUTO_MS);
});

test('cada fila toma la fecha de su ultimo cambio REAL en main (dia de Bogota), no la de su celda; el commit que no toca el TABLERO no mueve nada', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const { git } = espiar();
    const filas = await crear(git, odin).fechar(filasDe(TABLERO_ACTUAL), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(porCodigo(filas, '[002]').fecha, fechaDe(D3), '002: el commit de las 00:00 de Bogota');
    assert.equal(porCodigo(filas, '[002]').fecha, '2027-03-05');
    assert.equal(porCodigo(filas, '[006]').fecha, '2027-02-03', '006: nunca cambio, es del primer commit; su celda no tiene fecha');
    assert.equal(porCodigo(filas, '[009]').fecha, '2027-02-17', '009: el commit que cambio su linea, no la fecha «28-02» de su celda');
    assert.equal(porCodigo(filas, '[002]', 'IDC').hito, null, 'el hito no cambia');
    assert.equal(filas.find((f) => f.area === 'CGR').fecha, '2027-02-03');
  });
});

test('el limite del dia es el de Bogota (UTC-5): las 04:59 UTC son del dia anterior y las 05:00 UTC, del siguiente', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006) }, mensaje: 'a', ms: D3_ANTES });
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006, L009) }, mensaje: 'b', ms: D3 });
    const filas = await crear(espiar().git, odin).fechar(filasDe(tabla(L006, L009)), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(porCodigo(filas, '[006]').fecha, '2027-03-04');
    assert.equal(porCodigo(filas, '[009]').fecha, '2027-03-05');
  });
});

test('las filas salen sin el campo interno `linea` y con la misma forma de siempre; las INV no se tocan (siguen con su fecha, que monitor.mjs no publica)', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const entrada = filasDe(TABLERO_ACTUAL);
    assert.ok(entrada.every((f) => typeof f.linea === 'string'), 'con conLinea el parser deja la linea cruda');
    const salida = await crear(espiar().git, odin).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(salida.length, entrada.length);
    assert.equal(salida.some((f) => Object.hasOwn(f, 'linea')), false);
    const inv = salida.find((f) => f.area === 'INV');
    assert.equal(inv.fecha, entrada.find((f) => f.area === 'INV').fecha);
    assert.equal(parsearTablero(TABLERO_ACTUAL, { ahoraMs: AHORA }).some((f) => Object.hasOwn(f, 'linea')), false, 'sin conLinea el parser no cambia');
  });
});

// ---- cache por punta y costo ----
test('UN solo blame por punta de main: varias lecturas con la misma punta (y con otras filas) no vuelven a llamar; una punta nueva si, y reemplaza a la anterior', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const { git, cuantas } = espiar();
    const fechador = crear(git, odin);
    for (let i = 0; i < 4; i += 1) await fechador.fechar(filasDe(TABLERO_ACTUAL), { ahoraMs: AHORA + i * MINUTO_MS, mtimeMs: AHORA });
    await fechador.fechar(filasDe(tabla(L006)), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(cuantas('blame'), 1, 'cuatro lecturas y otra con otras filas: un blame');
    confirmar(odin, { archivos: { 'TABLERO.md': TABLERO_ACTUAL.replace('PR 2', 'PR 3') }, mensaje: 'cambia 009 otra vez', ms: D4 });
    const filas = await fechador.fechar(filasDe(TABLERO_ACTUAL.replace('PR 2', 'PR 3')), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(cuantas('blame'), 2, 'punta nueva: un blame mas');
    assert.equal(porCodigo(filas, '[009]').fecha, fechaDe(D4));
    await fechador.fechar(filasDe(TABLERO_ACTUAL.replace('PR 2', 'PR 3')), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(cuantas('blame'), 2);
  });
});

test('el blame es de UN archivo por punta (nunca uno por fila), solo lectura y con los argumentos fijos; con la punta conocida ni se lee la punta', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const { git, llamadas, cuantas } = espiar();
    const punta = revParse(odin, 'main');
    await crear(git, odin).fechar(filasDe(TABLERO_ACTUAL), { ahoraMs: AHORA, mtimeMs: AHORA, punta });
    assert.equal(cuantas('rev-parse'), 0, 'con la punta dada no se lee la punta');
    const blames = llamadas.filter((a) => a[0] === 'blame');
    assert.equal(blames.length, 1);
    assert.deepEqual(blames[0], ['blame', '--porcelain', '--no-textconv', punta, '--', 'TABLERO.md']);
    const sub = new Set(llamadas.map((a) => a[0]));
    for (const permitido of sub) assert.ok(['blame', 'ls-tree', 'rev-parse'].includes(permitido), permitido);
    const sinPunta = espiar();
    await crear(sinPunta.git, odin).fechar(filasDe(TABLERO_ACTUAL), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(sinPunta.cuantas('rev-parse'), 1, 'sin punta se lee una vez');
    const mala = espiar();
    await crear(mala.git, odin).fechar(filasDe(TABLERO_ACTUAL), { ahoraMs: AHORA, mtimeMs: AHORA, punta: 'no-es-un-sha' });
    assert.equal(mala.cuantas('rev-parse'), 1, 'una punta con otra forma se ignora y se lee la de git');
  });
});

test('sin filas que fechar (vacio o solo INV) no se llama a git', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const { git, llamadas } = espiar();
    const fechador = crear(git, odin);
    assert.deepEqual(await fechador.fechar([], { ahoraMs: AHORA, mtimeMs: AHORA }), []);
    const soloInv = await fechador.fechar(filasDe(tabla(LINV)), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(soloInv.length, 1);
    assert.equal(llamadas.length, 0);
  });
});

// ---- lineas que main no tiene ----
test('una linea editada y aun sin commit usa la fecha de modificacion del archivo en disco; las demas siguen con la de main', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const editado = TABLERO_ACTUAL.replace('| PR 2 |', '| PR 9 |');
    const mtime = Date.parse('2027-03-19T14:20:00Z');
    const filas = await crear(espiar().git, odin).fechar(filasDe(editado), { ahoraMs: AHORA, mtimeMs: mtime });
    assert.equal(porCodigo(filas, '[009]').fecha, '2027-03-19', 'la linea nueva: mtime del archivo');
    assert.equal(porCodigo(filas, '[006]').fecha, '2027-02-03', 'la intacta: main');
    assert.equal(porCodigo(filas, '[002]').fecha, '2027-03-05');
  });
});

test('el emparejamiento es por contenido EXACTO de la linea: un espacio de mas ya es otra linea (mtime); y un TABLERO con CRLF empareja igual', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const mtime = Date.parse('2027-03-18T10:00:00Z');
    const conEspacio = TABLERO_ACTUAL.replace('[006] BI |', '[006] BI  |');
    const filas = await crear(espiar().git, odin).fechar(filasDe(conEspacio), { ahoraMs: AHORA, mtimeMs: mtime });
    assert.equal(porCodigo(filas, '[006]').fecha, '2027-03-18');
    const crlf = TABLERO_ACTUAL.replaceAll('\n', '\r\n');
    const odinCrlf = crearRepo(path.join(d, 'odin-crlf'));
    confirmar(odinCrlf, { archivos: { 'TABLERO.md': crlf }, mensaje: 'tablero con CRLF', ms: D2 });
    const otras = await crear(espiar().git, odinCrlf).fechar(filasDe(crlf), { ahoraMs: AHORA, mtimeMs: mtime });
    assert.equal(porCodigo(otras, '[006]').fecha, fechaDe(D2));
  });
});

test('una linea que se repite en main toma la fecha mas reciente de las que la tuvieron', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006) }, mensaje: 'a', ms: D1 });
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006, L009, L006) }, mensaje: 'b', ms: D2 });
    const filas = await crear(espiar().git, odin).fechar(filasDe(tabla(L006, L009, L006)), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(filas.filter((f) => f.codigo === '[006]').map((f) => f.fecha), [fechaDe(D2), fechaDe(D2)]);
  });
});

// ---- fallas: nunca tumban la corrida ----
const FALLAS = [
  ['una ruta que no es un repo', (d) => path.join(d, 'no-es-repo')],
  ['una carpeta que existe pero no es un repo', (d) => { fs.mkdirSync(path.join(d, 'vacia')); return path.join(d, 'vacia'); }],
  ['un repo sin commits (sin main)', (d) => crearRepo(path.join(d, 'sin-main'))],
  ['un repo con commits pero sin la rama main', (d) => {
    const r = crearRepo(path.join(d, 'otra-rama'));
    confirmar(r, { archivos: { 'TABLERO.md': tabla(L006) }, mensaje: 'x', ms: D1 });
    execFileSync('git', ['branch', '-m', 'main', 'otra'], { cwd: r, env: entorno(D1) });
    return r;
  }],
  ['un main sin TABLERO.md', (d) => {
    const r = crearRepo(path.join(d, 'sin-tablero'));
    confirmar(r, { archivos: { 'BANDEJA.md': 'x\n' }, mensaje: 'x', ms: D1 });
    return r;
  }],
  ['una ruta relativa', () => 'odin/relativa'],
];
for (const [nombre, preparar] of FALLAS) {
  test(`si blame falla (${nombre}) queda la fecha de la celda, el aviso es la linea fija y no se lanza`, async () => {
    await conTemporal(async (d) => {
      const avisos = [];
      const ruta = preparar(d);
      const entrada = filasDe(TABLERO_ACTUAL);
      const salida = await crear(espiar().git, ruta, { registrar: (l) => avisos.push(l) }).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
      assert.deepEqual(salida.map((f) => f.fecha), entrada.map((f) => f.fecha), 'la fecha de la celda, como hoy');
      assert.deepEqual(salida.map((f) => f.codigo), entrada.map((f) => f.codigo));
      assert.deepEqual(avisos, [AVISO_FECHA_BLAME]);
      assert.equal(avisos.join('').includes(d), false, 'el aviso no lleva rutas');
    });
  });
}

test('una salida rara de git (basura, vacia, sin la hora, con la hora repetida o torcida, sin contenido) no lanza y deja la fecha de la celda', async () => {
  const sha = 'a'.repeat(40);
  const salidas = [
    '', 'basura', '\x00\x00', `${sha} 1 1 1\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time abc\n\t${L006}\n`,
    `${sha} 1 1 1\nauthor-time -5\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time 1e9\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time 99999999999999999999\n\t${L006}\n`,
    `${sha} 1 1 1\nauthor-time 0\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time 1\n\t${L006}\n`, `${sha} 1 1 1\nauthor-time ${Math.floor(AHORA / SEGUNDO_MS) + 3 * DIA_MS / SEGUNDO_MS}\n\t${L006}\n`,
    `${sha} 1 1 1\nauthor-time  1800000000\n\t${L006}\n`, `${sha} 1 1 1\nxauthor-time 1800000000\n\t${L006}\n`, `${sha} 1 1\n${'\t'.repeat(3)}\n`,
  ];
  const entrada = filasDe(tabla(L006));
  for (const salida of salidas) {
    const git = async (_repo, args) => (args[0] === 'blame' ? { ok: true, valor: salida } : (args[0] === 'ls-tree' ? { ok: true, valor: '100644 blob ' + sha + '     90\tTABLERO.md\n' } : { ok: true, valor: `${sha}\n` }));
    const avisos = [];
    const filas = await crearFechadorTablero({ git, repo: { ruta: '/x/odin', ref: 'main' }, registrar: (l) => avisos.push(l) }).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(filas[0].fecha, entrada[0].fecha, JSON.stringify(salida.slice(0, 50)));
  }
});

test('git que lanza, que devuelve ok:false o una forma que no es resultado: sin excepcion y con la fecha de la celda', async () => {
  const entrada = filasDe(tabla(L006, L009));
  for (const git of [async () => { throw new Error('x'); }, async () => ({ ok: false, codigo: 'EJECUCION' }), async () => null, async () => 7, () => { throw new Error('sincrono'); }, undefined]) {
    const filas = await crearFechadorTablero({ git, repo: { ruta: '/x/odin', ref: 'main' }, registrar: SIN_REGISTRO }).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(filas.map((f) => f.fecha), entrada.map((f) => f.fecha));
  }
});

test('una falla se recuerda por punta durante REINTENTO_BLAME_MS (sin llamadas ni avisos de mas) y despues se reintenta', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const real = crearGit({ entorno: entorno(AHORA) });
    let romper = true;
    const llamadas = [];
    const git = async (repo, args) => { llamadas.push(args[0]); return args[0] === 'blame' && romper ? { ok: false, codigo: 'EJECUCION' } : real(repo, args); };
    const avisos = [];
    const fechador = crear(git, odin, { registrar: (l) => avisos.push(l) });
    const entrada = filasDe(TABLERO_ACTUAL);
    const a = await fechador.fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(a.map((f) => f.fecha), entrada.map((f) => f.fecha));
    romper = false;
    const b = await fechador.fechar(entrada, { ahoraMs: AHORA + MINUTO_MS, mtimeMs: AHORA });
    assert.deepEqual(b.map((f) => f.fecha), entrada.map((f) => f.fecha), 'dentro de la espera: sigue con la celda');
    assert.equal(llamadas.filter((x) => x === 'blame').length, 1, 'no se vuelve a llamar dentro de la espera');
    assert.deepEqual(avisos, [AVISO_FECHA_BLAME], 'un solo aviso');
    const c = await fechador.fechar(entrada, { ahoraMs: AHORA + REINTENTO_BLAME_MS, mtimeMs: AHORA });
    assert.equal(porCodigo(c, '[009]').fecha, '2027-02-17', 'pasada la espera se reintenta y funciona');
    assert.equal(llamadas.filter((x) => x === 'blame').length, 2);
    const e = await fechador.fechar(entrada, { ahoraMs: AHORA + REINTENTO_BLAME_MS + MINUTO_MS, mtimeMs: AHORA });
    assert.equal(porCodigo(e, '[009]').fecha, '2027-02-17');
    assert.equal(llamadas.filter((x) => x === 'blame').length, 2, 'ya con cache: no se llama');
  });
});

// ---- fechas futuras o invalidas ----
test('una fecha de main en el futuro (o del siglo pasado) se descarta: queda la fecha de la celda; la mtime en el futuro tambien', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006) }, mensaje: 'futuro', ms: AHORA + 3 * DIA_MS });
    confirmar(odin, { archivos: { 'TABLERO.md': tabla(L006, L009) }, mensaje: 'viejo', ms: Date.parse('1990-01-01T00:00:00Z') });
    const entrada = filasDe(tabla(L006, L009));
    const filas = await crear(espiar().git, odin).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(filas.map((f) => f.fecha), entrada.map((f) => f.fecha));
    const editada = filasDe(tabla(L006, L009, LCGR));
    const conMtimeFuturo = await crear(espiar().git, odin).fechar(editada, { ahoraMs: AHORA, mtimeMs: AHORA + 3 * DIA_MS });
    assert.equal(conMtimeFuturo.find((f) => f.area === 'CGR').fecha, editada.find((f) => f.area === 'CGR').fecha);
    for (const invalido of [Number.NaN, Infinity, -1, 0, '2027-03-19', null, undefined]) {
      const r = await crear(espiar().git, odin).fechar(filasDe(tabla(LCGR)), { ahoraMs: AHORA, mtimeMs: invalido });
      assert.equal(r[0].fecha, filasDe(tabla(LCGR))[0].fecha, String(invalido));
    }
  });
});

// ---- hostil ----
test('autor, resumen y linea HOSTILES no llegan a ninguna salida: solo sale AAAA-MM-DD, y nada de lo demas se lee', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    const hostil = 'Fulano Mengano <script>alert(1)</script> author-time 1 summary $9.876.543 /Users/fulano/privado';
    const env = { ...entorno(D2), GIT_AUTHOR_NAME: hostil, GIT_AUTHOR_EMAIL: 'fulano@malo.example', GIT_COMMITTER_NAME: hostil };
    const lineaHostil = '| IDC | [009] Cerebro inventado | Fase A · author-time 42 · \tauthor Fulano Mengano · summary pagos | PR 1 | — | — | x |';
    fs.writeFileSync(path.join(odin, 'TABLERO.md'), tabla(lineaHostil, L006));
    execFileSync('git', ['add', '-A'], { cwd: odin, env });
    execFileSync('git', ['commit', '-q', '--no-verify', '-m', 'resumen con $9.876.543 y Fulano\n\nauthor-time 7\n\t| IDC | [006] falso | x |'], { cwd: odin, env });
    const avisos = [];
    const filas = await crear(espiar().git, odin, { registrar: (l) => avisos.push(l) }).fechar(filasDe(tabla(lineaHostil, L006)), { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(filas.map((f) => f.fecha), [fechaDe(D2), fechaDe(D2)]);
    const bytes = JSON.stringify(filas) + avisos.join('\n');
    for (const prohibido of ['Fulano', 'Mengano', 'malo.example', '9.876.543', '/Users', 'script', 'summary', 'author', revParse(odin, 'HEAD')]) {
      assert.equal(bytes.includes(prohibido), false, `${prohibido} no sale`);
    }
    for (const f of filas) assert.match(f.fecha, /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
  });
});

test('la salida cruda de git se lee con lista blanca: solo la hora numerica del autor, la primera vez por commit; el resto (aunque imite una linea de hora) se descarta', async () => {
  const shaA = 'b'.repeat(40);
  const shaB = 'c'.repeat(40);
  const t1 = Math.floor(D1 / SEGUNDO_MS);
  const t2 = Math.floor(D2 / SEGUNDO_MS);
  const salida = [
    `${shaA} 1 1 1`, 'author Fulano', 'author-mail <x@malo.example>', `author-time ${t1}`, 'author-tz -' + '05' + '00', 'committer Fulano', 'committer-time 5', 'summary author-time 7', 'filename TABLERO.md', `\t${L006}`,
    `${shaB} 2 2 1`, `author-time ${t2}`, 'author-time 8', 'summary x', 'filename TABLERO.md', `\t${L009}`,
    `${shaA} 3 3`, `\t${LCGR}`,
  ].join('\n');
  const git = async (_r, args) => (args[0] === 'blame' ? { ok: true, valor: salida } : (args[0] === 'ls-tree' ? { ok: true, valor: `100644 blob ${shaA}     90\tTABLERO.md\n` } : { ok: true, valor: `${shaA}\n` }));
  const filas = await crearFechadorTablero({ git, repo: { ruta: '/x/odin', ref: 'main' }, registrar: SIN_REGISTRO }).fechar(filasDe(tabla(L006, L009, LCGR)), { ahoraMs: AHORA, mtimeMs: AHORA });
  assert.equal(porCodigo(filas, '[006]').fecha, fechaDe(D1), 'la hora del autor, no la del committer ni la de un resumen');
  assert.equal(porCodigo(filas, '[009]').fecha, fechaDe(D2), 'la PRIMERA hora de ese commit manda: la segunda se descarta');
  assert.equal(filas.find((f) => f.area === 'CGR').fecha, fechaDe(D1), 'un commit ya visto no repite su metadato: sigue con su hora');
});

// ---- tableros grandes ----
function tableroGrande(n) {
  const lineas = [];
  for (let i = 0; i < n; i += 1) lineas.push(`| CGR | Tema inventado numero ${i} | En curso · detalle inventado ${i} | PR ${i % 9 + 1} | — | — | x |`);
  return `${CABECERA}${lineas.join('\n')}\n`;
}

test('un TABLERO grande dentro del tope: un solo blame, fechas correctas y en un tiempo acotado', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    const filas = 2 ** 13 + 811;
    const texto = tableroGrande(filas);
    assert.ok(Buffer.byteLength(texto) < TOPE_ARCHIVO_BLAME_BYTES);
    confirmar(odin, { archivos: { 'TABLERO.md': texto }, mensaje: 'grande', ms: D1 });
    const { git, cuantas } = espiar();
    const t0 = Date.now();
    const salida = await crear(git, odin).fechar(parsearTablero(texto, { ahoraMs: AHORA, conLinea: true }), { ahoraMs: AHORA, mtimeMs: AHORA });
    const ms = Date.now() - t0;
    assert.equal(cuantas('blame'), 1);
    assert.ok(salida.length > 0 && salida.every((f) => f.fecha === fechaDe(D1)));
    assert.ok(ms < 20 * SEGUNDO_MS, `tardo ${ms} ms`);
  });
});

test('un TABLERO de main por encima del tope NO se blamea (se mide con ls-tree antes): fecha de la celda y el aviso fijo', async () => {
  await conTemporal(async (d) => {
    const odin = crearRepo(path.join(d, 'odin'));
    let texto = tableroGrande(100);
    const relleno = '| CGR | relleno inventado | En curso | — | — | — | x |\n';
    texto += relleno.repeat(Math.ceil(TOPE_ARCHIVO_BLAME_BYTES / relleno.length) + 1);
    assert.ok(Buffer.byteLength(texto) > TOPE_ARCHIVO_BLAME_BYTES);
    confirmar(odin, { archivos: { 'TABLERO.md': texto }, mensaje: 'enorme', ms: D1 });
    const { git, cuantas } = espiar();
    const avisos = [];
    const entrada = filasDe(tableroGrande(3));
    const salida = await crear(git, odin, { registrar: (l) => avisos.push(l) }).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(cuantas('blame'), 0, 'no se llamo a blame');
    assert.deepEqual(salida.map((f) => f.fecha), entrada.map((f) => f.fecha));
    assert.deepEqual(avisos, [AVISO_FECHA_BLAME]);
  });
});

test('si la salida de blame pasa el tope de salida de la puerta de git, es una falla acotada (no se lanza ni se guarda nada a medias)', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const avisos = [];
    const entrada = filasDe(TABLERO_ACTUAL);
    const { git, cuantas } = espiar({ maxBuffer: 512 });
    const salida = await crear(git, odin, { registrar: (l) => avisos.push(l) }).fechar(entrada, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(cuantas('blame'), 1);
    assert.deepEqual(salida.map((f) => f.fecha), entrada.map((f) => f.fecha));
    assert.deepEqual(avisos, [AVISO_FECHA_BLAME]);
  });
});

test('entradas torcidas (filas que no son una lista, sin `linea`, con otra forma) no lanzan: se devuelven tal cual sin la linea', async () => {
  await conTemporal(async (d) => {
    const odin = montarOdin(d);
    const fechador = crear(espiar().git, odin);
    assert.deepEqual(await fechador.fechar(null, { ahoraMs: AHORA, mtimeMs: AHORA }), []);
    assert.deepEqual(await fechador.fechar('x', { ahoraMs: AHORA, mtimeMs: AHORA }), []);
    const sinLinea = parsearTablero(TABLERO_ACTUAL, { ahoraMs: AHORA });
    const r = await fechador.fechar(sinLinea, { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.deepEqual(r.map((f) => f.fecha), sinLinea.map((f) => f.fecha), 'sin linea no hay con que emparejar: la fecha de la celda');
    const raras = await fechador.fechar([null, 7, { area: 'IDC', codigo: '[009]', linea: 5, fecha: '2027-01-02' }], { ahoraMs: AHORA, mtimeMs: AHORA });
    assert.equal(raras.length, 1, 'lo que no es una fila se descarta');
    assert.equal(raras[0].fecha, '2027-01-02');
    assert.equal(await crear(espiar().git, odin).fechar(filasDe(TABLERO_ACTUAL), undefined).then((x) => x.length), 5, 'sin opciones: no lanza');
  });
});
