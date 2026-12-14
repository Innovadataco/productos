// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { ADELANTO_MAXIMO_MS, MS_MINUTO } from '../../sitio/app/hora.mjs';

const RUTA_FOTO = new URL('./foto-pagina.ficticio.json', import.meta.url);
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);
/** Valor que jamás debe aparecer en un resultado de rechazo. */
const MARCA = 'MARCA-ZZ9-NO-DEBE-SALIR';

/** @returns {any} */
const foto = () => JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));

/**
 * Aplica la mutación a una foto nueva y exige el rechazo, sin el valor y sin lanzar.
 * @param {string} nombre
 * @param {(f: any) => void} mutar
 */
function debeRechazar(nombre, mutar) {
  const f = foto();
  mutar(f);
  /** @type {any} */
  let r;
  assert.doesNotThrow(() => { r = armarVista(f, AHORA); }, nombre);
  assert.deepEqual(r, { ok: false }, nombre);
  assert.equal(JSON.stringify(r).includes(MARCA), false, nombre);
  assert.equal(Object.keys(r).length, 1, nombre);
}

/** @param {[string, (f: any) => void][]} casos */
const rechazarTodos = (casos) => { for (const [nombre, mutar] of casos) debeRechazar(nombre, mutar); };

test('la foto sin mutar sí pasa (control de las mutaciones)', () => {
  assert.equal(armarVista(foto(), AHORA).ok, true);
});

test('rechaza un esquema distinto de cerebro-1 y estructura de primer nivel rota', () => {
  rechazarTodos([
    ['esquema cerebro-2', (f) => { f.esquema = 'cerebro-2'; }],
    ['esquema con marca', (f) => { f.esquema = MARCA; }],
    ['esquema ausente', (f) => { delete f.esquema; }],
    ['campo de más', (f) => { f.extra = MARCA; }],
    ['sin eventos (clave)', (f) => { delete f.eventos; }],
    ['sin nodos', (f) => { delete f.nodos; }],
    ['cabecera es lista', (f) => { f.cabecera = []; }],
    ['nodos es texto', (f) => { f.nodos = MARCA; }],
  ]);
});

test('rechaza una foto que no es un objeto', () => {
  for (const malo of [null, undefined, 0, '', MARCA, [], [foto()], true, () => 1]) {
    assert.deepEqual(armarVista(malo, AHORA), { ok: false });
  }
});

test('rechaza un ahora que no es un instante', () => {
  for (const malo of [NaN, Infinity, '1', null, undefined]) {
    assert.deepEqual(armarVista(foto(), /** @type {any} */ (malo)), { ok: false });
  }
});

test('rechaza una clave __proto__ propia (JSON.parse la crea como propia)', () => {
  const texto = readFileSync(RUTA_FOTO, 'utf8').replace('"esquema"', '"__proto__": {"x": 1}, "esquema"');
  assert.deepEqual(armarVista(JSON.parse(texto), AHORA), { ok: false });
});

test('rechaza generada mal escrita', () => {
  rechazarTodos([
    ['mes 13', (f) => { f.generada = '2026-13-17T10:20-05:00'; }],
    ['sin zona', (f) => { f.generada = '2026-12-17T10:20'; }],
    ['con marca', (f) => { f.generada = MARCA; }],
    ['número', (f) => { f.generada = 20261217; }],
  ]);
});

test('rechaza valores de cabecera fuera de tabla, también los del prototipo', () => {
  const malos = ['DORMIDO', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'nominal', MARCA, 7, null, {}, []];
  for (const malo of malos) debeRechazar(`estado_general ${String(malo)}`, (f) => { f.cabecera.estado_general = malo; });
  for (const malo of ['constructor', '__proto__', 'toString', '5', 0, null, MARCA]) {
    debeRechazar(`odin_pendientes ${String(malo)}`, (f) => { f.cabecera.odin_pendientes = malo; });
  }
});

