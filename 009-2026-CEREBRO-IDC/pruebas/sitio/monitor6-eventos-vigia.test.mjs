// @ts-check
/**
 * [010] Vigia Social en la tira de eventos de la pagina (orden 30-12-C): el recolector ya puede traer eventos
 * `{proyecto: '010', tipo: 'COMMIT', titulo: null, de: null, para: null, origen: 'dato'}` (misma forma que los COMMIT de [009]). Se comprueba, en la pagina:
 *  1. con eventos de [010], la tira, el Historial y el filtro por proyecto 010 los muestran y NO dicen «Sin eventos…»;
 *  2. sin eventos de [010] el panel de [010] sigue diciendo «Sin eventos en las últimas 24 horas.» (guarda);
 *  3. el COMMIT de [010] con titulo null se pinta con el texto generico de los COMMIT sin titulo («Commit», la etiqueta del tipo), solo por textContent;
 *  4. los filtros de otros proyectos no cuentan los eventos de [010]; «Todos» si.
 * Dos partes: eventos propios sobre el fixture ficticio (no dependen de los suyos) y la corrida REAL del recolector con datos inventados
 * (repo de codigo temporal con un commit en `010-2026-VIGIA-SOCIAL`, validadores reales).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { leerMonitor, tira24h, historial } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from '../recolector/apoyo/temporal.mjs';
import { entorno } from '../recolector/apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from '../recolector/apoyo/escenario.mjs';
import '../recolector/apoyo/sin-rss.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const SIN_TEMPORIZADOR = (/** @type {() => void} */ _fn, /** @type {number} */ _ms) => () => {};
const SIN_EVENTOS = 'Sin eventos en las últimas 24 horas.';
const TEXTO_COMMIT = 'Commit';
const MIN_010 = 17;
const MIN_009 = 29;
const MIN_008 = 41;
const HACE_COMMIT_REAL = 7 * 60 + 23;
const TITULO_HOSTIL = '<img src=x onerror=alert(1)> /Users/inventado/ruta 7f3a9c1d52be';

/** @param {string} id @param {string | null} proyecto @param {string} tipo @param {number} hace @param {object} [extra] */
const evento = (id, proyecto, tipo, hace, extra = {}) => ({ id, hace_min: hace, proyecto, tipo, titulo: null, de: null, para: null, origen: 'dato', ...extra });
/** @param {any[]} eventos @returns {any} */
function leerCon(eventos) {
  const o = JSON.parse(TEXTO);
  o.eventos = eventos.map((e) => ({ ...e }));
  const r = leerMonitor(JSON.stringify(o));
  assert.equal(r.ok, true);
  return /** @type {any} */ (r).monitor;
}
/** @param {number[]} horas @returns {number} */
const total = (horas) => horas.reduce((a, b) => a + b, 0);
/** @param {any} d @param {any} m @param {string | null} filtro */
const panel = (d, m, filtro) => { pintarMonitor(d.doc, m, { filtro, cambios: [], programar: SIN_TEMPORIZADOR }); pintarLateral(d.doc, m, filtro); };
/** Lo que dice el Historial: sus lineas y sus textos. @param {any} d @returns {string[]} */
const textosHistorial = (d) => d.el('mv-hist').conClase('mv-item-t').map((/** @type {any} */ e) => e.textContent);
/** @param {any} d @returns {string[]} */
const vacios = (d) => d.el('mv-hist').conClase('mv-vacio').map((/** @type {any} */ e) => e.textContent);

const EVENTOS = Object.freeze([evento('e51', '010', 'COMMIT', MIN_010), evento('e52', '009', 'COMMIT', MIN_009), evento('e53', '008', 'DECISION', MIN_008)]);

// ---------- eventos propios sobre el fixture ----------

test('leerMonitor: un evento de [010] con titulo null llega con proyecto «010» y sin titulo (no se descarta ni se rompe)', () => {
  const m = leerCon(EVENTOS);
  assert.deepEqual(m.eventos.filter((/** @type {any} */ e) => e.proyecto === '010').map((/** @type {any} */ e) => [e.id, e.tipo, e.titulo]), [['e51', 'COMMIT', '']]);
  assert.equal(m.eventos.length, 3);
});

