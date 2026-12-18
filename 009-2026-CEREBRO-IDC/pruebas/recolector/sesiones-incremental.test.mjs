// Lector incremental de transcripciones (cerebro-2): desplazamiento por archivo, bytes nuevos con fh.read,
// línea partida que espera, archivo que se acorta, último evento por sesión y mensajes entre sesiones.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  estadoInicial, leerLinea, aplicarLineas, leerArchivos, contenidoDe,
} from '../../recolector/sesiones-incremental.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { asistente, texto, herramienta, enviar, usuario, entrante } from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const ROLES = new Map([['s-lider', 'lider'], ['s-dev', 'desarrollo_cerebro'], ['s-fab', 'fabrica_cerebro']]);
const opc = { roles: ROLES, ahoraMs: AHORA };

test('incremental: leerLinea saca la actividad y la última acción de un texto del asistente', () => {
  const l = leerLinea(asistente('s-dev', AHORA - MIN, [texto('Listo, ñandú <b>1</b>')]), AHORA);
  assert.equal(l.id, 's-dev');
  assert.equal(l.ms, AHORA - MIN);
  assert.equal(l.accion, 'Listo, ñandú <b>1</b>');
  assert.deepEqual(l.mensajes, []);
});

test('incremental: la última acción es el último bloque; una herramienta lleva su descripción', () => {
  const a = leerLinea(asistente('s-dev', AHORA, [texto('voy'), herramienta('Bash', { command: 'npm test', description: 'Corre las pruebas' })]), AHORA);
  assert.equal(a.accion, 'npm test', 'la herramienta con su subcomando, nunca los argumentos');
  const b = leerLinea(asistente('s-dev', AHORA, [herramienta('Read', { file_path: '/ruta/inventada/a.txt' })]), AHORA);
  assert.equal(b.accion, 'Read · /ruta/inventada/a.txt');
  const c = leerLinea(asistente('s-dev', AHORA, [herramienta('TodoWrite', {})]), AHORA);
  assert.equal(c.accion, 'TodoWrite');
  const d = leerLinea(asistente('s-dev', AHORA, [herramienta('Bash', { command: 'x'.repeat(500) })]), AHORA);
  assert.equal(d.accion, 'Bash', 'un primer token fuera de la lista de comandos conocidos es solo Bash');
  const e = leerLinea(asistente('s-dev', AHORA, [texto('t'.repeat(500))]), AHORA);
  assert.equal(e.accion.length, 300);
});

test('incremental: un texto vacío o solo espacios no es acción; sin bloques útiles la acción es null', () => {
  assert.equal(leerLinea(asistente('s-dev', AHORA, [texto('   ')]), AHORA).accion, null);
  assert.equal(leerLinea(asistente('s-dev', AHORA, []), AHORA).accion, null);
  assert.equal(leerLinea(usuario('s-dev', AHORA, 'hola'), AHORA).accion, null);
});

test('incremental: una llamada SendMessage es un mensaje con de (se asigna después), para, hora y su cuerpo solo en memoria (sin summary)', () => {
  const l = leerLinea(asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'Hola «equipo»\n<b>x</b>')]), AHORA);
  assert.deepEqual(l.mensajes, [{ ms: AHORA - 2 * MIN, de: null, para: 'Fábrica Cerebro', texto: 'Hola «equipo»\n<b>x</b>', idUso: 'toolu_inventado', entrante: false }]);
  assert.match(l.accion, /^SendMessage/);
});

test('incremental: SendMessage sin destino o sin texto, o con otro tipo de campo, no es mensaje', () => {
  for (const input of [{}, { to: 'x' }, { message: 'x' }, { to: 5, message: 'x' }, { to: 'x', message: { a: 1 } }, { to: 'x', message: '  ' }]) {
    assert.deepEqual(leerLinea(asistente('s-lider', AHORA, [herramienta('SendMessage', input)]), AHORA).mensajes, [], JSON.stringify(input));
  }
});

test('incremental: el texto del mensaje se corta en 4000 y un destino de mas de 80 caracteres no es un nombre (null)', () => {
  const l = leerLinea(asistente('s-lider', AHORA, [enviar('q'.repeat(400), 'm'.repeat(5000))]), AHORA);
  assert.equal(l.mensajes[0].texto.length, 4000);
  assert.equal(l.mensajes[0].para, null);
  assert.equal(leerLinea(asistente('s-lider', AHORA, [enviar('q'.repeat(80), 'm')]), AHORA).mensajes[0].para.length, 80);
});

