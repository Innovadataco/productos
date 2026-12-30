// @ts-check
/**
 * Etapa REAL en las tres pantallas, con una foto y un monitor armados por el recolector (fuentes inventadas):
 * [009] y [008] con un despliegue y una sesion activa (tdd-guide, reviewers, git commit, gh pr) y SIN commit en main posterior
 * pintan DESPLIEGUE con su antiguedad («hace N min») y nunca CONSTRUYE, PLAN ni REVISION; con un commit en main posterior al
 * despliegue pintan INTEGRA con la antiguedad del commit. Mapa vivo es la unica pantalla que pinta la etapa (fila y panel
 * lateral); Control de operacion muestra el despliegue como evento de la consola y el Home solo codigo, titulo y estado.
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
import { asistente, herramienta } from '../recolector/apoyo/transcripcion.mjs';
import '../recolector/apoyo/sin-rss.mjs';
import { crearDocFalso } from './doc-falso.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const HACE_DESPLIEGUE = 41;
const HACE_COMMIT = 13;
const VERSION_008 = '7f3a9c1d52be';
const SHA_009 = '2b8e4d6a90cf';
const CARPETA = { '008': '008-2026-INVERSIONES', '009': '009-2026-CEREBRO-IDC' };
const ROL = { '008': 'desarrollo_inv', '009': 'desarrollo_cerebro' };
const TEXTO_ETAPA_DE_SESION = /CONSTRUYE|PLAN\b|REVISI[OÓ]N/i;
const SIN_TEMPORIZADOR = () => () => {};
const t = (min) => AHORA - min * MINUTO_MS;

/** Las llamadas de una sesion activa que antes movian la etapa: planner, tdd-guide, git commit, un revisor y gh pr. */
const llamadasDeSesion = (id, proyecto) => [
  asistente(id, t(5), [herramienta('Agent', { subagent_type: 'planner' })]),
  asistente(id, t(4), [herramienta('Agent', { subagent_type: 'tdd-guide' })]),
  asistente(id, t(3), [herramienta('Bash', { command: 'git commit -m "cambio inventado"' })]),
  asistente(id, t(2), [herramienta('Agent', { subagent_type: 'code-reviewer' })]),
  asistente(id, t(1), [herramienta('Bash', { command: 'gh pr view 42 --comments' })]),
  asistente(id, t(1), [herramienta('Edit', { file_path: `/x/${CARPETA[proyecto]}/a.mjs` })]),
];

/** Corre el recolector real: la sesion activa siempre; el despliegue de 009 por la lista y el de 008 por la salud; el commit, si se pide. */
async function correr(d, proyecto, { conCommit }) {
  const id = `s-${proyecto}`;
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    sesionesLog: [`2027-01-15 09:00:00 ROL ${id} ${ROL[proyecto]}`],
    transcripciones: [{ id, edadMin: 1, lineas: llamadasDeSesion(id, proyecto) }],
    commitsCodigo: conCommit ? [{ archivos: { [`${CARPETA[proyecto]}/x.txt`]: 'x' }, ms: t(HACE_COMMIT), mensaje: 'cambio inventado' }] : [],
  });
  const base = dependenciasReales({ config: esc.config, validarFoto, git, registrar: () => {} });
  const evento009 = {
    tipo: 'DESPLIEGUE', ms: t(HACE_DESPLIEGUE), de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto: SHA_009, detalle: null,
  };
  const deps = {
    ...base,
    leerDespliegues: async () => ({ ok: true, valor: proyecto === '009' ? [evento009] : [] }),
    // el despliegue ACTIVO de 009 (la carpeta del plist del recolector) es el que da su etapa
    leerDespliegueActivo: async () => ({ ok: true, valor: proyecto === '009' ? { ms: t(HACE_DESPLIEGUE), producto: 'cerebro', sha12: SHA_009 } : null }),
    leerVersion008: async () => (proyecto === '008' ? { version: VERSION_008, desplegadoMs: t(HACE_DESPLIEGUE) } : null),
  };
  const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  return {
    foto: fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'),
    monitor: fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8'),
  };
}

