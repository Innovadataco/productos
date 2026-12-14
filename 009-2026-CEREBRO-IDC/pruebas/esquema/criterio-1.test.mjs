// Criterio 1 de ESPECIFICACION §7: siete rechazos y una foto válida, desde el texto crudo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, conCambio, rellenarA } from './apoyo.mjs';

const rechaza = (texto, codigo) =>
  assert.deepEqual(validarFoto(texto), { ok: false, codigo });

test('criterio 1: la foto ficticia de FORMA §10 pasa', () => {
  const r = validarFoto(fotoTexto());
  assert.equal(r.ok, true);
});

test('criterio 1: campo de más (cabecera.extra y __proto__ en un evento) -> CAMPO', () => {
  rechaza(conCambio((f) => { f.cabecera.extra = 1; }), 'CAMPO');
  const crudo = fotoTexto().replace('"cantidad": 2}', '"cantidad": 2, "__proto__": 1}');
  assert.notEqual(crudo, fotoTexto());
  rechaza(crudo, 'CAMPO');
});

test('criterio 1: texto fuera de lista (estado_general "OK") -> LISTA', () => {
  rechaza(conCambio((f) => { f.cabecera.estado_general = 'OK'; }), 'LISTA');
});

test('criterio 1: combinación no admitida (COMMIT con repo null) -> CONDICION', () => {
  rechaza(conCambio((f) => { f.eventos[0].repo = null; }), 'CONDICION');
});

test('criterio 1: número fuera de rango (bandeja_abiertos 100) -> RANGO', () => {
  rechaza(conCambio((f) => { f.cabecera.bandeja_abiertos = 100; }), 'RANGO');
});

test('criterio 1: clave duplicada ("esquema" dos veces) -> DUPLICADA', () => {
  const crudo = fotoTexto().replace('{\n', '{\n  "esquema": "cerebro-1",\n');
  rechaza(crudo, 'DUPLICADA');
});

test('criterio 1: fuera de ASCII (ancho completo en hora, crudo y con escape) -> NO_ASCII', () => {
  rechaza(conCambio((f) => { f.eventos[0].hora = '１０:１５'; }), 'NO_ASCII');
  const escapado = fotoTexto().replace('"10:15"', '"\\uff11\\uff10:15"');
  assert.match(escapado, /\\uff11/);
  rechaza(escapado, 'NO_ASCII');
});

test('criterio 1: más de 64 KB (65 537 bytes) -> TAMANO', () => {
  rechaza(rellenarA(fotoTexto(), 65537), 'TAMANO');
});

test('criterio 1: control, exactamente 65 536 bytes pasa', () => {
  const texto = rellenarA(fotoTexto(), 65536);
  assert.equal(texto.length, 65536);
  assert.equal(validarFoto(texto).ok, true);
});
