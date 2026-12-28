/**
 * monitor-5 · el estado de una tarea programada no se mide con la ventana de las sesiones de los roles.
 * Síntoma: la caja de la Auditoría sale «EN PAUSA» a los 84 minutos de su corrida, porque `armarNodos` le aplica `estadoRol` (60 min);
 * una tarea diaria pasaría casi todo el día «EN PAUSA» aunque corrió a su hora. Qué estado ocupa su lugar lo cierra la Fábrica en el
 * cerrado de la foto cerebro-2: dentro de su ciclo diario NUNCA es `EN_PAUSA` (decisión: el estado de actividad de las sesiones y,
 * pasada la hora, `ACTIVO`) y una tarea sin corrida alguna o con la última corrida de hace más de un día queda `SIN_DATO`
 * (ya está en la lista `estado_rol`; la caja de la página dice «sin dato»). Datos inventados.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { armarFoto } from '../../recolector/foto.mjs';
import { MINUTO_MS, HORA_MS, DIA_MS } from '../../recolector/constantes.mjs';
import { AHORA, entradaFicticia } from './apoyo/foto-ficticia.mjs';

const TAREAS = ['auditoria', 'parte_diario'];
/** La corrida del caso del síntoma: hace 84 minutos (la hora actual de la foto ficticia menos 84 minutos). */
const HACE_84_MIN = 84 * MINUTO_MS;
/** Una corrida diaria que lleva casi todo el día sin repetirse, y otra ya pasada de un día. */
const HACE_23_H = 23 * HORA_MS;
const HACE_MAS_DE_UN_DIA = DIA_MS + 2 * HORA_MS + 17 * MINUTO_MS;

/** Una tarea cuya última corrida fue hace `edadMs`; `accion` es la que la foto muestra como «última corrida». */
const corrida = (edadMs) => {
  const ms = AHORA - edadMs;
  return { ms, accion: { ms, texto: 'Corrió la tarea de ejemplo.' } };
};
/** Arma la foto ficticia con las tareas dadas y devuelve sus nodos. */
const nodosCon = (tareas) => armarFoto(entradaFicticia({ tareas })).nodos;

test('una tarea programada que corrió hace 84 minutos no queda EN_PAUSA (la ventana de 60 minutos es la de las sesiones, no la suya)', () => {
  for (const tarea of TAREAS) {
    // Arrange
    const tareas = { [tarea]: corrida(HACE_84_MIN) };
    // Act
    const nodo = nodosCon(tareas)[tarea];
    // Assert
    assert.notEqual(nodo.estado, 'EN_PAUSA', `${tarea}: corrió hace 84 minutos`);
  }
});

test('una tarea diaria que corrió hace 23 horas tampoco queda EN_PAUSA', () => {
  for (const tarea of TAREAS) {
    const nodo = nodosCon({ [tarea]: corrida(HACE_23_H) })[tarea];
    assert.notEqual(nodo.estado, 'EN_PAUSA', `${tarea}: corrió hace 23 horas`);
  }
});

test('la hora de la última corrida sigue saliendo en la caja de la tarea, con el estado que tenga', () => {
  const ejecucion = corrida(HACE_84_MIN);
  const nodo = nodosCon({ auditoria: ejecucion }).auditoria;
  assert.equal(nodo.ultima_hora, '08:56', 'hace 84 minutos de las 10:20 de Bogotá');
  assert.equal(nodo.ultima_texto, null, 'el texto de la acción no sale en la foto');
});

test('una tarea programada que corrió hace 84 minutos o hace 23 horas queda ACTIVO (pasada la hora de las sesiones, no EN_PAUSA)', () => {
  for (const tarea of TAREAS) {
    for (const edadMs of [HACE_84_MIN, HACE_23_H]) {
      assert.equal(nodosCon({ [tarea]: corrida(edadMs) })[tarea].estado, 'ACTIVO', `${tarea}: corrió hace ${edadMs / MINUTO_MS} minutos`);
    }
  }
});

test('una tarea que corrió hace menos de 2 minutos queda TRABAJANDO (el estado de actividad de las sesiones, no una pausa)', () => {
  for (const tarea of TAREAS) {
    assert.equal(nodosCon({ [tarea]: corrida(MINUTO_MS) })[tarea].estado, 'TRABAJANDO', tarea);
  }
});

test('una tarea cuya última corrida fue hace más de un día queda SIN_DATO (conserva la hora de su última corrida; el texto no sale)', () => {
  for (const tarea of TAREAS) {
    const nodo = nodosCon({ [tarea]: corrida(HACE_MAS_DE_UN_DIA) })[tarea];
    assert.equal(nodo.estado, 'SIN_DATO', `${tarea}: sin corrida desde hace más de un día`);
    assert.equal(nodo.ultima_texto, null, `${tarea}: el texto de la última corrida no sale`);
    assert.notEqual(nodo.ultima_hora, null, `${tarea}: la hora de la última corrida sigue visible`);
  }
});

test('el límite: una corrida de exactamente un día todavía es de su ciclo (ACTIVO) y un minuto más es SIN_DATO', () => {
  for (const tarea of TAREAS) {
    assert.equal(nodosCon({ [tarea]: corrida(DIA_MS) })[tarea].estado, 'ACTIVO', `${tarea}: exactamente un día`);
    assert.equal(nodosCon({ [tarea]: corrida(DIA_MS + MINUTO_MS) })[tarea].estado, 'SIN_DATO', `${tarea}: un día y un minuto`);
  }
});

test('contraste: una tarea sin ninguna corrida registrada queda SIN_DATO, sin hora ni texto', () => {
  const nodos = nodosCon({});
  for (const tarea of TAREAS) {
    assert.equal(nodos[tarea].estado, 'SIN_DATO', tarea);
    assert.equal(nodos[tarea].ultima_hora, null, tarea);
    assert.equal(nodos[tarea].ultima_texto, null, tarea);
  }
});
