// @ts-check
/**
 * Las tres pantallas con una foto y un monitor REALES: los arma el recolector (fuentes inventadas) y los recorren
 * Control de operación (armarVista/pintarVista), Mapa vivo (leerMonitor/pintarMonitor/pintarLateral) y Home
 * (resumenProyectos). Ninguna rechaza lo que el recolector publica ni pinta «null» o «undefined».
 * Casos: ítem de BANDEJA con una fecha que no es fecha, SESION_MSG sin rol, área CGR sin título, tarea programada
 * con nombre hostil y cron null, herramienta «otra».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { derivarProgramadas } from '../../recolector/monitor-programadas.mjs';
import { leerDetalle } from '../../recolector/integraciones.mjs';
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
import { asistente, herramienta, texto, enviar } from '../recolector/apoyo/transcripcion.mjs';
import '../recolector/apoyo/sin-rss.mjs';
import { crearDocFalso } from './doc-falso.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const RUTA_009 = '/x/009-2026-CEREBRO-IDC/recolector/a.mjs';
const TRES_MINUTOS = 3;
const FECHA_HOSTIL = 'parte';
const NOMBRE_HOSTIL = '<img src=x onerror=alert(1)> tarea "rara"';
const BANDEJA = `# BANDEJA\n\n- [ ] **Para Líder de Fábrica · ${FECHA_HOSTIL}** titulo inventado\n  cuerpo inventado\n`
  + '- [ ] **De CEO IDC para Líder de Fábrica · 15-01 09:30** otro titulo inventado\n';
const TABLERO = '| Area | Iniciativa | Estado | Proximo hito | Fecha | Bloqueo | Ficha |\n|---|---|---|---|---|---|---|\n'
  + '| IDC | Negocio inventado | En curso | x | 10-ene | - | - |\n| CGR | Estudio inventado uno | En curso | x | 10-ene | - | - |\n'
  + '| CGR | Estudio inventado dos | En curso | x | 11-ene | - | - |\n| INV | Ahorro inventado | En curso | x | 12-ene | - | - |\n';
const SIN_DESPLIEGUES = () => async () => ({ ok: true, valor: [] });
const SIN_TEMPORIZADOR = () => () => {};
const MALO = /\bnull\b|\bundefined\b/;

/** Corre el recolector real sobre fuentes inventadas; devuelve foto.json y monitor.json entregados. */
async function correr(d) {
  const t = (min) => AHORA - min * MINUTO_MS;
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    historial: [{ texto: BANDEJA, ms: t(TRES_MINUTOS * TRES_MINUTOS) }],
    sesionesLog: ['2027-01-15 09:00:00 ROL s-dev desarrollo_cerebro'],
    transcripciones: [{
      id: 's-dev', edadMin: 1, lineas: [
        asistente('s-dev', t(TRES_MINUTOS + 2), [texto('frase inventada de la sesion')]),
        asistente('s-dev', t(TRES_MINUTOS + 1), [herramienta('Bash', { command: 'gh pr view 42 --comments' })]),
        asistente('s-dev', t(TRES_MINUTOS), [herramienta('herramienta_inventada_rara', { file_path: RUTA_009 })]),
        asistente('s-dev', t(2), [enviar('Nombre Libre Sin Rol', 'mensaje inventado')]),
        asistente('s-dev', t(1), [herramienta('Edit', { file_path: RUTA_009 })]),
      ],
    }],
  });
  const tablero = path.join(d, 'TABLERO.md');
  fs.writeFileSync(tablero, TABLERO);
  const config = { ...esc.config, tablero, integracionDetalle: leerDetalle('si') };
  const base = dependenciasReales({ config, validarFoto, git, registrar: () => {} });
  const r = await recolectar({ config, ahoraMs: AHORA, deps: { ...base, leerDespliegues: SIN_DESPLIEGUES() } });
  assert.equal(r.ok, true, JSON.stringify(r));
  return {
    foto: fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8'),
    monitor: JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8')),
  };
}

/** El monitor real con tareas programadas derivadas por el recolector de una tarea hostil con cron null. */
function conProgramadas(monitor) {
  const app = [
    { displayName: NOMBRE_HOSTIL, cronExpression: null, enabled: true, lastRunAt: null },
    { displayName: 'auditoria', cronExpression: 'no es un cron', enabled: false, lastRunAt: null },
  ];
  const programadas = derivarProgramadas({ app, launchd: { filas: [], estados: null } }, AHORA);
  return { ...monitor, programadas };
}

test('las tres pantallas aceptan la foto y el monitor que arma el recolector y no pintan «null» ni «undefined»', async () => {
  await conTemporal(async (d) => {
    const { foto, monitor } = await correr(d);
    const textoMonitor = JSON.stringify(conProgramadas(monitor));
    assert.equal(validarFoto(foto).ok, true);
    assert.equal(validarMonitor(textoMonitor).ok, true);
    const ahoraPagina = AHORA + MINUTO_MS;

    // 1 · Control de operación
    const vista = armarVista(JSON.parse(foto), ahoraPagina);
    assert.equal(vista.ok, true, 'Control de operación no rechaza la foto del recolector');
    const falso = crearDocFalso();
    pintarVista(falso.doc, vista);
    assert.doesNotMatch(falso.escrituras.join('\n'), MALO);
    assert.ok(vista.bandeja.some((b) => b.cabecera.startsWith('Para Líder de Fábrica')), 'el ítem con fecha rara se pinta como de → para');
    assert.ok(vista.consola.filas.some((f) => /→ Sesión sin rol$/.test(f.frase)), 'el mensaje sin rol dice «Sesión sin rol»');

    // 2 · Mapa vivo
    const leido = leerMonitor(textoMonitor);
    assert.equal(leido.ok, true, 'el Mapa vivo no rechaza el monitor del recolector');
    const m = /** @type {any} */ (leido).monitor;
    const d2 = crearDocMonitor();
    pintarMonitor(d2.doc, m, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
    pintarLateral(d2.doc, m, null);
    assert.doesNotMatch(d2.escrituras.join('\n'), MALO);
    assert.equal(d2.escrituras.join('\n').includes('onerror'), false);
    assert.deepEqual(m.proyectos.filter((p) => p.area === 'CGR').map((p) => p.titulo), ['CGR · 1', 'CGR · 2']);

    // 3 · Home
    const resumen = resumenProyectos(m.proyectos);
    assert.notEqual(resumen, null);
    assert.doesNotMatch(JSON.stringify(resumen), MALO);
  });
});

test('Mapa vivo: una tarea programada con nombre hostil y cron null no rechaza el monitor y no se pinta como «null»', async () => {
  await conTemporal(async (d) => {
    const { monitor } = await correr(d);
    const conTareas = conProgramadas(monitor);
    const leido = leerMonitor(JSON.stringify(conTareas));
    assert.equal(leido.ok, true);
    const d2 = crearDocMonitor();
    pintarMonitor(d2.doc, /** @type {any} */ (leido).monitor, { filtro: null, cambios: [], programar: SIN_TEMPORIZADOR });
    assert.doesNotMatch(d2.escrituras.join('\n'), MALO);
  });
});
