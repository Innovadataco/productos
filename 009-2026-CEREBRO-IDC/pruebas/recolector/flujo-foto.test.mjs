// Mapa del flujo (cerebro-2, ESPEC v0.23): nodos de integraciones y tareas, rol_deducido, los 12 campos
// de cada evento, el tope de 200 eventos y el corte de los detalle mas viejos al pasar de 1 MiB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { MINUTO_MS, MAXIMO_EVENTOS_FOTO } from '../../recolector/constantes.mjs';
import { TOPES } from '../../sitio/esquema/esquema.mjs';
import { entradaFicticia, AHORA, ev, NUL } from './apoyo/foto-ficticia.mjs';

const hora = (ms) => new Date(ms - 5 * 60 * MINUTO_MS).toISOString().slice(11, 16);

test('flujo: las integraciones llevan estado y ultima_hora (ultima_texto siempre null); USADA solo con una llamada de los ultimos 5 minutos', () => {
  const foto = armarFoto(entradaFicticia({
    integraciones: {
      github: { ms: AHORA - 4 * MINUTO_MS, texto: 'gh pr view · 42' },
      vps: { ms: AHORA - 5 * MINUTO_MS, texto: 'ssh · host-inventado' },
      cloudflare: { ms: AHORA - 5 * MINUTO_MS - 1, texto: 'wrangler pages deploy' },
    },
  }));
  assert.deepEqual(foto.nodos.github, { commits_hoy: 12, estado: 'USADA', ultima_hora: hora(AHORA - 4 * MINUTO_MS), ultima_texto: null });
  assert.deepEqual(foto.nodos.vps, { estado: 'USADA', ultima_hora: hora(AHORA - 5 * MINUTO_MS), ultima_texto: null });
  assert.equal(foto.nodos.cloudflare.estado, 'SIN_USO');
  assert.deepEqual([foto.nodos.cloudflare.ultima_hora, foto.nodos.cloudflare.ultima_texto], [hora(AHORA - 5 * MINUTO_MS - 1), null], 'SIN_USO conserva la hora de su ultima llamada, sin texto');
  assert.deepEqual(foto.nodos.telegram, { estado: 'SIN_USO', ultima_hora: null, ultima_texto: null });
  assert.deepEqual(foto.nodos.google_mcp, { estado: 'SIN_USO', ultima_hora: null, ultima_texto: null });
});

test('flujo: las tareas programadas son como un rol (estado y hora de su ultima accion; el texto no sale) y sin corrida quedan SIN_DATO', () => {
  const foto = armarFoto(entradaFicticia({
    tareas: { parte_diario: { ms: AHORA - 30 * MINUTO_MS, accion: { ms: AHORA - 31 * MINUTO_MS, texto: 'Write · informe-inventado.md' } } },
  }));
  assert.deepEqual(foto.nodos.parte_diario, { estado: 'ACTIVO', ultima_hora: hora(AHORA - 31 * MINUTO_MS), ultima_texto: null, rol_deducido: false });
  assert.deepEqual(foto.nodos.auditoria, { estado: 'SIN_DATO', ultima_hora: null, ultima_texto: null, rol_deducido: false });
});

test('flujo: cada rol lleva rol_deducido (true solo si no hay linea ROL)', () => {
  const foto = armarFoto(entradaFicticia({ deducidos: { desarrollo_cerebro: true } }));
  assert.equal(foto.nodos.desarrollo_cerebro.rol_deducido, true);
  assert.equal(foto.nodos.lider.rol_deducido, false);
  assert.deepEqual(Object.keys(foto.nodos.lider), ['estado', 'ultima_hora', 'ultima_texto', 'rol_deducido']);
});

test('flujo: un evento INTEGRACION lleva herramienta (de la lista) y objetivo (numero), y para_nombre sale solo si es un rol', () => {
  const foto = armarFoto(entradaFicticia({
    eventos: [
      { ms: AHORA - MINUTO_MS, tipo: 'INTEGRACION', de: 'lider', para: 'github', repo: null, producto: null, cantidad: null, herramienta: 'gh pr view', objetivo: '42', texto: null, detalle: null },
      { ms: AHORA - 2 * MINUTO_MS, tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: 'Nombre sin resolver <b>', repo: null, producto: null, cantidad: null, texto: 'hola', detalle: 'hola completo' },
    ],
  }));
  assert.deepEqual([foto.eventos[0].herramienta, foto.eventos[0].objetivo, foto.eventos[0].para_nombre], ['gh pr view', '42', null]);
  assert.deepEqual([foto.eventos[1].para, foto.eventos[1].para_nombre, foto.eventos[1].herramienta], [null, null, null], 'un destino que no es un rol sale sin nombre');
  const conRol = armarFoto(entradaFicticia({ eventos: [{ ms: AHORA, tipo: 'SESION_MSG', de: 'lider', para: 'desarrollo_pi', para_nombre: 'Desarrollo PI', repo: null, producto: null, cantidad: null }] }));
  assert.equal(conRol.eventos[0].para_nombre, 'Desarrollo PI', 'el nombre de un rol si sale');
  assert.deepEqual([foto.eventos[1].texto, foto.eventos[1].detalle], [null, null], 'privacidad: el texto de un SESION_MSG no pasa a la foto, ni aunque el evento interno lo traiga');
});

