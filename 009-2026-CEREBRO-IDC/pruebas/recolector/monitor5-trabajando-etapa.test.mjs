// Monitor 5 (en rojo): «Trabajando» por rol, etapa con ultima senal vieja y despliegue de [008] (datos inventados, todo en memoria).
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { etapaDe } from '../../recolector/monitor-etapas.mjs';
import { MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const RECIENTE_MS = 47 * SEGUNDO_MS; // dentro de los 2 min de «Trabajando»
const FUERA_MS = 3 * MINUTO_MS; // fuera de los 2 min de «Trabajando»
const SENAL_VIEJA_MS = 90 * MINUTO_MS; // fuera de la ventana de 60 min
const DESPLIEGUE_MS = 5 * MINUTO_MS;

/** Un registro de sesion como lo arma `registrosDeSesiones`: un rol de Cerebro queda atribuido a [009]. */
const registro = (proyecto, rol, edadMs) => ({
  rol, proyecto, ms: AHORA - edadMs, etapas: {}, ahora: { ms: AHORA - edadMs, herramienta: 'Edit', objetivo: null },
});

const leidos = (extra = {}) => congelar({
  bandeja: [], historial: [], commits: { commits: [] }, despliegues: [],
  sesiones: { registros: [], mensajes: [], actividad: {} }, ...extra,
});
// El despliegue de producto `inversiones` es el de la salud de [008] (`version008`): de ahi sale su etapa; el de `cerebro` es el ACTIVO de [009] (`despliegueActivo`).
const derivar = (extra = {}) => {
  const de = (producto) => (extra.despliegues ?? []).find((d) => d.producto === producto);
  return derivarMonitor({
    leidos: leidos(extra), ahoraMs: AHORA,
    version008: de('inversiones') === undefined ? null : { version: '7f3a9c1d52be', desplegadoMs: de('inversiones').ms },
    despliegueActivo: de('cerebro') === undefined ? null : { ms: de('cerebro').ms },
  }).monitor;
};

test('trabajando cuenta todas las sesiones con rol activas hace menos de 2 min (Lider, CEO IDC y desarrollo), no solo las de un proyecto', () => {
  // Arrange: tres roles recientes (dos sin proyecto propio) y uno de hace 3 min
  const m = derivar({
    sesiones: {
      registros: [registro('009', 'desarrollo_cerebro', RECIENTE_MS)],
      mensajes: [],
      actividad: {
        lider: AHORA - RECIENTE_MS, ceo_idc: AHORA - RECIENTE_MS, desarrollo_cerebro: AHORA - RECIENTE_MS, fabrica_pi: AHORA - FUERA_MS,
      },
    },
  });
  // Act + Assert
  assert.equal(m.contadores.trabajando, 3);
});

test('etapaDe: sin dato en 60 min devuelve el ultimo despliegue con su antiguedad (edadMs) en vez de SIN_DATO; una sesion vieja sola no da etapa', () => {
  const registros = [{ rol: 'desarrollo_cerebro', proyecto: '009', ms: AHORA - SENAL_VIEJA_MS, etapas: { CONSTRUYE: AHORA - SENAL_VIEJA_MS }, ahora: null }];
  const r = etapaDe({ proyecto: '009', registros, commits: [], despliegues: [{ ms: AHORA - SENAL_VIEJA_MS, producto: 'cerebro' }], ahoraMs: AHORA });
  assert.equal(r.etapa, 'DESPLIEGUE');
  assert.equal(r.origen, 'dato');
  assert.equal(r.edadMs, SENAL_VIEJA_MS);
  assert.deepEqual(etapaDe({ proyecto: '009', registros, commits: [], despliegues: [], ahoraMs: AHORA }), { etapa: 'SIN_DATO', origen: 'sin_dato', edadMs: null });
});

test('etapaDe: un despliegue de hace 5 min atribuido a Inversiones da DESPLIEGUE con origen dato en [008], igual que en [009]', () => {
  const r = etapaDe({ proyecto: '008', registros: [], commits: [], despliegues: [{ ms: AHORA - DESPLIEGUE_MS, producto: 'inversiones' }], ahoraMs: AHORA });
  assert.deepEqual([r.etapa, r.origen], ['DESPLIEGUE', 'dato']);
});

test('monitor: la fila de [008] con un despliegue de producto inversiones de hace 5 min lleva etapa DESPLIEGUE, origen dato y hace_min 5', () => {
  const m = derivar({ despliegues: [{ ms: AHORA - DESPLIEGUE_MS, producto: 'inversiones' }] });
  const fila008 = m.proyectos.find((p) => p.id === '008');
  assert.deepEqual(fila008.etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: DESPLIEGUE_MS / MINUTO_MS });
});
