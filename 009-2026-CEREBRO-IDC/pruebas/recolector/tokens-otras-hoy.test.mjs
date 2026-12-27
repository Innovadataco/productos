// `tokens.por_rol.otras_hoy` (contrato monitor-4 v0.7): lo de `otras` de HOY partido en tareas programadas y sin rol, solo conteos. Datos inventados.
// Mutantes que ponen estas pruebas en rojo (probados en una copia):
//  - `<scheduled-task` fuera de `MARCAS_INDICIO` del lector: fallan las del lector y las de producto;
//  - `anotarIndicios` que guarde `l.id` en vez de la conversacion del archivo, o el nombre de la tarea: fallan «conversacion del archivo» y «nombre»;
//  - `armarOtrasHoy` que no corte en la hora de la corrida o cuente las conversaciones con otro rol: fallan las puras;
//  - `esTarea` sin pasar de `cifras` a `instantanea`: fallan las de producto (todo cae en sin_rol).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearAgregado, leerUso } from '../../recolector/tokens-agregado.mjs';
import { crearLector } from '../../recolector/tokens-lector.mjs';
import { crearEsTarea } from '../../recolector/tokens-comun.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA as AHORA_ESC } from './apoyo/escenario.mjs';
import { instante, linea, lineaTitulo, montar } from './apoyo/transcripciones-tokens.mjs';
import { tareaProgramada, usuario } from './apoyo/transcripcion.mjs';
import { SIN_RSS } from './apoyo/sin-rss.mjs';

const NOMBRE_TAREA = 'tarea-inventada-nocturna';
const NOMBRE_OTRA = 'otra-tarea-inventada';
const DIEZ = instante(17, 10, 30);
const AHORA = instante(17, 10, 45);
const SIN_CONTEXTO = { roles: new Map(), estado: { sesiones: {}, nombres: {} } };
const suma = (xs) => xs.reduce((a, b) => a + b, 0);

// ---------- el lector: indicios.tareas ----------

/** Lee `raiz` con un lector nuevo y devuelve sus indicios. */
async function indiciosDe(raiz) {
  const agregado = crearAgregado({ anio: 2026, mes: 12 });
  const lector = crearLector({ proyectos: raiz, agregado, rss: SIN_RSS });
  await lector.avanzar({ ahoraMs: AHORA });
  return lector.indicios;
}
const consumo = (sesion, uso, ms = DIEZ, id = sesion) => linea({ ms, id: `msg_${id}`, req: `req_${id}`, sesion, uso });

test('lector: una conversacion con un mensaje de usuario que empieza con <scheduled-task …> queda en indicios.tareas; las demas no', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { conv: 'conv-tarea', lineas: [tareaProgramada('conv-tarea', DIEZ - MINUTO_MS, NOMBRE_TAREA), consumo('conv-tarea', [1, 0, 0, 0])] },
      { conv: 'conv-normal', lineas: [usuario('conv-normal', DIEZ - MINUTO_MS, 'hola inventado'), consumo('conv-normal', [1, 0, 0, 0])] },
      { conv: 'conv-titulo', lineas: [lineaTitulo('conv-titulo', 'Un titulo'), consumo('conv-titulo', [1, 0, 0, 0])] },
    ], AHORA);
    const ind = await indiciosDe(raiz);
    assert.ok(ind.tareas instanceof Set);
    assert.deepEqual([...ind.tareas], ['conv-tarea']);
  });
});

test('lector (AGENTS v2.30): la etiqueta cuenta en CUALQUIER mensaje de usuario, no solo en el primero; en medio del texto o en otro rol no cuenta', async () => {
  await conTemporal(async (raiz) => {
    const enMedio = usuario('conv-medio', DIEZ - MINUTO_MS, 'hola <scheduled-task name="x"> no es una etiqueta de apertura');
    montar(raiz, [
      { conv: 'conv-segundo', lineas: [usuario('conv-segundo', DIEZ - 2 * MINUTO_MS, 'hola inventado'), tareaProgramada('conv-segundo', DIEZ - MINUTO_MS, NOMBRE_TAREA), consumo('conv-segundo', [1, 0, 0, 0])] },
      { conv: 'conv-medio', lineas: [enMedio, consumo('conv-medio', [1, 0, 0, 0])] },
    ], AHORA);
    assert.deepEqual([...(await indiciosDe(raiz)).tareas], ['conv-segundo']);
  });
});

