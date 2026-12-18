// Fuente de transcripciones del mapa del flujo (ESPEC v0.23): SESION_MSG unido una sola vez, INTEGRACION,
// roles deducidos, tareas programadas, topes y lineas corruptas. Todo inventado, en carpetas temporales:
// ninguna prueba lee el ~/.claude real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  estadoInicial, leerLinea, aplicarLineas, leerArchivos, contenidoDe,
} from '../../recolector/sesiones-incremental.mjs';
import { deducirRol } from '../../recolector/roles.mjs';
import { nodoDeTarea } from '../../recolector/tareas.mjs';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { leerFuentes } from '../../recolector/fuentes.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import {
  asistente, texto, herramienta, enviar, usuario, entranteCon, tareaProgramada, conNombre,
} from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const ROLES = new Map([['s-lider', 'lider'], ['s-fab', 'fabrica_cerebro']]);
const opc = { roles: ROLES, ahoraMs: AHORA };
const contenido = (lineas, extra = {}) => contenidoDe(aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA, ...extra }), opc);
const bash = (command) => herramienta('Bash', { command });

// ---------- SESION_MSG: enviado y recibido, una sola vez ----------

test('mensajes: el enviado y el recibido del mismo texto se unen una sola vez; la diferencia de hora es de 15 min o menos', () => {
  const c = contenido([
    asistente('s-lider', AHORA - 5 * MIN, [enviar('Fábrica Cerebro', 'Hola  equipo\nMUNDO')]),
    entranteCon('s-fab', AHORA - 5 * MIN + 4 * MIN, 'hola equipo mundo', { from: 'x', 'from-session': 's-lider', 'from-name': 'Líder de Fábrica' }),
    asistente('s-lider', AHORA - 40 * MIN, [enviar('Fábrica Cerebro', 'otro igual')]),
    entranteCon('s-fab', AHORA - 40 * MIN + 16 * MIN + 1000, 'otro igual', { 'from-name': 'Líder de Fábrica' }),
  ]);
  assert.equal(c.mensajes.length, 3, 'el primero se une (4 min), el segundo no (más de 15 min): sale enviado y recibido');
  const unido = c.mensajes.find((m) => m.ms === AHORA - 5 * MIN);
  assert.deepEqual([unido.de, unido.para, unido.para_nombre], ['lider', 'fabrica_cerebro', 'Fábrica Cerebro']);
});

test('mensajes: el texto se normaliza (espacios y mayusculas) y dos textos distintos no se unen', () => {
  const c = contenido([
    asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'Uno')]),
    entranteCon('s-fab', AHORA - 2 * MIN, 'Dos', { 'from-name': 'Líder de Fábrica' }),
  ]);
  assert.equal(c.mensajes.length, 2);
});

test('mensajes: de un envio, para es el rol del nombre (o null) y para_nombre el nombre visible; el evento no trae texto, ni cuerpo, ni resumen', () => {
  const c = contenido([
    asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'a')]),
    asistente('s-lider', AHORA - MIN, [herramienta('SendMessage', { to: 'agente-sin-rol', message: 'Primera linea\nsegunda linea' })]),
  ]);
  const [b, a] = c.mensajes;
  assert.deepEqual([a.para, a.para_nombre], ['fabrica_cerebro', 'Fábrica Cerebro']);
  assert.deepEqual([b.para, b.para_nombre], [null, 'agente-sin-rol']);
  for (const m of [a, b]) assert.deepEqual(Object.keys(m).sort(), ['de', 'ms', 'para', 'para_nombre', 'tipo']);
  assert.equal(JSON.stringify(c.mensajes).includes('Primera linea'), false);
  assert.equal(JSON.stringify(c.mensajes).includes('resumen inventado'), false);
});

test('mensajes: de un recibido solo, de sale del from-name y es null si solo viene from=; para es el rol de quien lo recibio', () => {
  const c = contenido([
    entranteCon('s-fab', AHORA - 2 * MIN, 'con nombre', { from: 'x', 'from-session': 's-lider', 'from-name': 'Líder de Fábrica' }),
    entranteCon('s-fab', AHORA - MIN, 'solo from', { from: 'canal-inventado-Q7' }),
  ]);
  const solo = c.mensajes.find((m) => m.de === null);
  assert.deepEqual([solo.de, solo.para, solo.para_nombre], [null, 'fabrica_cerebro', 'Fábrica Cerebro']);
  assert.equal(JSON.stringify(c.mensajes).includes('canal-inventado-Q7'), false, 'el valor de from= no llega a ninguna parte');
  const con = c.mensajes.find((m) => m.de === 'lider');
  assert.equal(con.para, 'fabrica_cerebro');
  assert.equal(c.mensajes.length, 2);
});

