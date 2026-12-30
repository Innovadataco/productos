// @ts-check
/**
 * monitor-6 en las tres pantallas del Mapa vivo (recorrido, tablero por area y panel), con un monitor armado por la CORRIDA REAL del recolector
 * (fuentes inventadas, repo git temporal, validadores reales): [010] «Vigía Social» con Dueño «Fábrica Vigía», Siguiente «PR 1 de la fase A»
 * y la fase en lugar de «SIN DATO» (010 sin commit: etapa SIN_DATO; con commit: INTEGRA y la etapa manda). Sin fase en la celda vuelve «SIN DATO».
 * 002, 006 y 007 (siempre SIN_DATO) y 009 muestran su dueño; sin «Siguiente» en el TABLERO no hay linea.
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
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import { pintarMonitor } from '../../sitio/app/monitor-pintar.mjs';
import { pintarLateral } from '../../sitio/app/monitor-lateral.mjs';
import { conTemporal } from '../recolector/apoyo/temporal.mjs';
import { entorno } from '../recolector/apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from '../recolector/apoyo/escenario.mjs';
import '../recolector/apoyo/sin-rss.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const C010 = '010-2026-VIGIA-SOCIAL';
const HACE_COMMIT = 7 * 60 + 23;
const NOMBRE = 'Vigía Social';
const DUENO = 'Fábrica Vigía';
const FASE = 'Arranque · fase A en construcción';
const SIGUIENTE = 'PR 1 de la fase A';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const FILA_009 = '| IDC | [009] Cerebro inventado | En curso · 06-01 08:10 | — | — | — | x |\n';
const CGR = '| CGR | Estudio inventado | En pausa · 10-01 | — | — | — | x |\n';
const SIN_TEMPORIZADOR = () => () => {};
const CON_FASE = `${CABECERA}| IDC | [010] ${NOMBRE} | ${FASE} · 07-01 09:40 | ${SIGUIENTE} | — | — | x |\n${FILA_009}${CGR}`;
const HACE_DESPLIEGUE = 41;
const FASE_009 = 'Fase C en construcción';
const C009 = '009-2026-CEREBRO-IDC';
const FILA_009_CON_FASE = `| IDC | [009] Cerebro inventado | ${FASE_009} · 06-01 08:10 | PR 4 de la fase C | — | — | x |\n`;
const CON_FASE_010_Y_009 = `${CABECERA}| IDC | [010] ${NOMBRE} | ${FASE} · 07-01 09:40 | ${SIGUIENTE} | — | — | x |\n${FILA_009_CON_FASE}${CGR}`;
const SIN_FASE = `${CABECERA}| IDC | [010] ${NOMBRE} | En curso · 07-01 09:40 | — | — | — | x |\n${FILA_009}${CGR}`;

/** Corre el recolector real con ese TABLERO y devuelve el monitor.json que entrega. */
async function correr(d, { tablero, conCommit, carpeta = C010 }) {
  const carpetas = Array.isArray(carpeta) ? carpeta : [carpeta];
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    commitsCodigo: conCommit ? carpetas.map((c) => ({ archivos: { [`${c}/leeme.txt`]: 'x' }, ms: AHORA - HACE_COMMIT * MINUTO_MS, mensaje: 'cambio inventado' })) : [],
  });
  const ruta = path.join(d, 'TABLERO.md');
  fs.writeFileSync(ruta, tablero);
  const config = { ...esc.config, tablero: ruta };
  const deps = dependenciasReales({ config, validarFoto, git, registrar: () => {} });
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const monitor = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  assert.equal(validarMonitor(monitor).ok, true);
  return monitor;
}