test('lector: guarda la conversacion DEL ARCHIVO (la de un subagente es la de su madre) y nunca el nombre de la tarea', async () => {
  await conTemporal(async (raiz) => {
    // el archivo se llama `conv-madre`, pero la linea trae otro sessionId: manda el archivo (igual que agregado.sumar)
    montar(raiz, [{ conv: 'conv-madre', lineas: [tareaProgramada('otro-id-de-linea', DIEZ - MINUTO_MS, NOMBRE_TAREA), consumo('conv-madre', [1, 0, 0, 0])] }], AHORA);
    const ind = await indiciosDe(raiz);
    assert.deepEqual([...ind.tareas], ['conv-madre']);
    for (const valor of ind.tareas) assert.equal(valor.includes(NOMBRE_TAREA), false);
    for (const mapa of [ind.titulos, ind.nombres, ind.carpetas]) assert.equal([...mapa.values()].includes(NOMBRE_TAREA), false, 'el nombre de la tarea no se guarda en ningun indicio');
  });
});

test('lector: la linea de tarea de un subagente no marca a su madre (los subagentes no abren tareas)', async () => {
  await conTemporal(async (raiz) => {
    const delSubagente = JSON.stringify({ ...JSON.parse(tareaProgramada('conv-madre', DIEZ - MINUTO_MS, NOMBRE_TAREA)), isSidechain: true });
    montar(raiz, [{ conv: 'conv-madre', lineas: [usuario('conv-madre', DIEZ - MINUTO_MS, 'hola'), consumo('conv-madre', [1, 0, 0, 0])], sub: { agente: [delSubagente, consumo('conv-madre', [2, 0, 0, 0], DIEZ, 'sub')] } }], AHORA);
    const ind = await indiciosDe(raiz);
    assert.equal(ind.tareas.size, 0);
  });
});

test('crearEsTarea: da (conv) => verdadero solo para las de indicios.tareas, y falso sin indicios', () => {
  const esTarea = crearEsTarea({ tareas: new Set(['a']) });
  assert.equal(esTarea('a'), true);
  assert.equal(esTarea('b'), false);
  assert.equal(esTarea(''), false);
});

// ---------- lo puro: instantanea -> por_rol.otras_hoy ----------

/** Un agregado de diciembre de 2026 con respuestas `[conv, ms, uso]` y la instantanea de las 10:45 del 17 (rol y tareas dados). */
function instantanea(respuestas, { rolDe = () => 'otras', esTarea } = {}) {
  const agregado = crearAgregado({ anio: 2026, mes: 12 });
  respuestas.forEach(([conv, ms, uso], i) => {
    const l = leerUso(linea({ ms, id: `m${i}`, req: `r${i}`, uso }));
    agregado.sumar(l, AHORA + 10 * MINUTO_MS, conv);
  });
  return agregado.instantanea(AHORA, { rolDe, ...(esTarea === undefined ? {} : { esTarea }) });
}
const HOY_10 = DIEZ;
const AYER = instante(16, 10, 30);
const SIGUIENTE_HORA = instante(17, 11, 1);

test('otras_hoy: cuenta conversaciones y tokens (los 4 tipos) de las de otras, partidas en tareas programadas y sin rol', () => {
  const t = instantanea([
    ['tarea-1', HOY_10, [1, 2, 3, 4]], ['tarea-1', HOY_10 + MINUTO_MS, [10, 0, 0, 0]],
    ['tarea-2', HOY_10, [0, 0, 0, 5]],
    ['suelta-1', HOY_10, [7, 0, 0, 0]],
  ], { esTarea: (c) => c.startsWith('tarea-') });
  assert.deepEqual(JSON.parse(JSON.stringify(t.por_rol.otras_hoy)), {
    tareas_programadas: { conversaciones: 2, tokens: 10 + 10 + 5 },
    sin_rol: { conversaciones: 1, tokens: 7 },
  });
});

