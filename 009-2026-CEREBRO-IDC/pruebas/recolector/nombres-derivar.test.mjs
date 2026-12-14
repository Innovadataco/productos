// Un SESION_MSG sin destinatario conocido no debe volver invalida la foto (el esquema pide para_nombre en este tipo).
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventosSesion } from '../../recolector/derivar.mjs';
import { armarFoto, serializar } from '../../recolector/foto.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { entradaFicticia } from './apoyo/foto-ficticia.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');

test('derivar: un mensaje sin rol ni nombre de destinatario sale con para_nombre de texto y la foto es valida', () => {
  const eventos = eventosSesion({ mensajes: [{ ms: AHORA - 60 * 1000, de: 'lider', para: null, para_nombre: null, texto: 'sin destino conocido', detalle: null }], acciones: {} });
  assert.equal(typeof eventos[0].para_nombre, 'string');
  assert.ok(eventos[0].para_nombre.length > 0);
  const base = entradaFicticia();
  const foto = armarFoto({ ...base, eventos: [...eventos, ...base.eventos].slice(0, 9) });
  assert.equal(validarFoto(serializar(foto).valor.toString('utf8')).ok, true);
});
