// Monitor 5 · borde del corte de 60 minutos (ACTIVO -> EN_PAUSA) en la derivacion de las filas de desarrollo ([008] Inversiones incluida) y de la etapa:
// justo antes (60 min menos 1 ms), en (60 min) y justo despues (60 min mas 1 ms). Un rol sin senal en 60 minutos deja la fila EN_PAUSA, sin agentes ni linea
// «ahora», pero su ULTIMA senal de etapa sigue saliendo con su antiguedad; y «en revision» cuenta solo la etapa vigente (la misma regla de la hora, sin
// esperar al minuto entero siguiente). Datos inventados, todo en memoria.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { MINUTO_MS, HORA_MS, ACTIVO_MS, TRABAJANDO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = Date.parse('2027-02-10T16:00:00Z');
const MS = 1;
/** Los tres instantes del borde, por la edad de la ultima senal. */
const BORDE = Object.freeze([
  { nombre: 'justo antes (60 min menos 1 ms)', edadMs: ACTIVO_MS - MS, enPausa: false, haceMin: 59 },
  { nombre: 'en el corte (60 min)', edadMs: ACTIVO_MS, enPausa: false, haceMin: 60 },
  { nombre: 'justo despues (60 min mas 1 ms)', edadMs: ACTIVO_MS + MS, enPausa: true, haceMin: 60 },
]);

const registro = (proyecto, rol, edadMs, etapas = {}) => ({
  rol, proyecto, ms: AHORA - edadMs, etapas, ahora: { ms: AHORA - edadMs, herramienta: 'Edit', objetivo: null },
});
const leidos = (registros, commits = []) => congelar({
  bandeja: [], historial: [], commits: { commits }, despliegues: [],
  sesiones: { registros, mensajes: [], actividad: {} },
});
const monitor = (registros, commits) => derivarMonitor({ leidos: leidos(registros, commits), ahoraMs: AHORA }).monitor;
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };

for (const proyecto of ['008', '009']) {
  for (const { nombre, edadMs, enPausa, haceMin } of BORDE) {
    test(`corte de 60 min · fila [${proyecto}] ${nombre}: estado, agentes y linea «ahora»`, () => {
      // Arrange: un solo rol con una sola senal de herramienta y de etapa, de esa edad
      const rol = proyecto === '008' ? 'fabrica_inv' : 'desarrollo_cerebro';
      const m = monitor([registro(proyecto, rol, edadMs, { CONSTRUYE: AHORA - edadMs })]);
      // Assert
      const f = fila(m, proyecto);
      assert.equal(f.estado, enPausa ? 'EN_PAUSA' : 'EN_CURSO');
      assert.equal(f.agentes, enPausa ? 0 : 1);
      assert.equal(f.ahora === null, enPausa, 'la linea «ahora» es solo de los ultimos 60 min');
      assert.deepEqual(f.etapa, { valor: 'CONSTRUYE', origen: 'inferido', hace_min: haceMin }, 'la ultima senal NO se pierde en el corte: sale con su antiguedad');
      valida(m);
    });
  }
}

test('corte de 60 min · una fila EN_PAUSA con commits de las ultimas 24 h queda EN_CURSO (ACTIVO por commits), y con ellos la etapa sigue siendo la ultima senal', () => {
  // Arrange: [008] sin senal desde hace 60 min mas 1 ms, con un commit propio de hace 3 horas
  const commit = { repo: 'codigo', carpeta: '008-2026-INVERSIONES', autoSync: false, ms: AHORA - 3 * HORA_MS };
  const m = monitor([registro('008', 'fabrica_inv', ACTIVO_MS + MS, { PLAN: AHORA - ACTIVO_MS - MS })], [commit]);
  // Assert
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
  assert.equal(fila(m, '008').agentes, 0, 'el commit no es un agente');
  assert.equal(fila(m, '008').ahora, null);
  valida(m);
});

test('corte de 60 min · «en revision» cuenta la REVISION vigente: a 60 min exactos si, y 60 min mas 1 ms ya no (como el estado de la fila)', () => {
  for (const { nombre, edadMs, enPausa } of BORDE) {
    const m = monitor([registro('009', 'desarrollo_cerebro', edadMs, { REVISION: AHORA - edadMs })]);
    assert.equal(m.contadores.en_revision, enPausa ? 0 : 1, nombre);
    assert.equal(fila(m, '009').etapa.valor, 'REVISION', `${nombre}: la fila conserva su etapa y su antiguedad`);
    valida(m);
  }
});

test('corte de 60 min · el estado ACTIVO (de 2 a 60 min) y TRABAJANDO (menos de 2 min) tampoco cambian en sus bordes de 2 min', () => {
  const casos = [
    { edadMs: TRABAJANDO_MS - MS, trabajando: 1 },
    { edadMs: TRABAJANDO_MS, trabajando: 0 },
  ];
  for (const { edadMs, trabajando } of casos) {
    const m = monitor([registro('008', 'fabrica_inv', edadMs)]);
    assert.equal(m.contadores.trabajando, trabajando, `edad ${edadMs} ms`);
    assert.equal(fila(m, '008').estado, 'EN_CURSO', 'sigue en curso: ACTIVO');
    valida(m);
  }
});

test('corte de 60 min · una senal del futuro (reloj atrasado) cuenta como de este instante: TRABAJANDO, hace_min 0, nunca negativo', () => {
  const m = monitor([registro('008', 'fabrica_inv', -MINUTO_MS, { CONSTRUYE: AHORA + MINUTO_MS })]);
  assert.equal(fila(m, '008').etapa.hace_min, 0);
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
  valida(m);
});