test('mensajes: los ids local_ de un mensaje no se cruzan con los ids de las transcripciones', () => {
  const c = contenido([entranteCon('s-fab', AHORA - MIN, 'hola', { from: 'local_abcdef', 'from-session': 'local_abcdef', 'from-name': 'Líder de Fábrica' })]);
  assert.equal(JSON.stringify(c).includes('local_abcdef'), false);
});

// ---------- INTEGRACION ----------

test('integracion: una llamada de una sesion con rol sale con su rol; sin rol queda fuera de los eventos pero cuenta en su nodo', () => {
  const c = contenido([
    asistente('s-lider', AHORA - 2 * MIN, [bash('gh pr view 42 --json title')]),
    asistente('s-otra', AHORA - MIN, [bash('ssh admin@host-inventado.example.invalid uptime')]),
  ]);
  assert.deepEqual(c.llamadas.map((l) => [l.de, l.para, l.herramienta, l.objetivo]), [
    [null, 'vps', 'ssh', 'host-inventado.example.invalid'], ['lider', 'github', 'gh pr view', '42'],
  ]);
  assert.deepEqual(Object.keys(c.integraciones).sort(), ['github', 'vps']);
  assert.deepEqual(c.integraciones.vps, { ms: AHORA - MIN, texto: 'ssh · host-inventado.example.invalid' });
  const eventos = eventosSesion({ llamadas: c.llamadas });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.de, e.para]), [['INTEGRACION', 'lider', 'github']]);
});

test('integracion: un argumento con forma de llave no sale en ningun evento ni en la ultima accion', () => {
  const falsa = ['gh', 'p_', 'FALSO', 'z'.repeat(30)].join('');
  const c = contenido([asistente('s-lider', AHORA - MIN, [bash(`gh pr view 7 --token=${falsa} -H "Authorization: Bearer ${falsa}"`)])]);
  const todo = JSON.stringify([c, eventosSesion({ llamadas: c.llamadas, acciones: c.acciones })]);
  assert.equal(todo.includes('FALSO'), false);
  assert.equal(c.acciones.lider.texto, 'gh pr view · 7');
});

test('integracion: el interruptor del detalle: con no el detalle es null y el comando no queda en el estado; con si lleva el comando completo', () => {
  const linea = asistente('s-lider', AHORA - MIN, [bash('gh pr view 7 --repo org/repo-inventado')]);
  const sin = aplicarLineas(estadoInicial(), [linea], { ahoraMs: AHORA, detalle: false });
  assert.equal(contenidoDe(sin, opc).llamadas[0].detalle, null);
  assert.equal(JSON.stringify(sin).includes('repo-inventado'), false, 'el comando completo no llega al estado');
  const con = aplicarLineas(estadoInicial(), [linea], { ahoraMs: AHORA, detalle: true });
  assert.equal(contenidoDe(con, opc).llamadas[0].detalle, 'gh pr view 7 --repo org/repo-inventado');
});

test('integracion: las llamadas de mas de 24 horas se descartan', () => {
  const c = contenido([asistente('s-lider', AHORA - 25 * 60 * MIN, [bash('gh pr list')]), asistente('s-lider', AHORA - MIN, [bash('gh pr list')])]);
  assert.equal(c.llamadas.length, 1);
});

// ---------- roles deducidos ----------

test('roles: la linea ROL manda; sin ella, se deduce del from-name con que anuncian a la sesion y no se marca deducido si hay ROL', () => {
  const lineas = [
    asistente('s-nueva', AHORA - MIN, [texto('trabajo')]),
    entranteCon('s-lider', AHORA - 2 * MIN, 'hola', { 'from-session': 's-nueva', 'from-name': 'Fábrica PI' }),
    asistente('s-lider', AHORA - MIN, [texto('con rol')]),
  ];
  const c = contenido(lineas);
  assert.equal(c.actividad.fabrica_pi, AHORA - MIN);
  assert.equal(c.deducidos.fabrica_pi, true);
  assert.equal(c.deducidos.lider, false);
});

