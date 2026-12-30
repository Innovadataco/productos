// La compuerta del monitor le pasa a la lectura del TABLERO la punta de main de ODIN que la corrida ya leyo (`leidos.commits.puntas.odin`), para que el blame no la vuelva a leer;
// una punta que no tiene forma de sha no se pasa. La compuerta valida con el esquema `monitor-6` y rechaza un monitor armado con otro. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { congelar } from '../../recolector/resultado.mjs';

const AHORA = Date.parse('2027-03-18T16:00:00Z');
const PUNTA_ODIN = '7f3a9c1d52be0a46d8e1f3b5c7a9d2e4f6081b3c';
const leidos = (puntas) => congelar({
  bandeja: [], historial: [], commits: { commits: [], puntas }, despliegues: [],
  sesiones: { registros: [], mensajes: [], actividad: {} },
});
const deps = (extra = {}) => ({ entregarMonitor: async () => ({ ok: true }), ...extra });

test('leerTablero recibe la punta de ODIN que la corrida ya leyo', async () => {
  const vistas = [];
  const r = await compuertaMonitor({
    leidos: leidos({ codigo: 'c'.repeat(40), gestion: 'd'.repeat(40), odin: PUNTA_ODIN }), ahoraMs: AHORA,
    deps: deps({ leerTablero: async (ahoraMs, contexto) => { vistas.push([ahoraMs, contexto]); return { ok: true, valor: [] }; } }),
  });
  assert.equal(r.ok, true);
  assert.deepEqual(vistas, [[AHORA, { punta: PUNTA_ODIN }]]);
});

test('sin punta (ausente o con otra forma) se pasa null y el lector lee la suya', async () => {
  for (const puntas of [{}, { odin: 'no-es-un-sha' }, { odin: 7 }, undefined]) {
    const vistas = [];
    const r = await compuertaMonitor({ leidos: leidos(puntas), ahoraMs: AHORA, deps: deps({ leerTablero: async (_ahora, contexto) => { vistas.push(contexto); return { ok: true, valor: [] }; } }) });
    assert.equal(r.ok, true);
    assert.deepEqual(vistas, [{ punta: null }], JSON.stringify(puntas));
  }
});

test('un leerTablero que lanza no corta la corrida; el monitor sale y es monitor-6', async () => {
  const r = await compuertaMonitor({ leidos: leidos({ odin: PUNTA_ODIN }), ahoraMs: AHORA, deps: deps({ leerTablero: async () => { throw new Error('x'); } }) });
  assert.equal(r.ok, true);
  assert.equal(r.valor.monitor.esquema, 'monitor-6');
});

test('la compuerta real rechaza (paso 2, ESQUEMA) un monitor armado con el esquema monitor-5', async () => {
  const r = await compuertaMonitor({
    leidos: leidos({}), ahoraMs: AHORA,
    deps: deps({ derivarMonitor: () => ({ monitor: { esquema: 'monitor-5' }, historial: [] }) }),
  });
  assert.deepEqual({ ...r }, { ok: false, paso: 2, codigo: 'ESQUEMA' });
});
