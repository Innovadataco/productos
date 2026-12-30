// @ts-check
/**
 * [010] Vigia Social en las pantallas del sitio, con un monitor armado por el recolector real (fuentes inventadas, repo git temporal, validadores reales):
 *  - recorrido (una fila por proyecto: codigo, nombre, estado, etapa),
 *  - mapa (tablero por area: la pastilla del proyecto con su nombre) y
 *  - panel / ficha (el detalle del proyecto elegido y el selector).
 * La fila sale una sola vez, con su nombre «Vigía Social» y su codigo [010], con el estado del TABLERO y con la etapa INTEGRA tras su primer commit en main.
 * Control de operacion (la foto) sigue aceptando la foto de una corrida con un commit suyo, y el Home no rompe con seis proyectos.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { pintarVista } from '../../sitio/app/pintar.mjs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { resumenProyectos } from '../../sitio/app/home-modelo.mjs';
import { conTemporal } from '../recolector/apoyo/temporal.mjs';
import { entorno } from '../recolector/apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from '../recolector/apoyo/escenario.mjs';
import '../recolector/apoyo/sin-rss.mjs';
import { crearDocFalso } from './doc-falso.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const C010 = '010-2026-VIGIA-SOCIAL';
const HACE_COMMIT = 11 * 60 + 37;
const NOMBRE = 'Vigía Social';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const TABLERO = `${CABECERA}| IDC | [010] Vigía Social | Arranque · fase inventada · 07-01 09:40 | — | — | — | x |\n`
  + '| IDC | [009] Cerebro inventado | En curso · 06-01 08:10 | — | — | — | x |\n| CGR | Estudio inventado | En pausa · 10-01 | — | — | — | x |\n';
const SIN_TEMPORIZADOR = () => () => {};

async function correr(d, { conCommit, carpeta = C010 }) {
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    commitsCodigo: conCommit ? [{ archivos: { [`${carpeta}/leeme.txt`]: 'x' }, ms: AHORA - HACE_COMMIT * MINUTO_MS, mensaje: 'cambio inventado' }] : [],
  });
  const tablero = path.join(d, 'TABLERO.md');
  fs.writeFileSync(tablero, TABLERO);
  const config = { ...esc.config, tablero };
  const deps = dependenciasReales({ config, validarFoto, git, registrar: () => {} });
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const foto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
  const monitor = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  assert.equal(validarFoto(foto).ok, true);
  assert.equal(validarMonitor(monitor).ok, true);
  return { foto, monitor };
}

/** Pinta las pantallas del Mapa vivo con el monitor y elige el proyecto [010] en el panel. */
function pintarMapa(monitorTexto, filtro) {
  const leido = leerMonitor(monitorTexto);
  assert.equal(leido.ok, true);
  const m = /** @type {any} */ (leido).monitor;
  const mapa = crearDocMonitor();
  pintarMonitor(mapa.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
  const panel = crearDocMonitor();
  pintarLateral(panel.doc, m, filtro);
  return { m, mapa, panel };
}

const filaDe = (d, id) => d.el('mv-filas').hijos.find((li) => li.conClase('mv-ficha')[0]?.atributos['data-id'] === id);
const pastillaDe = (d, id) => d.el('mv-bandas').conClase('mv-pastilla').find((b) => b.atributos['data-id'] === id);
const detalle = (d) => Object.fromEntries(d.el('mv-detalle').hijos.map((f) => [f.hijos[0].textContent, f.hijos[1].textContent]));

test('recorrido: la fila [010] sale una sola vez con codigo [010], el nombre «Vigía Social», su estado EN CURSO y la etapa INTEGRA con la edad del commit', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { conCommit: true });
    const { m, mapa } = pintarMapa(monitor, null);
    assert.equal(m.proyectos.filter((p) => p.id === '010').length, 1);
    const fila = filaDe(mapa, '010');
    assert.ok(fila, 'hay una fila de recorrido para 010');
    assert.equal(fila.conClase('mv-cod')[0].textContent, '[010]');
    assert.equal(fila.conClase('mv-nombre')[0].textContent, NOMBRE);
    assert.equal(fila.conClase('mv-chip')[0].textContent, 'EN CURSO');
    assert.equal(fila.conClase('mv-ahora')[0].hijos[0].hijos[1].textContent, `INTEGRA · hace ${HACE_COMMIT / 60 | 0} h`);
    assert.equal(mapa.el('mv-filas').hijos.filter((li) => li.conClase('mv-cod')[0].textContent === '[010]').length, 1, 'no se duplica');
  });
});

test('recorrido sin commit: la fila [010] sale sin pildora y con la fase («Arranque», la que abre su celda del TABLERO) en lugar de SIN DATO (monitor-6)', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { conCommit: false });
    const { mapa } = pintarMapa(monitor, null);
    const fila = filaDe(mapa, '010');
    assert.equal(fila.conClase('mv-ahora')[0].hijos[0].hijos[1].textContent, 'Arranque');
    assert.equal(fila.conClase('mv-pil').length, 0);
    assert.equal(fila.conClase('mv-nombre')[0].textContent, NOMBRE);
  });
});

