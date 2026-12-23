// Opciones de línea de comandos de los tokens por rol: --alerta-veces, --historia-tokens, --historia-hora y --reconstruir-tokens.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leerConfig, OPCIONES } from '../../recolector/config.mjs';

const BASE = OPCIONES.flatMap((o) => [o, `/ruta/inventada${o}`]);
const con = (...extra) => leerConfig([...BASE, ...extra]);
const FALLA = { ok: false, codigo: 'CONFIG' };

test('sin las opciones nuevas la configuración no trae claves de más (alertas con su valor por omisión en quien la usa)', () => {
  const r = leerConfig(BASE);
  assert.equal(r.ok, true);
  for (const clave of ['alertaVeces', 'historiaTokens', 'historiaHora', 'reconstruirTokens']) assert.equal(Object.hasOwn(r.valor, clave), false, clave);
});

test('--alerta-veces: entero de 2 a 1000, una sola vez; todo lo demás es CONFIG', () => {
  assert.equal(con('--alerta-veces', '5').valor.alertaVeces, 5);
  assert.equal(con('--alerta-veces', '2').valor.alertaVeces, 2);
  assert.equal(con('--alerta-veces', '1000').valor.alertaVeces, 1000);
  for (const malo of ['1', '0', '-5', '2.5', '5x', '', ' 5', '05', '1001', '9999', '1e3', 'cinco', '+5']) {
    assert.deepEqual({ ...con('--alerta-veces', malo) }, FALLA, JSON.stringify(malo));
  }
  assert.deepEqual({ ...con('--alerta-veces', '5', '--alerta-veces', '6') }, FALLA, 'repetida');
});

test('--historia-tokens y --historia-hora: ruta absoluta limpia, una sola vez', () => {
  const r = con('--historia-tokens', '/estado/dia.jsonl', '--historia-hora', '/estado/hora.jsonl');
  assert.equal(r.valor.historiaTokens, '/estado/dia.jsonl');
  assert.equal(r.valor.historiaHora, '/estado/hora.jsonl');
  for (const opcion of ['--historia-tokens', '--historia-hora']) {
    for (const malo of ['relativa', '', '/a/../b', '~/x', '/x\n', 'a\0b']) assert.deepEqual({ ...con(opcion, malo) }, FALLA, `${opcion} ${JSON.stringify(malo)}`);
    assert.deepEqual({ ...con(opcion, '/a', opcion, '/b') }, FALLA, `${opcion} repetida`);
  }
});

test('--reconstruir-tokens: una fecha AAAA-MM-DD que existe, una sola vez', () => {
  assert.equal(con('--reconstruir-tokens', '2026-12-17').valor.reconstruirTokens, '2026-12-17');
  for (const malo of ['2026-12-32', '2026-02-30', '2026-13-01', '17-12-2026', '2026-1-1', 'ayer', '', '2026-12-17T00:00']) {
    assert.deepEqual({ ...con('--reconstruir-tokens', malo) }, FALLA, JSON.stringify(malo));
  }
  assert.deepEqual({ ...con('--reconstruir-tokens', '2026-12-17', '--reconstruir-tokens', '2026-12-18') }, FALLA, 'repetida');
});