test('(1) con eventos de [010]: el filtro 010 los cuenta en la tira y los lista en el Historial, y NO dice «Sin eventos…»', () => {
  const d = crearDocMonitor();
  panel(d, leerCon(EVENTOS), '010');
  assert.match(d.el('mv-tira').atributos['aria-label'], /: 1 en total$/);
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 1);
  assert.deepEqual(textosHistorial(d), [TEXTO_COMMIT]);
  assert.deepEqual(vacios(d), [], 'ningun «Sin eventos…» en el Historial');
  assert.doesNotMatch(d.el('mv-hist').todoElTexto(), /Sin eventos/);
  assert.equal(d.el('mv-hist').conClase('mv-item-h')[0].textContent, `hace ${MIN_010} min`);
  assert.deepEqual(d.el('mv-tareas').conClase('mv-vacio').map((/** @type {any} */ e) => e.textContent), ['Sin tareas.'], 'un COMMIT no es tarea');
});

test('(1) en «Todos» el evento de [010] sale junto a los demas, del mas nuevo al mas viejo', () => {
  const d = crearDocMonitor();
  panel(d, leerCon(EVENTOS), null);
  assert.match(d.el('mv-tira').atributos['aria-label'], /: 3 en total$/);
  assert.equal(d.el('mv-hist').conClase('mv-item-h').map((/** @type {any} */ e) => e.textContent).join(), `hace ${MIN_010} min,hace ${MIN_009} min,hace ${MIN_008} min`);
});

test('(2) guarda: sin eventos de [010] el panel de [010] sigue diciendo «Sin eventos en las últimas 24 horas.», aunque haya de otros proyectos', () => {
  const d = crearDocMonitor();
  panel(d, leerCon(EVENTOS.filter((e) => e.proyecto !== '010')), '010');
  assert.deepEqual(vacios(d), [SIN_EVENTOS]);
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 0);
  assert.match(d.el('mv-tira').atributos['aria-label'], /: 0 en total$/);
  const e = crearDocMonitor();
  panel(e, leerCon([]), '010');
  assert.deepEqual(vacios(e), [SIN_EVENTOS]);
});

test('(2) guarda: un evento de [010] viejo (24 h o mas) no cuenta y el panel dice «Sin eventos…»', () => {
  const d = crearDocMonitor();
  const unDiaYMas = 24 * 60 + MIN_010;
  panel(d, leerCon([evento('e54', '010', 'COMMIT', unDiaYMas)]), '010');
  assert.deepEqual(vacios(d), [SIN_EVENTOS]);
});

test('(3) el COMMIT de [010] con titulo null usa el texto generico de los COMMIT sin titulo, igual que el de [009], y entra por textContent', () => {
  const d = crearDocMonitor();
  const m = leerCon(EVENTOS);
  assert.deepEqual(historial(m.eventos, '010').map((e) => [e.texto, e.tipo, e.proyecto]), [[TEXTO_COMMIT, 'COMMIT', '010']]);
  assert.equal(historial(m.eventos, '009')[0].texto, historial(m.eventos, '010')[0].texto, 'mismo texto que el COMMIT de 009');
  panel(d, m, '010'); // el documento falso lanza ante innerHTML: si entrara por otro camino, la prueba fallaria
  assert.ok(d.escrituras.includes(TEXTO_COMMIT), 'el texto se escribio por textContent');
  assert.doesNotMatch([d.el('mv-hist').todoElTexto(), d.el('mv-tira').atributos['aria-label']].join('\n'), /\bnull\b|\bundefined\b/);
});

test('(3) un titulo hostil en un COMMIT de [010] no sale: la pagina no lee el titulo de un COMMIT y pinta el texto generico', () => {
  const d = crearDocMonitor();
  const m = leerCon([evento('e55', '010', 'COMMIT', MIN_010, { titulo: TITULO_HOSTIL })]);
  assert.equal(m.eventos[0].titulo, '');
  panel(d, m, '010');
  assert.deepEqual(textosHistorial(d), [TEXTO_COMMIT]);
  assert.doesNotMatch(d.escrituras.join('\n'), /<img|onerror|inventado|7f3a9c1d52be/);
});