test('roles: deducirRol usa los nombres y, si no, la carpeta del proyecto (inv-008, pi, cerebro); la gestion no basta', () => {
  assert.equal(deducirRol({ carpeta: '-x-GitHub-cerebro-productos', nombres: ['Fábrica Cerebro'] }), 'fabrica_cerebro');
  assert.equal(deducirRol({ carpeta: '-x-GitHub-cerebro-productos', nombres: [] }), 'desarrollo_cerebro');
  assert.equal(deducirRol({ carpeta: '-x-GitHub-inv-008-productos' }), 'desarrollo_inv');
  assert.equal(deducirRol({ carpeta: '-x-GitHub-pi-productos' }), 'desarrollo_pi');
  assert.equal(deducirRol({ carpeta: '-x-GitHub-piweb-sitio' }), null, 'piweb no es pi');
  assert.equal(deducirRol({ carpeta: '-x-GitHub-Gestion-de-proyectos' }), null);
  assert.equal(deducirRol({ carpeta: '-x-GitHub-Gestion-de-proyectos', nombres: ['Líder de Fábrica'] }), 'lider');
  assert.equal(deducirRol({ carpeta: '-otra-cosa', nombres: [null, 'Nombre cualquiera'] }), null);
  assert.equal(deducirRol({}), null);
});

test('roles: la carpeta del archivo y el titulo de la sesion alimentan la deduccion y se marcan deducidos', async () => {
  await conTemporal(async (d) => {
    const dir = path.join(d, '-x-GitHub-inv-008-productos');
    fs.mkdirSync(dir);
    const f = path.join(dir, 'a.jsonl');
    fs.writeFileSync(f, `${asistente('s-inv', AHORA - MIN, [texto('hago algo')])}\n`);
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [f], ahoraMs: AHORA });
    const c = contenidoDe(r.estado, { roles: new Map(), ahoraMs: AHORA });
    assert.deepEqual([c.actividad.desarrollo_inv, c.deducidos.desarrollo_inv], [AHORA - MIN, true]);
    const g = path.join(d, 'b.jsonl');
    fs.writeFileSync(g, `${conNombre('s-t', 'Fábrica Inv')}\n${asistente('s-t', AHORA - 2 * MIN, [texto('x')])}\n`);
    const r2 = await leerArchivos({ estado: r.estado, archivos: [g], ahoraMs: AHORA });
    assert.equal(contenidoDe(r2.estado, { roles: new Map(), ahoraMs: AHORA }).actividad.fabrica_inv, AHORA - 2 * MIN);
  });
});

// ---------- tareas programadas ----------

test('tareas: una transcripcion que empieza con <scheduled-task name=...> es una corrida: su nodo, su hora y su ultima accion; no es un rol', () => {
  const c = contenido([
    tareaProgramada('s-tarea', AHORA - 20 * MIN, 'parte-diario-fabrica'),
    asistente('s-tarea', AHORA - 10 * MIN, [herramienta('Write', { file_path: '/ruta/inventada/parte.md', content: 'secreto' })]),
    tareaProgramada('s-aud', AHORA - 9 * MIN, 'auditoria-software'),
    tareaProgramada('s-otra-tarea', AHORA - 8 * MIN, 'tarea-que-no-esta-en-la-tabla'),
  ]);
  assert.deepEqual(Object.keys(c.tareas).sort(), ['auditoria', 'parte_diario']);
  assert.equal(c.tareas.parte_diario.ms, AHORA - 10 * MIN);
  assert.deepEqual(c.tareas.parte_diario.accion, { ms: AHORA - 10 * MIN, texto: 'Write · /ruta/inventada/parte.md' });
  assert.deepEqual(c.actividad, {}, 'una corrida de tarea no cuenta como rol');
  assert.equal(nodoDeTarea('parte-diario-fabrica'), 'parte_diario');
  assert.equal(nodoDeTarea('auditoria-software'), 'auditoria');
  assert.equal(nodoDeTarea('otra'), null);
  assert.equal(nodoDeTarea('constructor'), null);
});