test('rechaza números de cabecera y de nodos fuera de rango o de tipo', () => {
  rechazarTodos([
    ['bandeja -1', (f) => { f.cabecera.bandeja_abiertos = -1; }],
    ['bandeja 100', (f) => { f.cabecera.bandeja_abiertos = 100; }],
    ['bandeja 1.5', (f) => { f.cabecera.bandeja_abiertos = 1.5; }],
    ['bandeja texto', (f) => { f.cabecera.bandeja_abiertos = '3'; }],
    ['bandeja NaN', (f) => { f.cabecera.bandeja_abiertos = NaN; }],
    ['commits 1000', (f) => { f.nodos.github.commits_hoy = 1000; }],
    ['commits -1', (f) => { f.nodos.github.commits_hoy = -1; }],
    ['commits texto', (f) => { f.nodos.github.commits_hoy = MARCA; }],
    ['arriba 10', (f) => { f.nodos.produccion.arriba = 10; }],
    ['arriba -1', (f) => { f.nodos.produccion.arriba = -1; }],
    ['total 0', (f) => { f.nodos.produccion.total = 0; }],
    ['total 10', (f) => { f.nodos.produccion.total = 10; }],
  ]);
});

test('rechaza booleano y horas de ODIN mal escritos', () => {
  rechazarTodos([
    ['sincronizado texto', (f) => { f.cabecera.odin_sincronizado = 'true'; }],
    ['sincronizado 1', (f) => { f.cabecera.odin_sincronizado = 1; }],
    ['hora 24:00', (f) => { f.cabecera.odin_ultima_sync = '24:00'; }],
    ['hora 10:7', (f) => { f.cabecera.odin_ultima_sync = '10:7'; }],
    ['hora 10:60', (f) => { f.cabecera.odin_ultima_sync = '10:60'; }],
    ['hora con marca', (f) => { f.cabecera.odin_ultima_sync = MARCA; }],
    ['hora número', (f) => { f.cabecera.odin_ultima_sync = 1007; }],
    ['hora de ancho completo', (f) => { f.cabecera.odin_ultima_sync = '１０:０７'; }],
  ]);
});

test('rechaza estados de nodo fuera de tabla y estructura de nodos rota', () => {
  rechazarTodos([
    ['rol DORMIDO', (f) => { f.nodos.lider.estado = 'DORMIDO'; }],
    ['rol constructor', (f) => { f.nodos.fabrica_pi.estado = 'constructor'; }],
    ['rol __proto__', (f) => { f.nodos.ceo_idc.estado = '__proto__'; }],
    ['rol toString', (f) => { f.nodos.desarrollo_inv.estado = 'toString'; }],
    ['rol con marca', (f) => { f.nodos.desarrollo_cerebro.estado = MARCA; }],
    ['rol tipo cruzado: número', (f) => { f.nodos.lider.estado = 3; }],
    ['produccion estado toString', (f) => { f.nodos.produccion.estado = 'toString'; }],
    ['produccion estado de rol', (f) => { f.nodos.produccion.estado = 'ACTIVO'; }],
    ['rol con estado de producción', (f) => { f.nodos.lider.estado = 'SANO'; }],
    ['nodo de más', (f) => { f.nodos.bandeja = { estado: 'ACTIVO' }; }],
    ['nodo ausente', (f) => { delete f.nodos.github; }],
    ['nodo con campo de más', (f) => { f.nodos.lider.hora = '10:00'; }],
    ['github con campo de rol', (f) => { f.nodos.github = { estado: 'ACTIVO' }; }],
    ['produccion sin total', (f) => { delete f.nodos.produccion.total; }],
  ]);
});

/** @param {Record<string, unknown>} p */
const ev = (p) => ({ hora: '10:00', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, ...p });

