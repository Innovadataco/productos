// Monitor 5 · borde del corte de 60 minutos (ACTIVO -> EN_PAUSA) en la derivacion de las filas de desarrollo ([008] Inversiones incluida) y de la etapa:
// justo antes (60 min menos 1 ms), en (60 min) y justo despues (60 min mas 1 ms). Un rol sin senal en 60 minutos deja la fila EN_PAUSA, sin agentes ni linea
// «ahora», pero su ULTIMA senal de etapa sigue saliendo con su antiguedad; y «en revision» cuenta solo la senal de sesion REVISION vigente (la misma regla de la hora, sin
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
const leidos = (registros, commits = [], despliegues = []) => congelar({
  bandeja: [], historial: [], commits: { commits }, despliegues,
  sesiones: { registros, mensajes: [], actividad: {} },
});
// Un despliegue de `inversiones` es el de la salud de [008] y uno de `cerebro` el ACTIVO de [009] (de ahi sale su etapa); la lista de eventos los lleva a los dos igual.
const monitor = (registros, commits, despliegues = []) => {
  const de = (producto) => despliegues.find((d) => d.producto === producto);
  return derivarMonitor({
    leidos: leidos(registros, commits, despliegues), ahoraMs: AHORA,
    version008: de('inversiones') === undefined ? null : { version: '7f3a9c1d52be', desplegadoMs: de('inversiones').ms },
    despliegueActivo: de('cerebro') === undefined ? null : { ms: de('cerebro').ms },
  }).monitor;
};
const PRODUCTO = { '008': 'inversiones', '009': 'cerebro' };
const fila = (m, id) => m.proyectos.find((p) => p.id === id);
const valida = (m) => { const r = validarMonitor(JSON.stringify(m)); assert.equal(r.ok, true, r.codigo); };

for (const proyecto of ['008', '009']) {
  for (const { nombre, edadMs, enPausa, haceMin } of BORDE) {
    test(`corte de 60 min · fila [${proyecto}] ${nombre}: estado, agentes y linea «ahora»`, () => {
      // Arrange: un solo rol con una sola senal de herramienta y de etapa, de esa edad
      const rol = proyecto === '008' ? 'fabrica_inv' : 'desarrollo_cerebro';
      // y un despliegue de la misma edad: la etapa sale del dato, no de la sesion
      const m = monitor([registro(proyecto, rol, edadMs, { CONSTRUYE: AHORA - edadMs })], [], [{ ms: AHORA - edadMs, producto: PRODUCTO[proyecto] }]);
      // Assert
      const f = fila(m, proyecto);
      assert.equal(f.estado, enPausa ? 'EN_PAUSA' : 'EN_CURSO');
      assert.equal(f.agentes, enPausa ? 0 : 1);
      assert.equal(f.ahora === null, enPausa, 'la linea «ahora» es solo de los ultimos 60 min');
      assert.deepEqual(f.etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: haceMin }, 'el ultimo dato NO se pierde en el corte: sale con su antiguedad');
      const sinDato = monitor([registro(proyecto, rol, edadMs, { CONSTRUYE: AHORA - edadMs })]);
      assert.deepEqual(fila(sinDato, proyecto).etapa, { valor: null, origen: 'sin_dato', hace_min: null }, 'la senal de sesion sola no da etapa');
      valida(m);
    });
  }
}

test('corte de 60 min · una fila EN_PAUSA con commits de las ultimas 24 h queda EN_CURSO (ACTIVO por commits), y con ellos la etapa sigue siendo la ultima senal', () => {
  // Arrange: [008] sin senal desde hace 60 min mas 1 ms, con un commit propio de hace 3 horas (posterior a su despliegue de hace 5)
  const commit = { repo: 'codigo', carpeta: '008-2026-INVERSIONES', autoSync: false, ms: AHORA - 3 * HORA_MS };
  const m = monitor([registro('008', 'fabrica_inv', ACTIVO_MS + MS, { PLAN: AHORA - ACTIVO_MS - MS })], [commit], [{ ms: AHORA - 5 * HORA_MS, producto: 'inversiones' }]);
  // Assert
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
  assert.equal(fila(m, '008').agentes, 0, 'el commit no es un agente');
  assert.equal(fila(m, '008').ahora, null);
  assert.deepEqual(fila(m, '008').etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: 180 }, 'la etapa es la del commit, no la de la senal PLAN de la sesion');
  valida(m);
});

test('corte de 60 min · «en revision» cuenta la REVISION vigente: a 60 min exactos si, y 60 min mas 1 ms ya no (como el estado de la fila)', () => {
  for (const { nombre, edadMs, enPausa } of BORDE) {
    const m = monitor([registro('009', 'desarrollo_cerebro', edadMs, { REVISION: AHORA - edadMs })]);
    assert.equal(m.contadores.en_revision, enPausa ? 0 : 1, nombre);
    assert.equal(fila(m, '009').etapa.valor, null, `${nombre}: la senal de sesion REVISION no es una etapa`);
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

test('corte de 60 min · una senal del futuro (reloj atrasado): la sesion cuenta, pero un despliegue futuro NO da etapa (2c: antes daba hace_min 0); a la hora exacta, hace_min 0', () => {
  const m = monitor([registro('008', 'fabrica_inv', -MINUTO_MS, { CONSTRUYE: AHORA + MINUTO_MS })], [], [{ ms: AHORA + MINUTO_MS, producto: 'inversiones' }]);
  assert.deepEqual(fila(m, '008').etapa, { valor: null, origen: 'sin_dato', hace_min: null });
  assert.equal(fila(m, '008').estado, 'EN_CURSO');
  valida(m);
  const exacto = monitor([], [], [{ ms: AHORA, producto: 'inversiones' }]);
  assert.equal(fila(exacto, '008').etapa.hace_min, 0);
  assert.equal(fila(exacto, '008').etapa.valor, 'DESPLIEGUE');
});
