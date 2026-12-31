// Equivalencia del `proyecto` de los eventos con la BASE (origin/main antes de monitor-6): con la misma entrada mezclada (commits, mensajes, items del historial y
// despliegues de 002, 006, 007, 008, 009, 010 y de nadie), cada evento de `monitor.json` lleva el mismo proyecto que producia la base (la lista del GOLDEN salio de ejecutar
// el armador de la base, extraido con `git archive origin/main`). Los de [008] siguen con proyecto «008» y SIN titulo; el historial sigue sin 008. UNICA diferencia con la base: el commit de [010] ahora SALE como evento COMMIT «010» (orden 30-12-C, frente 2).
// Todo en memoria y con datos inventados: no depende de git ni del sistema.
import test from 'node:test';
import assert from 'node:assert/strict';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { LEIDOS_MEZCLA, AHORA_MEZCLA } from './apoyo/eventos-mezcla.mjs';

/** [tipo, proyecto] de cada evento, del mas nuevo al mas viejo, tal como los daba la base con LEIDOS_MEZCLA, mas el commit de [010] (entre el despliegue de 008 y la tarea de 009). */
const GOLDEN_BASE = [
  ['DESPLIEGUE', '009'], ['SESION_MSG', '009'], ['MENSAJE', '009'], ['COMMIT', '009'], ['SESION_MSG', '008'], ['MENSAJE', '002'], ['SESION_MSG', '008'], ['COMMIT', '008'],
  ['MENSAJE', null], ['SESION_MSG', null], ['COMMIT', '002'], ['SESION_MSG', null], ['COMMIT', '006'], ['SESION_MSG', '009'], ['COMMIT', '007'], ['MENSAJE', null],
  ['DESPLIEGUE', '008'], ['COMMIT', '010'], ['TAREA', '009'], ['DESPLIEGUE', '002'], ['DESPLIEGUE', null], ['MENSAJE', null], ['MENSAJE', null],
];
const armar = () => derivarMonitor({ leidos: LEIDOS_MEZCLA, tablero: [], marcaDecide: null, ahoraMs: AHORA_MEZCLA });

test('el proyecto de cada evento sale IGUAL que en la base (008 incluido), con la entrada mezclada', () => {
  const { monitor } = armar();
  assert.deepEqual(monitor.eventos.map((e) => [e.tipo, e.proyecto]), GOLDEN_BASE);
});

test('los eventos de [008] llevan proyecto «008» y NINGUN titulo; y el monitor entero pasa por el validador real', () => {
  const { monitor } = armar();
  const de008 = monitor.eventos.filter((e) => e.proyecto === '008');
  assert.deepEqual(de008.map((e) => e.tipo), ['SESION_MSG', 'SESION_MSG', 'COMMIT', 'DESPLIEGUE']);
  assert.ok(de008.every((e) => e.titulo === null), 'ni la plantilla de despliegue');
  const r = validarMonitor(JSON.stringify(monitor));
  assert.equal(r.ok, true, r.codigo);
});

test('el historial sigue SIN 008 ni roles de Inversiones, y sin sus textos', () => {
  const { historial } = armar();
  assert.ok(historial.length > 0);
  assert.ok(historial.every((e) => e.proyecto !== '008' && e.rol !== 'fabrica_inv' && e.rol !== 'desarrollo_inv'));
  assert.ok(historial.every((e) => e.titulo === null || !/008|Inversiones/.test(e.titulo)));
});

test('[010] entra a la tira (orden 30-12-C): su commit sale con proyecto «010» y sin titulo; el item que lo nombra en su titulo sigue sin proyecto; solo los commits de los cinco productos mas el de 010', () => {
  const { monitor } = armar();
  assert.deepEqual(monitor.eventos.filter((e) => e.proyecto === '010').map((e) => [e.tipo, e.titulo, e.de, e.para]), [['COMMIT', null, null, null]]);
  assert.deepEqual(monitor.eventos.filter((e) => e.tipo === 'COMMIT').map((e) => e.proyecto), ['009', '008', '002', '006', '007', '010'], 'sin el de auto-sync, ni el de gestion, ni el de una carpeta inventada');
  assert.equal(monitor.eventos.filter((e) => e.tipo === 'MENSAJE' && e.proyecto === '010').length, 0, 'un mensaje que nombra «010» en su titulo no se atribuye a 010 (el titulo solo nombra 002, 006, 007, 008 o 009)');
});