test('rechaza eventos fuera de tabla', () => {
  rechazarTodos([
    ['eventos no es lista', (f) => { f.eventos = {}; }],
    ['evento nulo', (f) => { f.eventos = [null]; }],
    ['evento texto', (f) => { f.eventos = [MARCA]; }],
    ['evento lista', (f) => { f.eventos = [[]]; }],
    ['tipo DESPLIEGUE', (f) => { f.eventos = [ev({ tipo: 'DESPLIEGUE' })]; }],
    ['tipo constructor', (f) => { f.eventos = [ev({ tipo: 'constructor' })]; }],
    ['tipo __proto__', (f) => { f.eventos = [ev({ tipo: '__proto__' })]; }],
    ['tipo toString', (f) => { f.eventos = [ev({ tipo: 'toString' })]; }],
    ['tipo con marca', (f) => { f.eventos = [ev({ tipo: MARCA })]; }],
    ['tipo número', (f) => { f.eventos = [ev({ tipo: 5 })]; }],
    ['hora 25:00', (f) => { f.eventos = [ev({ hora: '25:00' })]; }],
    ['hora con marca', (f) => { f.eventos = [ev({ hora: MARCA })]; }],
    ['hora número', (f) => { f.eventos = [ev({ hora: 1000 })]; }],
    ['evento con campo de más', (f) => { f.eventos = [{ ...ev({}), texto: MARCA }]; }],
    ['evento sin cantidad', (f) => { const e = ev({}); delete e.cantidad; f.eventos = [e]; }],
    ['51 eventos', (f) => { f.eventos = Array.from({ length: 51 }, () => ev({})); }],
    ['evento inválido después del octavo', (f) => { f.eventos = [...Array.from({ length: 8 }, () => ev({})), ev({ tipo: MARCA })]; }],
  ]);
});

test('rechaza combinaciones que el esquema condicional por tipo no admite', () => {
  const commit = { tipo: 'COMMIT', de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 2 };
  rechazarTodos([
    ['MENSAJE sin destino', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'ceo_idc', para: null })]; }],
    ['MENSAJE hacia github', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'ceo_idc', para: 'github' })]; }],
    ['MENSAJE desde bandeja', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'bandeja', para: 'lider' })]; }],
    ['MENSAJE con repo', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', repo: 'codigo' })]; }],
    ['CIERRE con cantidad', (f) => { f.eventos = [ev({ tipo: 'CIERRE', de: 'ceo_idc', para: 'lider', cantidad: 1 })]; }],
    ['MENSAJE con rol constructor', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'constructor', para: 'lider' })]; }],
    ['MENSAJE para toString', (f) => { f.eventos = [ev({ tipo: 'MENSAJE', de: 'ceo_idc', para: 'toString' })]; }],
    ['COMMIT sin repo', (f) => { f.eventos = [{ ...commit, repo: null }]; }],
    ['COMMIT repo constructor', (f) => { f.eventos = [{ ...commit, repo: 'constructor' }]; }],
    ['COMMIT repo desconocido', (f) => { f.eventos = [{ ...commit, repo: MARCA }]; }],
    ['COMMIT producto __proto__', (f) => { f.eventos = [{ ...commit, producto: '__proto__' }]; }],
    ['COMMIT producto desconocido', (f) => { f.eventos = [{ ...commit, producto: MARCA }]; }],
    ['COMMIT cantidad 0', (f) => { f.eventos = [{ ...commit, cantidad: 0 }]; }],
    ['COMMIT cantidad 100', (f) => { f.eventos = [{ ...commit, cantidad: 100 }]; }],
    ['COMMIT cantidad 1.5', (f) => { f.eventos = [{ ...commit, cantidad: 1.5 }]; }],
    ['COMMIT cantidad nula', (f) => { f.eventos = [{ ...commit, cantidad: null }]; }],
    ['COMMIT hacia un rol', (f) => { f.eventos = [{ ...commit, para: 'lider' }]; }],
    ['COMMIT desde un rol que no desarrolla', (f) => { f.eventos = [{ ...commit, de: 'lider' }]; }],
    ['ODIN_SYNC sin origen', (f) => { f.eventos = [ev({ de: null })]; }],
    ['ODIN_SYNC con producto', (f) => { f.eventos = [ev({ producto: 'pi' })]; }],
    ['CAIDA sin producto', (f) => { f.eventos = [ev({ tipo: 'CAIDA', de: null, para: 'produccion' })]; }],
    ['CAIDA con origen', (f) => { f.eventos = [ev({ tipo: 'CAIDA', de: 'github', para: 'produccion', producto: 'pi' })]; }],
    ['RECUPERA hacia github', (f) => { f.eventos = [ev({ tipo: 'RECUPERA', de: null, para: 'github', producto: 'pi' })]; }],
    ['RECUPERA con cantidad', (f) => { f.eventos = [ev({ tipo: 'RECUPERA', de: null, para: 'produccion', producto: 'pi', cantidad: 1 })]; }],
  ]);
});

