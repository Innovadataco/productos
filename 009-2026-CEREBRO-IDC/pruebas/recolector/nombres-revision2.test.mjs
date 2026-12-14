// Segunda revision de cerebro-nombres: direccion o local_ en cualquier posicion, UUID con o sin guiones, accion «MCP» sin herramienta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leerLinea } from '../../recolector/transcripcion.mjs';
import { accionDeLlamada } from '../../recolector/integraciones.mjs';
import { esDireccionOSesion, direccionValida } from '../../recolector/direcciones.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const UUID = '12345678-1234-4123-8123-123456789abc';
const SIN = UUID.replaceAll('-', '');
const RE_UUID = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i;
const PROHIBIDO = /uds|cc-socks|local_/i;
const linea = (bloque) => JSON.stringify({ type: 'assistant', sessionId: 's-1', timestamp: '2026-12-17T15:19:00Z', message: { content: [bloque] } });
const envio = (to) => linea({ type: 'tool_use', name: 'SendMessage', input: { to, message: 'hola equipo', summary: 'resumen' } });

const MALOS = ['a uds:/tmp/cc-socks/1.sock', '"local_abc"', "'uds:/x'", '​uds:/tmp/cc-socks/1.sock', 'аuds:/tmp/cc-socks/1.sock', 'x LOCAL_abc y'];
for (const to of MALOS) {
  test(`revision2 M1: to ${JSON.stringify(to)} no deja para ni accion con la direccion`, () => {
    assert.equal(esDireccionOSesion(to), true);
    const l = leerLinea(envio(to), AHORA);
    assert.equal(l.mensajes[0].para, null);
    assert.doesNotMatch(l.accion ?? '', PROHIBIDO);
    assert.doesNotMatch(JSON.stringify(l.mensajes), PROHIBIDO);
    assert.equal('paraDireccion' in l.mensajes[0], false);
  });
}

test('revision2 M1: direccionValida sigue estricta', () => {
  assert.equal(direccionValida('uds:/tmp/cc-socks/1.sock'), 'uds:/tmp/cc-socks/1.sock');
  assert.equal(direccionValida('a uds:/tmp/cc-socks/1.sock'), null);
  assert.equal(direccionValida('"uds:/tmp/cc-socks/1.sock"'), null);
});

const SERVIDORES = [UUID, SIN, UUID.toUpperCase(), SIN.toUpperCase()];
for (const s of SERVIDORES) {
  test(`revision2 M2: mcp__${s.length === 32 ? 'sin guiones' : 'con guiones'} ${s === s.toUpperCase() ? 'mayus' : 'minus'} no deja UUID en la accion`, () => {
    for (const nombre of [`mcp__${s}__otra`, `x mcp__${s}__y`, `mcp__${s}__create_draft`]) {
      const a = accionDeLlamada({ nombre, entrada: {} });
      assert.ok(typeof a === 'string' && a !== '', nombre);
      assert.doesNotMatch(a, RE_UUID, nombre);
      const l = leerLinea(linea({ type: 'tool_use', name: nombre, input: {} }), AHORA);
      assert.doesNotMatch(JSON.stringify(l), RE_UUID, nombre);
    }
  });
}

test('revision2 M2: la clasificacion google_mcp sigue estricta (minusculas, con guiones, al inicio, en la lista)', () => {
  assert.equal(accionDeLlamada({ nombre: `mcp__${UUID}__create_draft`, entrada: {} }), 'create_draft');
  assert.equal(accionDeLlamada({ nombre: `mcp__${SIN}__create_draft`, entrada: {} }).includes('create_draft'), true);
});

test('revision2 B1: mcp__<UUID>__ sin herramienta da «MCP», no vacio', () => {
  for (const nombre of [`mcp__${UUID}__`, `mcp__${SIN}__`]) assert.equal(accionDeLlamada({ nombre, entrada: {} }), 'MCP');
});

const TO_UUID = [`mcp__${UUID}__x`, UUID, SIN, `a ${UUID}`];
for (const to of TO_UUID) {
  test(`revision2 BAJO: to ${to.slice(0, 14)}... con UUID da «SendMessage» sin destino y para null`, () => {
    assert.equal(accionDeLlamada({ nombre: 'SendMessage', entrada: { to, message: 'hola' } }), 'SendMessage');
    const l = leerLinea(envio(to), AHORA);
    assert.equal(l.mensajes[0].para, null);
    assert.doesNotMatch(JSON.stringify(l), RE_UUID);
  });
}
