// Tokens por rol (monitor-4): el rol de cada conversación, los agregados por rol y lo que NO sale de la memoria. Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { generada } from '../../recolector/tiempo.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { AHORA, instante, linea, lineaTitulo, lineaEntrante, montar } from './apoyo/transcripciones-tokens.mjs';

const MONITOR = JSON.parse(fs.readFileSync(new URL('../esquema/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8'));
const NUEVE = instante(17, 9);
const SIN_CONTEXTO = { roles: new Map(), estado: { sesiones: {}, nombres: {} } };

/** Lee los tokens de `raiz` con un contador nuevo y el contexto del residente (líneas ROL y estado de sesiones). */
async function leerTokens(raiz, ctx = SIN_CONTEXTO, extra = {}) {
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, ...extra });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(AHORA, ctx);
  contador.detener();
  return t;
}
const rolesDeLaHora = (t, hora) => t.por_rol.hoy_por_hora[hora];
const conv = (sesion, uso, extra = {}) => linea({ ms: NUEVE, id: `msg_${sesion}`, req: `req_${sesion}`, sesion, uso, ...extra });

test('rol por la línea ROL de sesiones.log: manda sobre el título, el from-name y la carpeta', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [{ carpeta: '-ficticio-cerebro', conv: 'conv-rol', lineas: [lineaTitulo('conv-rol', 'Desarrollo PI'), conv('conv-rol', [10, 1, 2, 3])] }]);
    const ctx = { roles: new Map([['conv-rol', 'fabrica_pi']]), estado: { sesiones: {}, nombres: {} } };
    const t = await leerTokens(raiz, ctx);
    assert.deepEqual(rolesDeLaHora(t, 9), { fabrica_pi: [10, 1, 2, 3] });
    assert.deepEqual(t.por_rol.dias[59].roles, { fabrica_pi: [10, 1, 2, 3] });
  });
});

test('rol por el from-name con que otra conversación anuncia a esta (mensaje recibido), antes que el título y la carpeta', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { carpeta: '-ficticio-cerebro', conv: 'conv-b', lineas: [lineaTitulo('conv-b', 'Desarrollo PI'), conv('conv-b', [5, 0, 0, 0])] },
      { conv: 'conv-c', lineas: [lineaEntrante({ ms: NUEVE, sesion: 'conv-c', deNombre: 'Líder de Fábrica', deSesion: 'conv-b' })] },
    ]);
    const t = await leerTokens(raiz);
    assert.deepEqual(rolesDeLaHora(t, 9), { lider: [5, 0, 0, 0] });
  });
});

test('rol por el título de la conversación (leído solo en memoria): no aparece en la salida', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [{ conv: 'conv-titulo', lineas: [lineaTitulo('conv-titulo', 'Desarrollo PI'), conv('conv-titulo', [7, 0, 0, 0])] }]);
    const antes = fs.readdirSync(raiz, { recursive: true }).sort();
    const t = await leerTokens(raiz);
    assert.deepEqual(rolesDeLaHora(t, 9), { desarrollo_pi: [7, 0, 0, 0] });
    const texto = JSON.stringify(t);
    for (const ajeno of ['Desarrollo PI', 'conv-titulo', 'proyecto-inventado-uno', raiz]) assert.equal(texto.includes(ajeno), false, ajeno);
    assert.deepEqual(fs.readdirSync(raiz, { recursive: true }).sort(), antes, 'nada se escribió en disco');
  });
});

test('rol por la carpeta del proyecto cuando nada más lo dice, y «otras» cuando tampoco', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { carpeta: '-ficticio-GitHub-cerebro-productos', conv: 'conv-carpeta', lineas: [conv('conv-carpeta', [3, 0, 0, 0])] },
      { carpeta: 'proyecto-sin-pista', conv: 'conv-otra', lineas: [conv('conv-otra', [4, 0, 0, 0])] },
    ]);
    const t = await leerTokens(raiz);
    assert.deepEqual(rolesDeLaHora(t, 9), { desarrollo_cerebro: [3, 0, 0, 0], otras: [4, 0, 0, 0] });
  });
});

test('el rol sale también del estado de sesiones del residente (título y nombre de las últimas 24 h)', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [{ conv: 'conv-estado', lineas: [conv('conv-estado', [6, 0, 0, 0])] }]);
    const ctx = { roles: new Map(), estado: { sesiones: {}, nombres: { 'conv-estado': 'Fábrica Inv' } } };
    assert.deepEqual(rolesDeLaHora(await leerTokens(raiz, ctx), 9), { fabrica_inv: [6, 0, 0, 0] });
  });
});

test('un subagente suma a la conversación madre y la herencia de su rol; una tarea programada suma por su propia conversación', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { conv: 'conv-madre', lineas: [conv('conv-madre', [10, 0, 0, 0])], sub: { 'agent-a': [linea({ ms: NUEVE, id: 'msg_sub', req: 'req_sub', sesion: 'conv-madre', uso: [0, 20, 0, 0], extra: { isSidechain: true } })] } },
      { conv: 'conv-tarea', lineas: [conv('conv-tarea', [0, 0, 0, 9])] },
    ]);
    const ctx = { roles: new Map([['conv-madre', 'lider'], ['conv-tarea', 'ceo_idc']]), estado: { sesiones: {}, nombres: {} } };
    const t = await leerTokens(raiz, ctx);
    assert.deepEqual(rolesDeLaHora(t, 9), { lider: [10, 20, 0, 0], ceo_idc: [0, 0, 0, 9] });
  });
});