test('flujo: el tope es de 200 eventos', () => {
  assert.equal(MAXIMO_EVENTOS_FOTO, 200);
  const muchos = Array.from({ length: 250 }, (_, i) => ev('10:07', { tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', ...NUL, ms: AHORA - i * MINUTO_MS }));
  assert.equal(armarFoto(entradaFicticia({ eventos: muchos })).eventos.length, 200);
});

/**
 * El maximo de eventos con detalle al tope y los items de bandeja con cuerpo lleno: pasa de 1 MiB. El armador ya no deja pasar texto (la foto
 * real pesa unos 40 KB y ese caso no se alcanza), asi que el objeto se arma DIRECTO para `serializar`, que sigue cortando el detalle.
 */
function fotoGrande() {
  const base = armarFoto(entradaFicticia());
  const eventos = Array.from({ length: MAXIMO_EVENTOS_FOTO }, (_, i) => ({
    ...base.eventos[0], hora: '10:00', tipo: 'MENSAJE', de: 'ceo_idc', para: 'lider', texto: `mensaje ${i}`, detalle: `${i}`.padEnd(TOPES.texto, 'ñ'),
  }));
  const item = { de: null, para: 'lider', fecha: 'f'.repeat(TOPES.fecha), titulo: 't'.repeat(TOPES.titulo), cuerpo: 'c'.repeat(TOPES.texto) };
  return { ...base, eventos, bandeja: Array.from({ length: TOPES.bandeja }, () => item) };
}

test('flujo: si la foto (armada directo, sin el armador) pasa de 1 MiB se cortan primero los detalle mas viejos, y la de entrada no cambia', () => {
  const foto = fotoGrande();
  const completa = Buffer.byteLength(`${JSON.stringify(foto)}\n`);
  assert.ok(completa > 1024 * 1024, `la prueba necesita una foto grande: ${completa}`);
  const r = serializar(foto);
  assert.equal(r.ok, true);
  assert.ok(r.valor.length <= 1024 * 1024);
  const salida = JSON.parse(r.valor.toString('utf8'));
  assert.equal(salida.eventos.length, 200);
  const sinDetalle = salida.eventos.map((e) => e.detalle === null);
  const primero = sinDetalle.indexOf(true);
  assert.ok(primero > 0, 'los mas nuevos conservan su detalle');
  assert.ok(sinDetalle.slice(primero).every(Boolean), 'se cortan desde el mas viejo hacia el mas nuevo, sin saltos');
  assert.equal(salida.eventos[0].detalle.length, 4000);
  assert.equal(foto.eventos[199].detalle.length, 4000, 'la foto de entrada no se muta');
  assert.deepEqual(salida.eventos.map((e) => e.texto), foto.eventos.map((e) => e.texto), 'los textos de una linea no se tocan');
});

test('flujo: una foto de menos de 1 MiB sale entera', () => {
  const r = serializar(armarFoto(entradaFicticia()));
  assert.equal(JSON.parse(r.valor.toString('utf8')).eventos.every((e) => e.detalle === null || e.detalle.length > 0), true);
});

test('flujo: CAIDA y RECUPERA salen con de en null (la pagina muestra vigia)', async () => {
  const { transicionesVigia } = await import('../../recolector/derivar.mjs');
  const caida = transicionesVigia({ caidoPrevio: {}, vigia: { pi: 2, bi: 0, piweb: 0, inversiones: 0 }, ahoraMs: AHORA });
  const recupera = transicionesVigia({ caidoPrevio: { pi: true }, vigia: { pi: 0, bi: 0, piweb: 0, inversiones: 0 }, ahoraMs: AHORA });
  assert.deepEqual([caida.eventos[0].tipo, caida.eventos[0].de], ['CAIDA', null]);
  assert.deepEqual([recupera.eventos[0].tipo, recupera.eventos[0].de], ['RECUPERA', null]);
  const foto = armarFoto(entradaFicticia({ eventos: [...caida.eventos, ...recupera.eventos] }));
  assert.deepEqual(foto.eventos.map((e) => e.de), [null, null]);
});