/** Pinta recorrido, tablero y panel (elige `filtro`). */
function pintar(monitorTexto, filtro) {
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
const pares = (f) => Object.fromEntries(f.conClase('mv-ahora')[0].hijos.map((par) => [par.hijos[0].textContent, par.hijos[1].textContent]));
const detalle = (d) => Object.fromEntries(d.el('mv-detalle').hijos.map((f) => [f.hijos[0].textContent, f.hijos[1].textContent]));

test('[010] sin commit: la corrida real da dueno, fase y siguiente; la fila y el panel dicen Dueño, Siguiente y la fase en lugar de «SIN DATO», sin ficha en el riel', async () => {
  await conTemporal(async (d) => {
    const monitor = await correr(d, { tablero: CON_FASE, conCommit: false });
    const { m, mapa, panel } = pintar(monitor, '010');
    const p = m.proyectos.find((x) => x.id === '010');
    assert.deepEqual([p.dueno, p.fase, p.siguiente], [DUENO, FASE, SIGUIENTE], 'lo que entrega el recolector');
    assert.deepEqual(p.etapa, { valor: null, origen: 'sin_dato', haceMin: null });
    const fila = filaDe(mapa, '010');
    assert.equal(fila.conClase('mv-nombre')[0].textContent, NOMBRE);
    assert.deepEqual([pares(fila).Etapa, pares(fila).Dueño, pares(fila).Siguiente], [FASE, DUENO, SIGUIENTE]);
    assert.doesNotMatch(fila.todoElTexto(), /SIN DATO/, 'ni la etiqueta del riel');
    assert.equal(fila.conClase('mv-pil').length, 0, 'la fase no es una etapa: sin ficha');
    const dl = detalle(panel);
    assert.deepEqual([dl.Etapa, dl.Dueño, dl.Siguiente], [FASE, DUENO, SIGUIENTE]);
    assert.equal(dl.Proyecto, `[010] ${NOMBRE}`);
    const pastilla = pastillaDe(mapa, '010');
    assert.equal(pastilla.conClase('mv-pt')[0].textContent, NOMBRE);
    assert.doesNotMatch([...mapa.escrituras, ...panel.escrituras].join('\n'), /\bnull\b|\bundefined\b/);
  });
});

test('[010] con commit en main: la etapa INTEGRA manda en la fila y el panel, la fase no la sustituye pero sale en su linea «Fase» (orden 30-12-C), y Dueño y Siguiente siguen', async () => {
  await conTemporal(async (d) => {
    const monitor = await correr(d, { tablero: CON_FASE, conCommit: true });
    const { m, mapa, panel } = pintar(monitor, '010');
    assert.equal(m.proyectos.find((x) => x.id === '010').etapa.valor, 'INTEGRA');
    const fila = filaDe(mapa, '010');
    assert.equal(pares(fila).Etapa, `INTEGRA · hace ${HACE_COMMIT / 60 | 0} h`);
    assert.equal(pares(fila).Dueño, DUENO);
    assert.equal(pares(fila).Siguiente, SIGUIENTE);
    assert.equal(fila.conClase('mv-pil').length, 1);
    assert.deepEqual(Object.keys(pares(fila)), ['Etapa', 'Ahora', 'Fase', 'Dueño', 'Siguiente']);
    assert.equal(pares(fila).Fase, FASE);
    assert.equal(fila.todoElTexto().split(FASE).length - 1, 1, 'la fase sale una sola vez');
    assert.match(detalle(panel).Etapa, /^INTEGRA · hace 7 h$/);
    assert.equal(detalle(panel).Fase, FASE);
    assert.deepEqual(Object.keys(detalle(panel)).slice(-3), ['Fase', 'Dueño', 'Siguiente']);
    assert.equal(panel.el('mv-detalle').todoElTexto().split(FASE).length - 1, 1);
    assert.equal(detalle(panel).Dueño, DUENO);
  });
});

test('[010] (commit en main) y [009] (etapa DESPLIEGUE) con fase Y etapa: la corrida real muestra la linea «Fase» en la fila y en el panel de las dos, y la pastilla no la trae', async () => {
  await conTemporal(async (d) => {
    const real = JSON.parse(await correr(d, { tablero: CON_FASE_010_Y_009, conCommit: true }));
    // La etapa de [009] sale del despliegue activo, que el recolector lee con `plutil` (solo macOS): para que la prueba corra igual en Linux, SOLO la etapa de [009] se pone
    // en el JSON entregado (fase, dueño y siguiente de las dos filas son los que entrego la corrida real) y el monitor pasa por el validador real.
    real.proyectos.find((x) => x.id === '009').etapa = { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE };
    const monitor = JSON.stringify(real);
    assert.equal(validarMonitor(monitor).ok, true);
    for (const [id, fase, dueno] of [['010', FASE, DUENO], ['009', FASE_009, 'Fábrica Cerebro']]) {
      const { m, mapa, panel } = pintar(monitor, id);
      const p = m.proyectos.find((x) => x.id === id);
      assert.equal(p.fase, fase, `lo que entrega el recolector (${id})`);
      assert.equal(p.etapa.valor, id === '010' ? 'INTEGRA' : 'DESPLIEGUE', id);
      const f = filaDe(mapa, id);
      assert.deepEqual(Object.keys(pares(f)).slice(0, 3), ['Etapa', 'Ahora', 'Fase'], id);
      assert.equal(pares(f).Fase, fase, id);
      assert.equal(pares(f).Dueño, dueno, id);
      assert.match(pares(f).Etapa, id === '010' ? /^INTEGRA · hace 7 h$/ : new RegExp(`^DESPLIEGUE · hace ${HACE_DESPLIEGUE} min$`), id);
      assert.equal(f.todoElTexto().split(fase).length - 1, 1, `${id}: una sola vez en la fila`);
      assert.equal(detalle(panel).Fase, fase, id);
      assert.equal(panel.el('mv-detalle').todoElTexto().split(fase).length - 1, 1, `${id}: una sola vez en el panel`);
      assert.doesNotMatch(pastillaDe(mapa, id).todoElTexto(), /Fase|fase/, `${id}: la pastilla no recibe la linea`);
      assert.doesNotMatch([...mapa.escrituras, ...panel.escrituras].join('\n'), /\bnull\b|\bundefined\b/, id);
    }
  });
});

test('[010] sin fase en la celda: vuelve «SIN DATO» y, sin «Próximo hito», no hay linea «Siguiente»; el dueño (fijo en el codigo) sigue', async () => {
  await conTemporal(async (d) => {
    const monitor = await correr(d, { tablero: SIN_FASE, conCommit: false });
    const { m, mapa, panel } = pintar(monitor, '010');
    const p = m.proyectos.find((x) => x.id === '010');
    assert.deepEqual([p.fase, p.siguiente], [null, null]);
    const fila = filaDe(mapa, '010');
    assert.equal(pares(fila).Etapa, 'SIN DATO');
    assert.equal(fila.conClase('mv-sd')[0].classes.has('oculto'), false);
    assert.deepEqual(Object.keys(pares(fila)), ['Etapa', 'Ahora', 'Dueño']);
    assert.equal(detalle(panel).Etapa, 'SIN DATO');
    assert.equal('Siguiente' in detalle(panel), false);
    assert.equal(detalle(panel).Dueño, DUENO);
  });
});

test('002, 006, 007 y 009: cada fila muestra su dueño de la lista fija, sin «Siguiente» (el TABLERO no lo trae) y las tres de PI con SIN DATO', async () => {
  await conTemporal(async (d) => {
    const monitor = await correr(d, { tablero: CON_FASE, conCommit: false });
    const { mapa, panel: _ } = pintar(monitor, null);
    for (const [id, dueno] of Object.entries({ '002': 'Fábrica PI', '006': 'Fábrica PI', '007': 'Fábrica PI', '009': 'Fábrica Cerebro' })) {
      const fila = filaDe(mapa, id);
      assert.equal(pares(fila).Dueño, dueno, id);
      assert.equal('Siguiente' in pares(fila), false, id);
      assert.doesNotMatch(fila.todoElTexto(), /\bnull\b|\bundefined\b/, id);
      if (id !== '009') assert.equal(pares(fila).Etapa, 'SIN DATO', id);
    }
    assert.equal(pares(filaDe(mapa, '008')).Dueño, 'Fábrica Inv', 'la fila de desarrollo de 008 tambien trae su dueño');
  });
});

test('las filas del TABLERO que no son de desarrollo (CGR) llevan los tres campos null y su pastilla no pinta lineas nuevas', async () => {
  await conTemporal(async (d) => {
    const monitor = await correr(d, { tablero: CON_FASE, conCommit: false });
    const { m, mapa } = pintar(monitor, null);
    const otras = m.proyectos.filter((x) => x.area === 'CGR');
    assert.ok(otras.length > 0);
    for (const x of otras) {
      assert.deepEqual([x.dueno, x.fase, x.siguiente], [null, null, null], x.id);
      assert.doesNotMatch(pastillaDe(mapa, x.id).todoElTexto(), /Dueño|Siguiente|Fábrica/);
    }
  });
});
