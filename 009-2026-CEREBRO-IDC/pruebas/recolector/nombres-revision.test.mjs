// Hallazgos de la revision de cerebro-nombres: ninguna direccion, id local_ ni UUID de servidor MCP llega a la foto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerLinea } from '../../recolector/transcripcion.mjs';
import { accionDeLlamada } from '../../recolector/integraciones.mjs';
import { unirEnviadoYRecibido } from '../../recolector/mensajes-sesion.mjs';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { plantarClave } from './apoyo/clave.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const UUID = '12345678-1234-4123-8123-123456789abc';
const PROHIBIDO = /uds|cc-socks|local_/i;
const linea = (bloque) => JSON.stringify({
  type: 'assistant', sessionId: 's-1', timestamp: '2026-12-17T15:19:00Z', message: { content: [bloque] },
});
const envio = (to) => linea({ type: 'tool_use', name: 'SendMessage', input: { to, message: 'hola equipo', summary: 'resumen' } });

const MALOS = [
  'UDS:/tmp/cc-socks/9.sock', ' uds:/tmp/cc-socks/9.sock', '\tuds:/tmp/cc-socks/9.sock', '\nuds:/tmp/cc-socks/9.sock', 'uds:/tmp/cc-socks/9\n.sock',
  'local_abc123', '  LOCAL_abc123', '\tlocal_abc123', 'uds:/tmp/cc-socks/9.sock ',
];
for (const to of MALOS) {
  test(`revision: un to ${JSON.stringify(to)} no deja para, accion ni evento con la direccion`, () => {
    const l = leerLinea(envio(to), AHORA);
    assert.equal(l.mensajes.length, 1);
    assert.equal(l.mensajes[0].para, null);
    assert.doesNotMatch(l.accion ?? '', PROHIBIDO);
    // El id `local_` exacto queda en `paraSesion` (solo para hallar el rol); nunca en otro campo ni, mas abajo, en eventos ni foto.
    assert.doesNotMatch(JSON.stringify({ ...l.mensajes[0], paraSesion: null }), /local_|uds|cc-socks/i);
    assert.equal('paraDireccion' in l.mensajes[0], false);
    assert.equal(l.mensajes[0].paraSesion ?? null, to === 'local_abc123' ? to : null);
    const guardados = l.mensajes.map((m) => ({ ...m, sesion: 's-1' }));
    const eventos = unirEnviadoYRecibido(guardados, () => ({ rol: null }));
    assert.doesNotMatch(JSON.stringify(eventos), PROHIBIDO);
    const foto = eventosSesion({ mensajes: eventos, acciones: { 's-1': { ms: l.ms, texto: l.accion } } });
    assert.doesNotMatch(JSON.stringify(foto), PROHIBIDO);
  });
}

test('revision: solo el formato exacto se guarda como paraDireccion', () => {
  const ok = leerLinea(envio('uds:/tmp/cc-socks/9.sock'), AHORA).mensajes[0];
  assert.equal(ok.paraDireccion, 'uds:/tmp/cc-socks/9.sock');
  for (const to of MALOS) {
    assert.equal('paraDireccion' in leerLinea(envio(to), AHORA).mensajes[0], false, to);
  }
});

test('revision: un nombre normal sigue como destinatario', () => {
  const l = leerLinea(envio('lider'), AHORA);
  assert.equal(l.mensajes[0].para, 'lider');
  assert.equal(l.accion, 'SendMessage · lider');
});

test('revision: un servidor MCP con UUID y file_path no filtra el UUID en la accion', () => {
  const accion = accionDeLlamada({ nombre: `mcp__${UUID}__otra`, entrada: { file_path: '/x/y' } });
  assert.doesNotMatch(accion, new RegExp(UUID));
  assert.match(accion, /otra/);
  const l = leerLinea(linea({ type: 'tool_use', name: `mcp__${UUID}__otra`, input: { file_path: '/x/y' } }), AHORA);
  assert.doesNotMatch(l.accion, new RegExp(UUID));
});

test('revision: el UUID en mayusculas tampoco se filtra', () => {
  const accion = accionDeLlamada({ nombre: `mcp__${UUID.toUpperCase()}__otra`, entrada: { file_path: '/x/y' } });
  assert.doesNotMatch(accion, new RegExp(UUID, 'i'));
});

// B6: un sesiones.json con una direccion fuera de formato se descarta entero (como mensajeValido hoy).
test('revision B6: sesiones.json con direcciones en mayuscula, con espacio o local_ se descarta entero', async () => {
  const sesionOk = { ms: 5000, accion: { ms: 5000, texto: 'hizo algo' }, carpeta: 'p1', tarea: null, titulo: null };
  const base = { ms: 5000, clave: '0123456789abcdef', sesion: 's-1', de: null, para: null };
  const malos = [
    { ...base, prefijos: [], entrante: true, deNombre: null, deSesion: null, deDireccion: 'UDS:/tmp/cc-socks/9.sock' },
    { ...base, prefijos: [], entrante: true, deNombre: null, deSesion: null, deDireccion: ' uds:/tmp/cc-socks/9.sock' },
    { ...base, prefijos: [], entrante: true, deNombre: null, deSesion: null, deDireccion: 'local_abc123' },
    { ...base, entrante: false, paraDireccion: 'uds:/tmp/cc-socks/9.sock ' },
    { ...base, entrante: false, paraDireccion: 'local_abc123' },
  ];
  await conTemporal(async (d) => {
    // control: con la direccion bien formada el mismo mensaje SI carga (el rechazo de abajo es por la direccion)
    plantarClave(d);
    fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify({ version: 3, archivos: {}, sesiones: { 's-1': sesionOk }, mensajes: [{ ...base, entrante: false, paraDireccion: 'uds:/tmp/cc-socks/9.sock' }], llamadas: [], nombres: {} }));
    const control = dependenciasReales({ config: { estado: d, integracionDetalle: false }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
    assert.equal((await control.leerEstadoSesiones()).mensajes.length, 1);
    for (const m of malos) {
      plantarClave(d);
      fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify({ version: 3, archivos: {}, sesiones: { 's-1': sesionOk }, mensajes: [m], llamadas: [], nombres: {} }));
      const deps = dependenciasReales({ config: { estado: d, integracionDetalle: false }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
      const original = process.stderr.write;
      let avisos = '';
      process.stderr.write = (t) => { avisos += String(t); return true; };
      let c;
      try { c = await deps.leerEstadoSesiones(); } finally { process.stderr.write = original; }
      assert.deepEqual({ ...c.sesiones }, {}, JSON.stringify(m));
      assert.deepEqual(c.mensajes, []);
      assert.doesNotMatch(avisos, PROHIBIDO, 'el aviso a stderr no lleva el valor malo');
    }
  });
});