test('el rechazo es un objeto congelado y nunca el mismo con datos', () => {
  const f = foto();
  f.esquema = MARCA;
  const r = armarVista(f, AHORA);
  assert.ok(Object.isFrozen(r));
  assert.equal(r.ok, false);
});

test('COHERENCIA 1: ODIN sincronizado con pendientes distintos de "0" se rechaza', () => {
  for (const pendientes of ['1_9', '10_MAS']) {
    debeRechazar(`sincronizado con ${pendientes}`, (f) => { f.cabecera.odin_sincronizado = true; f.cabecera.odin_pendientes = pendientes; });
  }
});

test('COHERENCIA 2: arriba mayor que total se rechaza, con cualquier estado', () => {
  for (const estado of ['SANO', 'DEGRADADO', 'CAIDO']) {
    debeRechazar(`arriba > total con ${estado}`, (f) => { f.nodos.produccion = { estado, arriba: 5, total: 4 }; });
  }
});

test('COHERENCIA 3: el estado de Producción debe corresponder a arriba y total (SANO si iguales, CAIDO si 0, DEGRADADO en otro caso)', () => {
  const incoherentes = [
    ['SANO', 3, 4], ['SANO', 0, 4], ['CAIDO', 1, 4], ['CAIDO', 4, 4],
    ['DEGRADADO', 4, 4], ['DEGRADADO', 0, 4], ['DEGRADADO', 1, 1],
  ];
  for (const [estado, arriba, total] of incoherentes) {
    debeRechazar(`${estado} ${arriba}/${total}`, (f) => { f.nodos.produccion = { estado, arriba, total }; });
  }
});

test('control de COHERENCIA: las combinaciones coherentes sí pasan', () => {
  const coherentes = [['SANO', 4, 4], ['SANO', 1, 1], ['CAIDO', 0, 4], ['DEGRADADO', 3, 4], ['DEGRADADO', 1, 4]];
  for (const [estado, arriba, total] of coherentes) {
    const f = foto();
    f.nodos.produccion = { estado, arriba, total };
    assert.equal(armarVista(f, AHORA).ok, true, `${estado} ${arriba}/${total}`);
  }
  const f = foto();
  f.cabecera.odin_sincronizado = false;
  f.cabecera.odin_pendientes = '10_MAS';
  assert.equal(armarVista(f, AHORA).ok, true);
});

/** Instante de la foto ficticia (generada 10:20 en Bogotá). */
const EPOCA_FOTO = Date.UTC(2026, 11, 17, 15, 20);

test('foto del futuro: generada exactamente al adelanto máximo del reloj pasa; 1 ms más se rechaza', () => {
  assert.equal(armarVista(foto(), EPOCA_FOTO - ADELANTO_MAXIMO_MS).ok, true);
  assert.deepEqual(armarVista(foto(), EPOCA_FOTO - ADELANTO_MAXIMO_MS - 1), { ok: false });
});

test('foto del futuro: más adelantada que el máximo se rechaza sin repetir el valor', () => {
  for (const adelanto of [ADELANTO_MAXIMO_MS + MS_MINUTO, 2 * ADELANTO_MAXIMO_MS, 60 * MS_MINUTO]) {
    const r = armarVista(foto(), EPOCA_FOTO - adelanto);
    assert.deepEqual(r, { ok: false });
    assert.equal(JSON.stringify(r).includes('2026'), false);
  }
});

test('foto del futuro: una foto vieja o a punto con el reloj adelantado sigue siendo válida (control)', () => {
  for (const atraso of [0, MS_MINUTO, 60 * MS_MINUTO]) assert.equal(armarVista(foto(), EPOCA_FOTO + atraso).ok, true);
  assert.equal(armarVista(foto(), EPOCA_FOTO - ADELANTO_MAXIMO_MS + 1).ok, true);
});