test('mapa (tablero por area): la pastilla de [010] lleva el nombre «Vigía Social», va en la banda IDC y en la columna EN CURSO', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { conCommit: true });
    const { mapa } = pintarMapa(monitor, null);
    const p = pastillaDe(mapa, '010');
    assert.ok(p, 'hay una pastilla para 010');
    assert.equal(p.conClase('mv-pt')[0].textContent, NOMBRE);
    assert.match(p.atributos['aria-label'], /^\[010\] Vigía Social, EN CURSO, actualizado 07-01$/);
    const banda = mapa.el('mv-bandas').hijos.find((b) => b.conClase('mv-pastilla').includes(p));
    assert.equal(banda.conClase('mv-banda-t')[0].textContent.startsWith('IDC'), true);
    assert.equal(p.padre.classes.has('mv-col-0'), true, 'columna de EN CURSO');
  });
});

test('panel / ficha: elegir [010] muestra «[010] Vigía Social», su area, estado, la fecha del TABLERO y la etapa; el selector la ofrece con su nombre', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { conCommit: true });
    const { panel } = pintarMapa(monitor, '010');
    const dl = detalle(panel);
    assert.equal(dl.Proyecto, `[010] ${NOMBRE}`);
    assert.equal(dl['Área'], 'IDC');
    assert.equal(dl.Estado, 'EN CURSO');
    assert.equal(dl.Actualizado, '07-01');
    assert.match(dl.Etapa, /^INTEGRA · hace 11 h$/);
    assert.equal(dl.Agentes, '0');
    assert.equal(panel.el('mv-filtro').hijos.some((o) => o.textContent === `[010] ${NOMBRE}`), true, 'el selector de proyecto');
    assert.equal(panel.el('mv-filtro').hijos.filter((o) => o.textContent === `[010] ${NOMBRE}`).length, 1);
  });
});

test('Control de operacion y Home: la foto de una corrida con un commit de 010 se acepta y el Home resume seis proyectos sin romper', async () => {
  await conTemporal(async (d) => {
    const { foto, monitor } = await correr(d, { conCommit: true });
    const vista = armarVista(JSON.parse(foto), AHORA + MINUTO_MS);
    assert.equal(vista.ok, true, 'Control de operacion acepta la foto');
    const falso = crearDocFalso();
    assert.doesNotThrow(() => pintarVista(falso.doc, vista));
    const { m } = pintarMapa(monitor, null);
    const resumen = resumenProyectos(m.proyectos);
    assert.notEqual(resumen, null);
    assert.equal(Object.values(/** @type {any} */ (resumen).conteo).reduce((a, b) => a + b, 0), m.proyectos.length, 'el conteo cubre a 010');
    assert.doesNotMatch(JSON.stringify(resumen), /\bnull\b|\bundefined\b/);
  });
});

test('nada se pinta como «null» o «undefined» con la fila de 010 en el recorrido, el mapa y el panel', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d, { conCommit: false });
    const { mapa, panel } = pintarMapa(monitor, '010');
    assert.doesNotMatch([...mapa.escrituras, ...panel.escrituras].join('\n'), /\bnull\b|\bundefined\b/);
  });
});

const SIN_FUENTE_DE_DESPLIEGUES = Object.freeze({ '002': '002-2026-PROTECCION-INFANTIL', '006': '006-2026-BI-INTELIGENCIA-NEGOCIO', '007': '007-2026-PIWEB' });

test('002, 006 y 007 con un commit en main: las tres pantallas dicen SIN DATO en la etapa (sin fuente de despliegues no hay INTEGRA) y nada se pinta null', async () => {
  for (const [id, carpeta] of Object.entries(SIN_FUENTE_DE_DESPLIEGUES)) {
    await conTemporal(async (d) => {
      const { monitor } = await correr(d, { conCommit: true, carpeta });
      const { m, mapa, panel } = pintarMapa(monitor, id);
      assert.deepEqual(m.proyectos.find((p) => p.id === id).etapa, { valor: null, origen: 'sin_dato', haceMin: null }, id);
      const fila = filaDe(mapa, id);
      assert.equal(fila.conClase('mv-ahora')[0].hijos[0].hijos[1].textContent, 'SIN DATO', `${id} recorrido`);
      assert.equal(fila.conClase('mv-pil').length, 0, `${id} sin pildora`);
      assert.equal(detalle(panel).Etapa, 'SIN DATO', `${id} panel`);
      assert.ok(pastillaDe(mapa, id), `${id} sigue teniendo su pastilla en el mapa`);
      assert.doesNotMatch([...mapa.escrituras, ...panel.escrituras].join('\n'), /\bnull\b|\bundefined\b|INTEGRA/, id);
    });
  }
});