test('incremental: un mensaje entrante (cross-session-message) sale con su remitente y su cuerpo', () => {
  const l = leerLinea(entrante('s-fab', AHORA - MIN, 'Revisa esto, por favor.'), AHORA);
  assert.deepEqual(l.mensajes, [{ ms: AHORA - MIN, de: 'lider', para: null, texto: 'Revisa esto, por favor.', entrante: true, deNombre: 'Líder de Fábrica', deSesion: null, deDireccion: null }]);
  assert.equal(l.accion, null);
});

test('incremental: remitente desconocido en un entrante da de = null', () => {
  const l = leerLinea(entrante('s-fab', AHORA, 'hola', 'Persona Inventada'), AHORA);
  assert.equal(l.mensajes[0].de, null);
});

test('incremental: líneas inválidas (JSON roto, otro tipo, sin id, hora mala o del futuro) dan null', () => {
  const malas = ['', '{', '[]', '5', JSON.stringify({ type: 'summary' }),
    JSON.stringify({ type: 'user', timestamp: new Date(AHORA).toISOString() }),
    JSON.stringify({ type: 'user', sessionId: 'a b', timestamp: new Date(AHORA).toISOString() }),
    JSON.stringify({ type: 'user', sessionId: 's-dev', timestamp: 'ayer' }),
    usuario('s-dev', AHORA + 10 * MIN, 'futuro')];
  for (const m of malas) assert.equal(leerLinea(m, AHORA), null, m.slice(0, 40));
});

test('incremental: aplicarLineas guarda la última acción y la última actividad por sesión, sin mutar el estado', () => {
  const e0 = estadoInicial();
  const e1 = aplicarLineas(e0, [
    asistente('s-dev', AHORA - 10 * MIN, [texto('primero')]),
    asistente('s-dev', AHORA - 5 * MIN, [herramienta('Edit', { file_path: 'a.txt' })]),
    usuario('s-dev', AHORA - 4 * MIN, 'ok'),
    asistente('s-otra', AHORA, [texto('sin rol')]),
  ], opc);
  assert.deepEqual(e0, { archivos: {}, sesiones: {}, mensajes: [], llamadas: [], nombres: {} });
  assert.deepEqual(Object.keys(e1.sesiones).sort(), ['s-dev', 's-otra'], 'se guardan todas: el rol se resuelve al leer');
  assert.equal(e1.sesiones['s-dev'].ms, AHORA - 4 * MIN);
  assert.deepEqual(e1.sesiones['s-dev'].accion, { ms: AHORA - 5 * MIN, texto: 'Edit · a.txt' });
  assert.ok(Object.isFrozen(e1));
});

test('incremental: una línea más vieja no pisa la acción más nueva', () => {
  const e = aplicarLineas(aplicarLineas(estadoInicial(), [asistente('s-dev', AHORA, [texto('nueva')])], opc),
    [asistente('s-dev', AHORA - 9 * MIN, [texto('vieja')])], opc);
  assert.equal(e.sesiones['s-dev'].accion.texto, 'nueva');
});

test('incremental: contenidoDe da por rol la actividad y la acción, y los mensajes del más nuevo al más viejo', () => {
  const e = aplicarLineas(estadoInicial(), [
    asistente('s-lider', AHORA - 3 * MIN, [enviar('Desarrollo Cerebro', 'uno')]),
    asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'dos')]),
    asistente('s-dev', AHORA - MIN, [texto('trabajando')]),
  ], opc);
  const c = contenidoDe(e, opc);
  assert.deepEqual(c.actividad, { lider: AHORA - 2 * MIN, desarrollo_cerebro: AHORA - MIN });
  assert.equal(c.acciones.desarrollo_cerebro.texto, 'trabajando');
  assert.deepEqual(c.mensajes.map((m) => [m.de, m.para, m.para_nombre, m.ms]), [
    ['lider', 'fabrica_cerebro', 'Fábrica Cerebro', AHORA - 2 * MIN], ['lider', 'desarrollo_cerebro', 'Desarrollo Cerebro', AHORA - 3 * MIN],
  ]);
  assert.equal(c.mensajes.some((m) => Object.hasOwn(m, 'texto') || Object.hasOwn(m, 'detalle') || Object.hasOwn(m, 'resumen')), false, 'el mensaje no lleva texto');
});