test('tareas: solo cuenta si la etiqueta abre el mensaje de usuario; en medio de un texto no', () => {
  assert.equal(leerLinea(usuario('s-x', AHORA, 'hola <scheduled-task name="parte-diario-fabrica">'), AHORA).tarea, null);
  assert.equal(leerLinea(usuario('s-x', AHORA, '<scheduled-task name="nombre con espacios">'), AHORA).tarea, null);
  assert.equal(leerLinea(usuario('s-x', AHORA, '<scheduled-task name="parte-diario-fabrica">'), AHORA).tarea, 'parte-diario-fabrica');
});

// ---------- lineas corruptas y topes ----------

test('lectura: una linea corrupta se descarta y la corrida sigue con las demas', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    fs.writeFileSync(f, ['{no es json', asistente('s-lider', AHORA - MIN, [texto('bien')]), '[1,2', '', '{"type":"assistant"}'].join('\n') + '\n');
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [f], ahoraMs: AHORA });
    assert.equal(r.fallidas, 0);
    assert.equal(r.estado.sesiones['s-lider'].accion.texto, 'bien');
  });
});

test('topes: una linea mayor que el tope se descarta; una linea normal despues se lee', () => {
  const enorme = asistente('s-lider', AHORA, [texto('x'.repeat(9 * 1024 * 1024))]);
  assert.equal(leerLinea(enorme, AHORA), null);
  assert.notEqual(leerLinea(asistente('s-lider', AHORA, [texto('x')]), AHORA), null);
});

test('topes: por corrida, los archivos que no caben quedan para la siguiente, con su desplazamiento intacto', async () => {
  await conTemporal(async (d) => {
    const archivos = ['a', 'b', 'c'].map((n) => {
      const f = path.join(d, `${n}.jsonl`);
      fs.writeFileSync(f, `${asistente(`s-${n}`, AHORA - MIN, [texto(`contenido ${n}`)])}\n`);
      return f;
    });
    const tam = fs.statSync(archivos[0]).size;
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos, ahoraMs: AHORA, maximoCorrida: tam });
    assert.equal(r1.pendientes, 2);
    assert.deepEqual(Object.keys(r1.estado.archivos), [archivos[0]]);
    const r2 = await leerArchivos({ estado: r1.estado, archivos, ahoraMs: AHORA, maximoCorrida: tam });
    assert.equal(r2.pendientes, 1, 'el primero ya no tiene bytes nuevos: se leen otros dos y queda uno');
    assert.equal(Object.keys(r2.estado.archivos).length, 3 - r2.pendientes);
  });
});

// ---------- la fuente: solo los archivos tocados en 24 h ----------

test('fuente: solo se leen los archivos tocados en las ultimas 24 h, el interruptor llega a las llamadas y el estado se poda', async () => {
  await conTemporal(async (d) => {
    const git = crearGit({ entorno: entorno(AHORA) });
    const esc = await montarEscenario(d, {
      ahoraMs: AHORA,
      sesionesLog: ['2026-12-17 09:00:00 ROL s-lider lider'],
      transcripciones: [
        { id: 'reciente', lineas: [asistente('s-lider', AHORA - MIN, [bash('gh pr view 9 --repo o/r')])], edadMin: 1 },
        { id: 'viejo', lineas: [asistente('s-lider', AHORA - 30 * 60 * MIN, [texto('muy viejo')])], edadMin: 30 * 60 },
      ],
    });
    const deps = dependenciasReales({ config: esc.config, validarFoto, git });
    const r = await leerFuentes({ config: { ...esc.config, integracionDetalle: true }, deps, ahoraMs: AHORA });
    assert.equal(r.ok, true);
    const archivos = Object.keys(r.valor.sesiones.estado.archivos).map((a) => path.basename(a));
    assert.deepEqual(archivos, ['reciente.jsonl']);
    assert.equal(r.valor.sesiones.llamadas[0].detalle, 'gh pr view 9 --repo o/r');
    const sin = await leerFuentes({ config: { ...esc.config, integracionDetalle: false }, deps: dependenciasReales({ config: esc.config, validarFoto, git }), ahoraMs: AHORA });
    assert.equal(sin.valor.sesiones.llamadas[0].detalle, null);
  });
});