test('otras_hoy: la suma de las dos partes es la de los 4 tipos de otras en el ultimo dia de dias (y en ceros si otras no tuvo hoy)', () => {
  const t = instantanea([['tarea-1', HOY_10, [1, 2, 3, 4]], ['suelta-1', HOY_10, [7, 0, 0, 1]]], { esTarea: (c) => c.startsWith('tarea-') });
  const { tareas_programadas: a, sin_rol: b } = t.por_rol.otras_hoy;
  assert.equal(a.tokens + b.tokens, suma(t.por_rol.dias[59].roles.otras));
  const vacio = instantanea([['c', HOY_10, [4, 0, 0, 0]]], { rolDe: () => 'lider' });
  assert.deepEqual(JSON.parse(JSON.stringify(vacio.por_rol.otras_hoy)), { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 0, tokens: 0 } });
  assert.equal(vacio.por_rol.dias[59].roles.otras, undefined);
});

test('otras_hoy: solo las conversaciones cuyo rol resuelto es otras (las de un rol de la lista, aunque sean tareas, no cuentan)', () => {
  const t = instantanea([['tarea-rol', HOY_10, [9, 0, 0, 0]], ['tarea-otras', HOY_10, [3, 0, 0, 0]], ['suelta-rol', HOY_10, [8, 0, 0, 0]]], {
    rolDe: (c) => (c.endsWith('-rol') ? 'lider' : 'otras'), esTarea: (c) => c.startsWith('tarea-'),
  });
  assert.deepEqual(JSON.parse(JSON.stringify(t.por_rol.otras_hoy)), { tareas_programadas: { conversaciones: 1, tokens: 3 }, sin_rol: { conversaciones: 0, tokens: 0 } });
});

test('otras_hoy: solo el dia en curso y hasta la hora de la corrida (ayer y la hora siguiente no cuentan)', () => {
  const t = instantanea([['ayer', AYER, [100, 0, 0, 0]], ['proxima-hora', SIGUIENTE_HORA, [200, 0, 0, 0]], ['hoy', HOY_10, [1, 0, 0, 0]], ['ayer-y-hoy', AYER, [300, 0, 0, 0]], ['ayer-y-hoy', HOY_10, [2, 0, 0, 0]]]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.por_rol.otras_hoy)), { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 2, tokens: 3 } });
});

test('otras_hoy: sin esTarea (por omision) todo cae en sin_rol; una conversacion cuenta una vez aunque tenga varias horas hoy', () => {
  const t = instantanea([['c1', HOY_10, [1, 0, 0, 0]], ['c1', instante(17, 9), [2, 0, 0, 0]], ['c2', HOY_10, [4, 0, 0, 0]]]);
  assert.deepEqual(JSON.parse(JSON.stringify(t.por_rol.otras_hoy)), { tareas_programadas: { conversaciones: 0, tokens: 0 }, sin_rol: { conversaciones: 2, tokens: 7 } });
});

test('otras_hoy: son enteros >= 0 y solo trae las claves del contrato (nada de nombres ni ids)', () => {
  const t = instantanea([['tarea-1', HOY_10, [1, 0, 0, 0]], ['x', HOY_10, [2, 0, 0, 0]]], { esTarea: (c) => c.startsWith('tarea-') });
  const o = t.por_rol.otras_hoy;
  assert.deepEqual(Object.keys(o), ['tareas_programadas', 'sin_rol']);
  for (const g of [o.tareas_programadas, o.sin_rol]) {
    assert.deepEqual(Object.keys(g), ['conversaciones', 'tokens']);
    for (const v of Object.values(g)) assert.ok(Number.isSafeInteger(v) && v >= 0);
  }
  const texto = JSON.stringify(t);
  for (const ajeno of ['tarea-1']) assert.equal(texto.includes(ajeno), false, ajeno);
});