test('incremental: el saliente y el entrante del mismo mensaje se cuentan una vez (texto, hora y rol)', () => {
  const e = aplicarLineas(estadoInicial(), [
    asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'Revisa esto')]),
    entrante('s-fab', AHORA - 2 * MIN + 2000, 'Revisa esto', 'Líder de Fábrica'),
    entrante('s-fab', AHORA - MIN, 'Otro distinto', 'Líder de Fábrica'),
  ], opc);
  const m = contenidoDe(e, opc).mensajes;
  assert.equal(m.length, 2);
  const primero = m.find((x) => x.ms === AHORA - 2 * MIN);
  assert.equal(primero.de, 'lider');
  assert.equal(primero.para, 'fabrica_cerebro');
  const solo = m.find((x) => x.ms === AHORA - MIN);
  assert.deepEqual([solo.de, solo.para, solo.para_nombre], ['lider', 'fabrica_cerebro', 'Fábrica Cerebro']);
});

test('incremental: el estado guarda de cada mensaje solo su ficha (huella, largo y prefijos de los recibidos), nunca el cuerpo ni el summary', () => {
  const e = aplicarLineas(estadoInicial(), [
    asistente('s-lider', AHORA - 2 * MIN, [enviar('Fábrica Cerebro', 'cuerpo privado zzq uno')]),
    entrante('s-fab', AHORA - MIN, 'cuerpo privado zzq dos', 'Líder de Fábrica'),
  ], opc);
  const [recibido, enviado] = e.mensajes;
  assert.deepEqual(Object.keys(enviado).sort(), ['clave', 'de', 'entrante', 'idUso', 'ms', 'para', 'sesion']);
  assert.deepEqual(Object.keys(recibido).sort(), ['clave', 'de', 'deDireccion', 'deNombre', 'deSesion', 'entrante', 'ms', 'para', 'prefijos', 'sesion']);
  assert.match(enviado.clave, /^[0-9a-f]{16}$/);
  assert.ok(recibido.prefijos.every((h) => /^[0-9a-f]{16}$/.test(h)));
  const guardado = JSON.stringify(e);
  for (const prohibido of ['privado', 'zzq', 'resumen']) assert.equal(guardado.includes(prohibido), false, prohibido);
});

test('incremental: reaplicar las mismas líneas no duplica nada', () => {
  const lineas = [asistente('s-lider', AHORA - MIN, [enviar('Fábrica Cerebro', 'hola')])];
  const una = aplicarLineas(estadoInicial(), lineas, opc);
  const dos = aplicarLineas(una, lineas, opc);
  assert.equal(contenidoDe(dos, opc).mensajes.length, 1);
});

test('incremental: los mensajes de más de 24 horas se descartan', () => {
  const e = aplicarLineas(estadoInicial(), [
    asistente('s-lider', AHORA - 25 * 60 * MIN, [enviar('x', 'viejo')]),
    asistente('s-lider', AHORA - MIN, [enviar('x', 'nuevo')]),
  ], opc);
  assert.deepEqual(contenidoDe(e, opc).mensajes.map((m) => m.ms), [AHORA - MIN]);
});

const linea = (t) => `${t}\n`;

test('incremental: leerArchivos lee solo los bytes nuevos (desplazamiento por archivo)', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    fs.writeFileSync(f, linea(asistente('s-dev', AHORA - 5 * MIN, [texto('uno')])));
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [f], ...opc });
    assert.equal(r1.fallidas, 0);
    assert.equal(r1.estado.archivos[f].desplazamiento, fs.statSync(f).size);
    assert.equal(r1.leidos, fs.statSync(f).size);
    fs.appendFileSync(f, linea(asistente('s-dev', AHORA - MIN, [texto('dos')])));
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [f], ...opc });
    assert.equal(r2.leidos, Buffer.byteLength(linea(asistente('s-dev', AHORA - MIN, [texto('dos')]))), 'solo lo nuevo');
    assert.equal(r2.estado.sesiones['s-dev'].accion.texto, 'dos');
    const r3 = await leerArchivos({ estado: r2.estado, archivos: [f], ...opc });
    assert.equal(r3.leidos, 0);
  });
});

test('incremental: una línea partida espera a la siguiente lectura (incluso a mitad de un carácter UTF-8)', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    const completa = Buffer.from(linea(asistente('s-dev', AHORA - MIN, [texto('ñandú «x»')])), 'utf8');
    const corte = completa.indexOf(Buffer.from('ñ')) + 1;
    fs.writeFileSync(f, completa.subarray(0, corte));
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [f], ...opc });
    assert.deepEqual(r1.estado.sesiones, {});
    fs.appendFileSync(f, completa.subarray(corte));
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [f], ...opc });
    assert.equal(r2.estado.sesiones['s-dev'].accion.texto, 'ñandú «x»');
  });
});