/** Pinta las tres pantallas con lo que armo el recolector; devuelve lo escrito en cada una. */
function pintarTodo({ foto, monitor }, proyecto) {
  assert.equal(validarFoto(foto).ok, true);
  assert.equal(validarMonitor(monitor).ok, true);
  const vista = armarVista(JSON.parse(foto), AHORA + MINUTO_MS);
  assert.equal(vista.ok, true);
  const control = crearDocFalso();
  pintarVista(control.doc, vista);
  const leido = leerMonitor(monitor);
  assert.equal(leido.ok, true);
  const m = /** @type {any} */ (leido).monitor;
  const mapa = crearDocMonitor();
  pintarMonitor(mapa.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
  const panel = crearDocMonitor();
  pintarLateral(panel.doc, m, proyecto);
  return {
    control: control.escrituras.join('\n'),
    mapa: mapa.escrituras.join('\n'),
    lateral: panel.escrituras.join('\n'),
    home: JSON.stringify(resumenProyectos(m.proyectos)),
    fila: m.proyectos.find((p) => p.id === proyecto),
  };
}

for (const proyecto of ['009', '008']) {
  test(`[${proyecto}] con despliegue y sesion activa y SIN commit: las tres pantallas dicen DESPLIEGUE con su antiguedad y ninguna CONSTRUYE, PLAN ni REVISION`, async () => {
    await conTemporal(async (d) => {
      const salida = await correr(d, proyecto, { conCommit: false });
      const p = pintarTodo(salida, proyecto);
      assert.deepEqual(p.fila.etapa, { valor: 'DESPLIEGUE', origen: 'dato', haceMin: HACE_DESPLIEGUE });
      assert.notEqual(p.fila.ahora, null, 'la sesion sigue alimentando la linea «ahora»');
      assert.equal(p.fila.agentes, 1);
      assert.match(p.mapa, new RegExp(`DESPLIEGUE · hace ${HACE_DESPLIEGUE} min`), 'Mapa vivo, fila');
      assert.match(p.lateral, new RegExp(`DESPLIEGUE · hace ${HACE_DESPLIEGUE} min`), 'Mapa vivo, panel lateral');
      if (proyecto === '009') assert.match(p.control, new RegExp(`Despliegue ${SHA_009}`), 'Control de operacion: el despliegue como evento');
      for (const [pantalla, texto] of [['Control de operacion', p.control], ['Mapa vivo', p.mapa], ['panel lateral', p.lateral], ['Home', p.home]]) {
        assert.doesNotMatch(texto, TEXTO_ETAPA_DE_SESION, pantalla);
      }
      assert.doesNotMatch(p.mapa, /INTEGRA/, 'sin commit posterior no hay INTEGRA');
    });
  });

  test(`[${proyecto}] con un commit en main posterior al despliegue: las tres pantallas dicen INTEGRA con la antiguedad del commit`, async () => {
    await conTemporal(async (d) => {
      const salida = await correr(d, proyecto, { conCommit: true });
      const p = pintarTodo(salida, proyecto);
      assert.deepEqual(p.fila.etapa, { valor: 'INTEGRA', origen: 'dato', haceMin: HACE_COMMIT });
      assert.match(p.mapa, new RegExp(`INTEGRA · hace ${HACE_COMMIT} min`), 'Mapa vivo, fila');
      assert.match(p.lateral, new RegExp(`INTEGRA · hace ${HACE_COMMIT} min`), 'Mapa vivo, panel lateral');
      for (const [pantalla, texto] of [['Control de operacion', p.control], ['Mapa vivo', p.mapa], ['panel lateral', p.lateral], ['Home', p.home]]) {
        assert.doesNotMatch(texto, TEXTO_ETAPA_DE_SESION, pantalla);
      }
      assert.doesNotMatch(p.mapa, new RegExp(`DESPLIEGUE · hace ${HACE_DESPLIEGUE} min`), 'el despliegue ya no es la etapa');
    });
  });
}