// ---------- el contador real: desde transcripciones inventadas ----------

const NUEVE = instante(17, 9);
const conv = (sesion, uso, ms = NUEVE, id = sesion) => linea({ ms, id: `msg_${id}`, req: `req_${id}`, sesion, uso });
const escenarioTokens = (raiz) => montar(raiz, [
  { conv: 'conv-t1', lineas: [tareaProgramada('conv-t1', NUEVE - MINUTO_MS, NOMBRE_TAREA), conv('conv-t1', [10, 1, 2, 3])] },
  { conv: 'conv-t2', lineas: [tareaProgramada('conv-t2', NUEVE - MINUTO_MS, NOMBRE_OTRA), conv('conv-t2', [4, 0, 0, 0]), conv('conv-t2', [0, 0, 0, 6], DIEZ, 't2b')] },
  { conv: 'conv-suelta', lineas: [usuario('conv-suelta', NUEVE - MINUTO_MS, 'hola inventado'), conv('conv-suelta', [5, 5, 0, 0])] },
  { conv: 'conv-eliminar', lineas: [lineaTitulo('conv-eliminar', 'ELIMINAR · CEO IDC (hasta 23-12)'), conv('conv-eliminar', [50, 0, 0, 0])] },
  { conv: 'conv-ayer', lineas: [tareaProgramada('conv-ayer', AYER, NOMBRE_TAREA), conv('conv-ayer', [900, 0, 0, 0], AYER)] },
], AHORA);

test('contador: tokens.por_rol.otras_hoy sale de las tareas programadas y de las conversaciones sin rol; «ELIMINAR · CEO IDC» va a ceo_idc, no a otras', async () => {
  await conTemporal(async (raiz) => {
    escenarioTokens(raiz);
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(AHORA, SIN_CONTEXTO);
    contador.detener();
    assert.deepEqual(JSON.parse(JSON.stringify(t.por_rol.otras_hoy)), {
      tareas_programadas: { conversaciones: 2, tokens: 16 + 10 },
      sin_rol: { conversaciones: 1, tokens: 10 },
    });
    assert.deepEqual(t.por_rol.dias[59].roles.otras, [10 + 4 + 5, 1 + 5, 2, 3 + 6], 'otras de hoy = las dos tareas y la suelta (la de ayer no)');
    assert.equal(t.por_rol.otras_hoy.tareas_programadas.tokens + t.por_rol.otras_hoy.sin_rol.tokens, suma(t.por_rol.dias[59].roles.otras));
    assert.deepEqual(t.por_rol.dias[59].roles.ceo_idc, [50, 0, 0, 0]);
    for (const ajeno of [NOMBRE_TAREA, NOMBRE_OTRA, 'conv-t1', 'conv-suelta']) assert.equal(JSON.stringify(t).includes(ajeno), false, ajeno);
  });
});

// ---------- el monitor.json del recolector real ----------

const git = crearGit({ entorno: entorno(AHORA_ESC) });
const SIN_DESPLIEGUES = async () => ({ ok: true, valor: [] });
const PASO_ESQUEMA = 2;
const haceMin = (n) => AHORA_ESC - n * MINUTO_MS;
const salida = (sesion, minutos, n, id) => linea({ ms: haceMin(minutos), id: `msg_${sesion}_${id}`, req: `req_${sesion}_${id}`, sesion, uso: [n, 0, 0, 0] });

