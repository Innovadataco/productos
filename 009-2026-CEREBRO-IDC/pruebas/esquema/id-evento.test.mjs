// @ts-check
/**
 * `eventos[].id` del monitor: lo genera solo el recolector, asi que el validador lo cierra a lo que el recolector genera:
 * `e` y 2 o 3 cifras (monitor-eventos) o `ca` y de 3 a 9 caracteres base 36 (monitor-alertas). Texto de sesion, no. Datos inventados.
 */
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { HORA_MS } from '../../recolector/constantes.mjs';

const FIXTURE = fs.readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');

/** El fixture del contrato con el id del primer evento cambiado. @param {string} id */
function conId(id) {
  const m = JSON.parse(FIXTURE);
  m.eventos[0] = { ...m.eventos[0], id };
  return validarMonitor(JSON.stringify(m));
}

test('eventos[].id: los que genera el recolector pasan (e + 2 o 3 cifras; ca + base 36)', () => {
  for (const id of ['e09', 'e10', 'e001', 'e300', 'ca1abcd0', 'ca0zz9', 'cazzzzzzzzz']) assert.equal(conId(id).ok, true, id);
});

test('eventos[].id: texto de sesion, mayusculas, saltos de linea, vacio y largo se rechazan por FORMATO', () => {
  for (const id of ['SECRETO', 'ClaveXYZ1234', 'e1', 'e1234', 'E001', 'ca', 'cA1abcd0', 'ca1abcd0\n', 'e001\nx', '', 'x001', 'cazzzzzzzzzz']) {
    const r = conId(id);
    assert.equal(r.ok, false, JSON.stringify(id));
    assert.equal(r.codigo, 'FORMATO', JSON.stringify(id));
  }
});

test('eventos[].id: los ids reales de los dos generadores cumplen el patron', async () => {
  const { RE_ID_EVENTO } = await import('../../sitio/esquema/monitor-esquema.mjs');
  const ids = Array.from({ length: 300 }, (_, n) => `e${String(n + 1).padStart(3, '0')}`);
  for (const id of ids) assert.match(id, RE_ID_EVENTO, id);
  const alerta = (hora, indiceRol) => `ca${Math.floor(Date.parse(`${hora}:00:00Z`) / HORA_MS).toString(36)}${indiceRol}`;
  for (const hora of ['2026-12-28T10', '2030-01-01T00', '2040-06-15T23']) for (const i of [0, 1, 7, 8]) assert.match(alerta(hora, i), RE_ID_EVENTO, hora);
});