test('incremental: si el archivo se acorta, se relee entero', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    fs.writeFileSync(f, linea(asistente('s-dev', AHORA - 5 * MIN, [texto('largo '.repeat(50))])) + linea(asistente('s-dev', AHORA - 4 * MIN, [texto('x')])));
    const r1 = await leerArchivos({ estado: estadoInicial(), archivos: [f], ...opc });
    fs.writeFileSync(f, linea(asistente('s-lider', AHORA - MIN, [texto('nuevo contenido')])));
    assert.ok(fs.statSync(f).size < r1.estado.archivos[f].desplazamiento);
    const r2 = await leerArchivos({ estado: r1.estado, archivos: [f], ...opc });
    assert.equal(r2.leidos, fs.statSync(f).size);
    assert.equal(r2.estado.sesiones['s-lider'].accion.texto, 'nuevo contenido');
  });
});

test('incremental: primera lectura de un archivo enorme: solo la cola, sin la línea partida del corte', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    const lineas = Array.from({ length: 200 }, (_, i) => linea(asistente('s-dev', AHORA - (200 - i) * 1000, [texto(`texto ${i}`)])));
    fs.writeFileSync(f, lineas.join(''));
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [f], maximoBytes: 5000, ...opc });
    assert.ok(r.leidos <= 5000);
    assert.equal(r.estado.sesiones['s-dev'].accion.texto, 'texto 199');
  });
});

test('incremental: archivo ausente, carpeta o enlace cuentan como fallidos y no rompen a los demás', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    fs.writeFileSync(f, linea(asistente('s-dev', AHORA - MIN, [texto('bien')])));
    fs.symlinkSync(f, path.join(d, 'enlace.jsonl'));
    fs.mkdirSync(path.join(d, 'carpeta.jsonl'));
    const r = await leerArchivos({ estado: estadoInicial(), archivos: [path.join(d, 'no.jsonl'), path.join(d, 'enlace.jsonl'), path.join(d, 'carpeta.jsonl'), f], ...opc });
    assert.equal(r.fallidas, 3);
    assert.equal(r.estado.sesiones['s-dev'].accion.texto, 'bien');
  });
});

test('incremental: el estado que entra no se modifica (se devuelve uno nuevo)', async () => {
  await conTemporal(async (d) => {
    const f = path.join(d, 'a.jsonl');
    fs.writeFileSync(f, linea(asistente('s-dev', AHORA - MIN, [texto('x')])));
    const e0 = estadoInicial();
    const r = await leerArchivos({ estado: e0, archivos: [f], ...opc });
    assert.deepEqual(e0, { archivos: {}, sesiones: {}, mensajes: [], llamadas: [], nombres: {} });
    assert.notEqual(r.estado, e0);
  });
});

test('entrante: con los atributos en el orden real (from, from-session, from-name) se lee el remitente', () => {
  const linea = usuario('s-fab', AHORA, '<cross-session-message from="socket-inventado" from-session="sesion-inventada" from-name="Líder de Fábrica">Texto inventado</cross-session-message>');
  const l = leerLinea(linea, AHORA);
  assert.deepEqual(l.mensajes, [{
    ms: AHORA, de: 'lider', para: null, texto: 'Texto inventado', entrante: true, deNombre: 'Líder de Fábrica', deSesion: 'sesion-inventada', deDireccion: null,
  }]);
});

test('entrante: sin from-name da de = null, no toma el valor de from= y este no llega a la foto', () => {
  const MARCA = 'socket-inventado-ZZ9';
  const linea = usuario('s-fab', AHORA, `<cross-session-message from="${MARCA}">Texto inventado</cross-session-message>`);
  const l = leerLinea(linea, AHORA);
  assert.equal(l.mensajes.length, 1);
  assert.equal(l.mensajes[0].de, null);
  assert.equal(JSON.stringify(l).includes(MARCA), false);
  const estado = aplicarLineas(estadoInicial(), [linea], opc);
  const eventos = eventosSesion({ mensajes: contenidoDe(estado, opc).mensajes, acciones: {} });
  assert.equal(eventos[0].tipo, 'SESION_MSG');
  assert.equal(eventos[0].de, null);
  assert.equal(JSON.stringify(eventos).includes(MARCA), false);
  const base = entradaFicticia();
  const foto = armarFoto({ ...base, eventos: [...eventos, ...base.eventos].slice(0, 9) });
  assert.equal(validarFoto(serializar(foto).valor.toString('utf8')).ok, true, 'la foto con ese evento es válida');
});