/** El recolector real sobre fuentes inventadas: una tarea programada, una conversacion sin rol y otra titulada «ELIMINAR · CEO IDC». */
async function monitorReal(d) {
  const esc = await montarEscenario(d, { ahoraMs: AHORA_ESC });
  montar(esc.config.proyectos, [
    { conv: 'conv-tarea', lineas: [tareaProgramada('conv-tarea', haceMin(8), NOMBRE_TAREA), salida('conv-tarea', 6, 30, 1), salida('conv-tarea', 5, 12, 2)] },
    { conv: 'conv-suelta', lineas: [usuario('conv-suelta', haceMin(8), 'hola inventado'), salida('conv-suelta', 4, 7, 1)] },
    { conv: 'conv-eliminar', lineas: [lineaTitulo('conv-eliminar', 'ELIMINAR · CEO IDC (hasta 23-12)'), salida('conv-eliminar', 3, 100, 1)] },
  ], AHORA_ESC);
  const avisos = [];
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: esc.config.proyectos, reloj: () => AHORA_ESC, registrar: () => {} });
  await contador.esperarPrimeraPasada();
  const deps = { ...dependenciasReales({ config: esc.config, validarFoto, git, registrar: (l) => avisos.push(l), leerTokens: (ms, ctx) => contador.leer(ms, ctx) }), leerDespliegues: SIN_DESPLIEGUES };
  const r = await recolectar({ config: esc.config, ahoraMs: AHORA_ESC, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const texto = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  return { esc, deps, avisos, texto, monitor: JSON.parse(texto), cerrar: () => contador.detener() };
}

test('producto: el monitor.json del recolector real trae otras_hoy con los conteos de la tarea y de la suelta, cuadra con otras de hoy y la compuerta lo acepta', async () => {
  await conTemporal(async (d) => {
    const { texto, monitor, avisos, cerrar } = await monitorReal(d);
    cerrar();
    assert.deepEqual(avisos, []);
    const p = monitor.tokens.por_rol;
    assert.deepEqual(p.otras_hoy, { tareas_programadas: { conversaciones: 1, tokens: 42 }, sin_rol: { conversaciones: 1, tokens: 7 } });
    const ultimo = p.dias[59].roles;
    assert.deepEqual(ultimo.otras, [49, 0, 0, 0]);
    assert.equal(p.otras_hoy.tareas_programadas.tokens + p.otras_hoy.sin_rol.tokens, ultimo.otras.reduce((a, b) => a + b, 0));
    assert.deepEqual(ultimo.ceo_idc, [100, 0, 0, 0], 'la titulada «ELIMINAR · CEO IDC» cuenta para ceo_idc');
    const v = validarMonitor(texto);
    assert.equal(v.ok, true, v.codigo);
    for (const ajeno of [NOMBRE_TAREA, 'conv-tarea', 'conv-suelta', 'ELIMINAR']) assert.equal(texto.includes(ajeno), false, ajeno);
  });
});

test('compuerta: un otras_hoy alterado (suma que no cuadra) se rechaza en el paso del esquema y no se entrega', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, monitor, avisos, cerrar } = await monitorReal(d);
    cerrar();
    const entrega = path.join(esc.rutas.entrega, 'monitor.json');
    fs.rmSync(entrega);
    const aMano = structuredClone(monitor.tokens);
    aMano.por_rol.otras_hoy.sin_rol.tokens += 1;
    const r = await recolectar({ config: esc.config, ahoraMs: AHORA_ESC, deps: { ...deps, leerTokens: async () => aMano } });
    assert.equal(r.ok, true, 'la foto no se toca');
    assert.deepEqual(avisos, [`aviso: monitor no entregado · paso ${PASO_ESQUEMA} · ESQUEMA`]);
    assert.equal(fs.existsSync(entrega), false);
    assert.equal(validarMonitor(JSON.stringify({ ...monitor, tokens: aMano })).ok, false);
    const conNombre = structuredClone(monitor.tokens);
    conNombre.por_rol.otras_hoy.tareas_programadas[NOMBRE_TAREA] = 1;
    assert.equal(validarMonitor(JSON.stringify({ ...monitor, tokens: conNombre })).codigo, 'CAMPO', 'una clave con el nombre de una tarea no entra');
  });
});