test('los 4 tipos van en orden (salida, entrada, caché escrita, caché leída) y un rol en cero no va', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { conv: 'conv-uno', lineas: [conv('conv-uno', [1, 2, 3, 4])] },
      { conv: 'conv-cero', lineas: [conv('conv-cero', [0, 0, 0, 0])] },
    ]);
    const ctx = { roles: new Map([['conv-uno', 'lider'], ['conv-cero', 'fabrica_pi']]), estado: { sesiones: {}, nombres: {} } };
    const t = await leerTokens(raiz, ctx);
    assert.deepEqual(rolesDeLaHora(t, 9), { lider: [1, 2, 3, 4] });
    assert.deepEqual(t.por_rol.ahora, {}, 'nada reciente: ningún rol en «ahora»');
    assert.equal('fabrica_pi' in t.por_rol.dias[59].roles, false);
  });
});

/** Un reparto con varios roles, horas y un minuto reciente para «Ahora». */
async function repartoVariado(raiz) {
  const hora = (h, min = 0) => instante(17, h, min);
  montar(raiz, [
    { conv: 'conv-l', lineas: [linea({ ms: hora(2), id: 'a1', sesion: 'conv-l', uso: [11, 2, 3, 4] }), linea({ ms: hora(23, 58), id: 'a2', sesion: 'conv-l', uso: [100, 0, 0, 200] })] },
    { conv: 'conv-d', lineas: [linea({ ms: hora(2), id: 'b1', sesion: 'conv-d', uso: [5, 6, 7, 8] }), linea({ ms: hora(23, 57), id: 'b2', sesion: 'conv-d', uso: [0, 0, 0, 301] })] },
    { conv: 'conv-o', lineas: [linea({ ms: hora(15), id: 'c1', sesion: 'conv-o', uso: [1, 1, 1, 1] }), linea({ ms: instante(3, 9), id: 'c2', sesion: 'conv-o', uso: [9, 9, 9, 9] })] },
  ]);
  const ctx = { roles: new Map([['conv-l', 'lider'], ['conv-d', 'desarrollo_cerebro']]), estado: { sesiones: {}, nombres: {} } };
  return leerTokens(raiz, ctx);
}

test('las sumas por hora, por tipo y por día cuadran con hoy y mes; «Ahora» por rol cuadra con ahora_por_minuto', async () => {
  await conTemporal(async (raiz) => {
    const t = await repartoVariado(raiz);
    const p = t.por_rol;
    const suma = (roles) => Object.values(roles).flat().reduce((a, b) => a + b, 0);
    p.hoy_por_hora.forEach((roles, h) => assert.equal(suma(roles), t.hoy.por_hora[h], `hora ${h}`));
    assert.equal(suma(p.dias[59].roles), t.hoy.total);
    assert.equal(Object.values(p.ahora).reduce((a, b) => a + b, 0), t.ahora_por_minuto);
    assert.deepEqual(Object.keys(p.ahora).sort(), ['desarrollo_cerebro', 'lider']);
    assert.deepEqual(p.hoy_por_hora[15], { otras: [1, 1, 1, 1] });
    const v = validarMonitor(JSON.stringify({ ...MONITOR, generado: generada(AHORA), tokens: t }));
    assert.equal(v.ok, true, v.codigo);
  });
});

test('dias: 60 fechas que terminan hoy; sin historia, solo hoy trae datos y completo_desde es null (nunca ceros inventados)', async () => {
  await conTemporal(async (raiz) => {
    const p = (await repartoVariado(raiz)).por_rol;
    assert.equal(p.dias.length, 60);
    assert.equal(p.dias[59].fecha, '2026-12-17');
    assert.equal(p.dias[0].fecha, '2026-10-19');
    assert.equal(p.completo_desde, null);
    assert.deepEqual(p.dias.slice(0, 59).filter((d) => Object.keys(d.roles).length > 0), []);
    assert.equal(p.umbral_veces, 5);
    assert.deepEqual(p.alertas, []);
  });
});

test('no-fuga: lo que sale de por_rol no lleva ids, títulos, rutas, nombres ni la palabra «sesion»', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz, [
      { carpeta: '-ficticio-secreta-carpeta', conv: 'conv-secreta-77', lineas: [lineaTitulo('conv-secreta-77', 'Título Secreto Ficticio'), conv('conv-secreta-77', [3, 0, 0, 0], { cwd: '/ruta/inventada/secreta' })] },
      { conv: 'conv-emisor', lineas: [lineaEntrante({ ms: NUEVE, sesion: 'conv-emisor', deNombre: 'Nombre Ficticio Raro', deSesion: 'conv-secreta-77' })] },
    ]);
    const t = await leerTokens(raiz);
    const texto = JSON.stringify(t.por_rol);
    for (const ajeno of ['secreta', 'Secreto', 'Ficticio', 'conv-', '/ruta/', raiz, 'modelo-inventado']) assert.equal(texto.includes(ajeno), false, ajeno);
    assert.equal(/sesi[oó]n/i.test(texto), false);
    assert.deepEqual(Object.keys(t.por_rol).sort(), ['ahora', 'alertas', 'completo_desde', 'dias', 'hoy_por_hora', 'otras_hoy', 'sin_base', 'umbral_veces']);
  });
});
