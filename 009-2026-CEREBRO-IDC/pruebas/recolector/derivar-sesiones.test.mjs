// cerebro-2: eventos SESION_MSG y SESION, y su mezcla con el resto de los eventos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventosSesion, mezclarEventos, estadosRoles } from '../../recolector/derivar.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const MIN = MINUTO_MS;

test('sesiones: cada mensaje unido es un SESION_MSG con para (rol o null) y para_nombre, SIN texto ni detalle aunque el de entrada los traiga', () => {
  const largo = `${'a'.repeat(350)}\nfin`;
  const eventos = eventosSesion({
    mensajes: [
      { ms: AHORA - MIN, de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro', texto: 'Hola «equipo»', detalle: 'Hola «equipo» completo' },
      { ms: AHORA - 2 * MIN, de: null, para: null, para_nombre: 'Nombre que no se resolvió', texto: largo, detalle: null },
    ],
    acciones: {},
  });
  assert.deepEqual({ ...eventos[0] }, {
    tipo: 'SESION_MSG', ms: AHORA - MIN, de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro', repo: null, producto: null, cantidad: null,
    texto: null, detalle: null,
  });
  assert.deepEqual([eventos[1].de, eventos[1].para, eventos[1].para_nombre, eventos[1].texto, eventos[1].detalle], [null, null, 'Nombre que no se resolvió', null, null]);
  assert.equal(JSON.stringify(eventos).includes('equipo'), false);
  assert.equal(JSON.stringify(eventos).includes('aaaaaaaa'), false);
});

test('sesiones: un mensaje no necesita texto para ser una flecha; un rol fuera de la lista pasa a null', () => {
  const eventos = eventosSesion({
    mensajes: [{ ms: AHORA, de: 'lider', para: 'lider', texto: '' }, { ms: AHORA, de: 'lider', para: 'lider', texto: '  ' }, { ms: AHORA, de: 'persona', para: 'otro', para_nombre: 'x', texto: 'hola' }],
    acciones: {},
  });
  assert.equal(eventos.length, 3);
  assert.deepEqual([eventos[2].de, eventos[2].para], [null, null]);
  assert.deepEqual(eventos.map((e) => [e.texto, e.detalle]), [[null, null], [null, null], [null, null]]);
});

test('sesiones: una llamada de un rol a una integracion es un INTEGRACION con herramienta, objetivo y detalle', () => {
  const eventos = eventosSesion({
    llamadas: [
      { ms: AHORA - MIN, de: 'desarrollo_cerebro', para: 'github', herramienta: 'gh pr view', objetivo: '42', detalle: null },
      { ms: AHORA - 2 * MIN, de: 'lider', para: 'vps', herramienta: 'ssh', objetivo: 'host-inventado', detalle: 'ssh host-inventado ls' },
      { ms: AHORA - 3 * MIN, de: null, para: 'github', herramienta: 'gh', objetivo: null, detalle: null },
      { ms: AHORA - 4 * MIN, de: 'lider', para: 'otro-nodo', herramienta: 'x', objetivo: null, detalle: null },
    ],
  });
  assert.deepEqual(eventos.map((e) => ({ ...e })), [
    {
      tipo: 'INTEGRACION', ms: AHORA - MIN, de: 'desarrollo_cerebro', para: 'github', repo: null, producto: 'cerebro', cantidad: null,
      herramienta: 'gh pr view', objetivo: '42', texto: null, detalle: null,
    },
    {
      tipo: 'INTEGRACION', ms: AHORA - 2 * MIN, de: 'lider', para: 'vps', repo: null, producto: null, cantidad: null,
      herramienta: 'ssh', objetivo: 'host-inventado', texto: null, detalle: 'ssh host-inventado ls',
    },
  ]);
});

test('sesiones: cada rol con acción da un SESION con su hora y su texto', () => {
  const eventos = eventosSesion({
    mensajes: [],
    acciones: { desarrollo_cerebro: { ms: AHORA - MIN, texto: 'Read · a.txt' }, lider: { ms: AHORA - 5 * MIN, texto: 'Hecho' } },
  });
  assert.deepEqual(eventos.map((e) => [e.tipo, e.de, e.para, e.texto, e.detalle, e.ms]), [
    ['SESION', 'desarrollo_cerebro', null, 'Read · a.txt', null, AHORA - MIN],
    ['SESION', 'lider', null, 'Hecho', null, AHORA - 5 * MIN],
  ]);
});

test('sesiones: roles que no existen o acciones sin texto se descartan', () => {
  const eventos = eventosSesion({ mensajes: [], acciones: { persona: { ms: AHORA, texto: 'x' }, lider: { ms: AHORA, texto: '' }, ceo_idc: null } });
  assert.deepEqual([...eventos], []);
});

test('sesiones: mezclarEventos une los de sesión con el resto, del más nuevo al más viejo, en 24 h y a lo sumo 200', () => {
  const sesiones = eventosSesion({
    mensajes: Array.from({ length: 260 }, (_, i) => ({ ms: AHORA - (i + 1) * MIN, de: 'lider', para: 'lider', para_nombre: 'x', texto: `m${i}` })),
    acciones: {},
  });
  const todos = mezclarEventos({
    bandeja: [{ tipo: 'MENSAJE', ms: AHORA - 30 * 1000, de: 'ceo_idc', para: 'lider', texto: 'Título', detalle: 'Cuerpo' }],
    syncs: [AHORA - 90 * 1000], estado: [], sesiones, ahoraMs: AHORA,
  });
  assert.equal(todos.length, 200);
  assert.deepEqual(todos.slice(0, 3).map((e) => e.tipo), ['MENSAJE', 'SESION_MSG', 'ODIN_SYNC']);
  assert.equal(todos[0].texto, 'Título');
  assert.equal(todos[0].detalle, 'Cuerpo');
  assert.deepEqual(todos.map((e) => e.ms), [...todos.map((e) => e.ms)].sort((a, b) => b - a));
});

test('sesiones: los eventos sin texto (ODIN_SYNC y estado viejo) salen con texto y detalle null', () => {
  const [sync, caida] = mezclarEventos({
    syncs: [AHORA - MIN],
    estado: [{ tipo: 'CAIDA', ms: AHORA - 2 * MIN, de: null, para: 'produccion', repo: null, producto: 'bi', cantidad: null }],
    ahoraMs: AHORA,
  });
  assert.deepEqual([sync.texto, sync.detalle, caida.texto, caida.detalle], [null, null, null, null]);
});

test('sesiones: las reglas de estado de los roles no cambian (2 min y 60 min)', () => {
  const roles = estadosRoles({ actividad: { lider: AHORA - MIN, fabrica_pi: AHORA - 30 * MIN, fabrica_inv: AHORA - 61 * MIN }, ahoraMs: AHORA });
  assert.deepEqual([roles.lider, roles.fabrica_pi, roles.fabrica_inv], ['TRABAJANDO', 'ACTIVO', 'EN_PAUSA']);
});