test('(4) los filtros de otros proyectos no cuentan los eventos de [010]: tira e Historial de 002, 006, 007, 008 y 009 quedan como antes', () => {
  const con = leerCon(EVENTOS);
  const sin = leerCon(EVENTOS.filter((e) => e.proyecto !== '010'));
  for (const id of ['002', '006', '007', '008', '009']) {
    assert.equal(total(tira24h(con.eventos, id)), total(tira24h(sin.eventos, id)), `tira ${id}`);
    assert.deepEqual(historial(con.eventos, id), historial(sin.eventos, id), `historial ${id}`);
    assert.equal(historial(con.eventos, id).some((e) => e.proyecto === '010'), false, id);
  }
  assert.equal(total(tira24h(con.eventos, '008')), 1);
  assert.equal(total(tira24h(con.eventos, '009')), 1);
  assert.equal(total(tira24h(con.eventos, '002')), 0);
  const d = crearDocMonitor();
  for (const id of ['002', '009']) {
    panel(d, con, id);
    assert.doesNotMatch(d.el('mv-tira').atributos['aria-label'], /: 3 en total$/, id);
  }
  panel(d, con, '009');
  assert.equal(d.el('mv-hist').conClase('mv-item').length, 1);
  panel(d, con, '002');
  assert.deepEqual(vacios(d), [SIN_EVENTOS], 'un proyecto sin eventos propios no hereda los de [010]');
});

// ---------- corrida real del recolector ----------

const git = crearGit({ entorno: entorno(AHORA) });
const C010 = '010-2026-VIGIA-SOCIAL';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const TABLERO = `${CABECERA}| IDC | [010] Vigía Social | Arranque · fase A en construcción · 07-01 09:40 | PR 1 de la fase A | — | — | x |\n| IDC | [009] Cerebro inventado | En curso · 06-01 08:10 | — | — | — | x |\n`;

/** Corre el recolector real con un TABLERO inventado y, si se pide, un commit en la carpeta de [010]; devuelve el monitor.json que entrega. @param {string} d @param {boolean} conCommit */
async function correr(d, conCommit) {
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    commitsCodigo: conCommit ? [{ archivos: { [`${C010}/leeme.txt`]: 'x' }, ms: AHORA - HACE_COMMIT_REAL * MINUTO_MS, mensaje: 'cambio inventado' }] : [],
  });
  const ruta = path.join(d, 'TABLERO.md');
  fs.writeFileSync(ruta, TABLERO);
  const config = { ...esc.config, tablero: ruta };
  const deps = dependenciasReales({ config, validarFoto, git, registrar: () => {} });
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const monitor = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  assert.equal(validarMonitor(monitor).ok, true);
  return monitor;
}
/** @param {string} texto @returns {any} */
const leerReal = (texto) => { const r = leerMonitor(texto); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };

test('corrida real CON un commit en 010-2026-VIGIA-SOCIAL: el monitor.json trae su evento COMMIT «010» y el panel de [010] y el filtro lo muestran, sin «Sin eventos…»', async () => {
  await conTemporal(async (dir) => {
    const m = leerReal(await correr(dir, true));
    const de010 = m.eventos.filter((/** @type {any} */ e) => e.proyecto === '010');
    assert.deepEqual(de010.map((/** @type {any} */ e) => [e.tipo, e.titulo, e.de, e.para, e.origen]), [['COMMIT', '', '', '', 'dato']], 'lo que entrega el recolector');
    const d = crearDocMonitor();
    panel(d, m, '010');
    assert.deepEqual(textosHistorial(d), [TEXTO_COMMIT]);
    assert.deepEqual(vacios(d), []);
    assert.equal(d.el('mv-hist').conClase('mv-item-h')[0].textContent, 'hace 7 h');
    assert.match(d.el('mv-tira').atributos['aria-label'], /: 1 en total$/);
    assert.equal(d.el('mv-filtro').hijos.some((/** @type {any} */ o) => o.atributos.value === '010'), true, 'el filtro por proyecto ofrece 010');
    const todos = crearDocMonitor();
    panel(todos, m, null);
    assert.ok(todos.el('mv-hist').conClase('mv-item').length >= 1);
    for (const id of ['002', '009']) {
      assert.equal(historial(m.eventos, id).some((/** @type {any} */ e) => e.proyecto === '010'), false, `el filtro ${id} no cuenta el commit de 010`);
    }
    assert.doesNotMatch([...d.escrituras].join('\n'), /\bnull\b|\bundefined\b/);
  });
});

test('corrida real SIN commits en la carpeta de [010]: el monitor.json no trae eventos «010» y el panel de [010] dice «Sin eventos en las últimas 24 horas.»', async () => {
  await conTemporal(async (dir) => {
    const m = leerReal(await correr(dir, false));
    assert.equal(m.eventos.some((/** @type {any} */ e) => e.proyecto === '010'), false);
    const d = crearDocMonitor();
    panel(d, m, '010');
    assert.deepEqual(vacios(d), [SIN_EVENTOS]);
    assert.match(d.el('mv-tira').atributos['aria-label'], /: 0 en total$/);
  });
});
