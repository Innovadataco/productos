// Criterio 1 de ESPECIFICACION (cerebro-2): siete rechazos de forma y una foto válida, desde el texto crudo.
// El texto libre ya no se filtra: lo que cambia respecto de cerebro-1 es que ASCII y 64 KB dejaron de ser rechazo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, conCambio, rellenarA } from './apoyo.mjs';

const MIB = 1024 * 1024;
const rechaza = (texto, codigo) =>
  assert.deepEqual(validarFoto(texto), { ok: false, codigo });

test('criterio 1: la foto ficticia pasa', () => {
  assert.equal(validarFoto(fotoTexto()).ok, true);
});

test('criterio 1: campo de más (cabecera.extra y __proto__ en un evento) -> CAMPO', () => {
  rechaza(conCambio((f) => { f.cabecera.extra = 1; }), 'CAMPO');
  const crudo = fotoTexto().replace('"cantidad": 2,', '"cantidad": 2, "__proto__": 1,');
  assert.notEqual(crudo, fotoTexto());
  rechaza(crudo, 'CAMPO');
});

test('criterio 1: estado calculado fuera de lista (estado_general "OK") -> LISTA', () => {
  rechaza(conCambio((f) => { f.cabecera.estado_general = 'OK'; }), 'LISTA');
});

test('criterio 1: combinación no admitida (COMMIT con repo null) -> CONDICION', () => {
  rechaza(conCambio((f) => { f.eventos[1].repo = null; }), 'CONDICION');
});

test('criterio 1: número o largo fuera de rango (bandeja_abiertos sobre el tope, fecha sobre el tope) -> RANGO', () => {
  rechaza(conCambio((f) => { f.cabecera.bandeja_abiertos = 100; }), 'RANGO');
  rechaza(conCambio((f) => { f.bandeja[0].fecha = 'x'.repeat(41); }), 'RANGO'); // el titulo ya no lleva texto: el tope que queda es el de la fecha
});

test('criterio 1: clave duplicada ("esquema" dos veces) -> DUPLICADA', () => {
  rechaza(fotoTexto().replace('{\n', '{\n  "esquema": "cerebro-2",\n'), 'DUPLICADA');
});

test('criterio 1: otra versión del esquema (cerebro-1) -> ESQUEMA', () => {
  rechaza(conCambio((f) => { f.esquema = 'cerebro-1'; }), 'ESQUEMA');
});

test('criterio 1: más de 1 MiB -> TAMANO; justo 1 MiB, pasa', () => {
  rechaza(rellenarA(fotoTexto(), MIB + 1), 'TAMANO');
  const exacto = fotoTexto() + ' '.repeat(MIB - Buffer.byteLength(fotoTexto()));
  assert.equal(Buffer.byteLength(exacto), MIB);
  assert.equal(validarFoto(exacto).ok, true);
});

test('criterio 1: lo que ya no se rechaza: fuera de ASCII y comillas en lo que sigue siendo texto (fecha), 64 KB; el texto de sesión sí se rechaza', () => {
  assert.equal(validarFoto(conCambio((f) => { f.bandeja[0].fecha = 'ñandú “x” <b>'; })).ok, true);
  assert.equal(validarFoto(conCambio((f) => { f.bandeja[0].titulo = 'ñandú “x” <script>1</script>'; })).ok, false);
  assert.equal(validarFoto(fotoTexto() + ' '.repeat(70000)).ok, true);
});
