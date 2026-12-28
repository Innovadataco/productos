// Monitor 5 · la fecha de cada fila del monitor es la de «actualizado dd-mm» (lo primero de la celda Estado del TABLERO),
// y la fecha del hito (columna Fecha) va aparte, en `hito`. Todo con un TABLERO ficticio y datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 9, minuto: 14 });
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |';
const FIXTURE = fs.readFileSync(new URL('../sitio/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const HITO_PRUEBA = '2026-12-10';

/** Un TABLERO ficticio con las filas dadas bajo la cabecera real. */
const tablero = (...filas) => ['# TABLERO ficticio', '', CABECERA, ...filas].join('\n');
const filaIdc = (estado, fecha) => `| IDC | [009] Cerebro de ejemplo | ${estado} | Hito de ejemplo | ${fecha} | — | x |`;
const unica = (texto) => {
  const filas = parsearTablero(texto, { ahoraMs: AHORA });
  assert.equal(filas.length, 1, 'el TABLERO de prueba tiene una sola fila');
  return filas[0];
};

/** El fixture del contrato (inventado) con un cambio en la fila del proyecto 009. */
const monitorConProyecto = (cambio) => {
  const base = JSON.parse(FIXTURE);
  base.proyectos = base.proyectos.map((p) => (p.id === '009' ? { ...p, ...cambio } : p));
  return JSON.stringify(base);
};

test('fecha de la fila: si la celda Estado abre con «27-12 · en curso», fecha es 2026-12-27 y el hito (columna Fecha 10-12) va aparte', () => {
  // Arrange
  const texto = tablero(filaIdc('27-12 · en curso', '10-12'));
  // Act
  const fila = unica(texto);
  // Assert
  assert.equal(fila.fecha, '2026-12-27', 'la fecha es la de «actualizado», no la del hito');
  assert.equal(fila.hito, HITO_PRUEBA, 'la fecha del hito queda en su propio campo');
  assert.equal(fila.estado, 'EN_CURSO', 'la fecha que abre la celda no cambia el estado');
});

test('fecha de la fila: si la celda Estado no abre con una fecha, fecha cae a la del hito y hito la repite, sin null', () => {
  // Arrange: sin fecha, y con una fecha que no abre la celda (no cuenta como «actualizado»)
  const sinFecha = tablero(filaIdc('En curso: detalle de ejemplo', '10-12'));
  const fechaAlMedio = tablero(filaIdc('**En pausa** (Persona, 17-dic) · detalle', '10-12'));
  // Act
  const a = unica(sinFecha);
  const b = unica(fechaAlMedio);
  // Assert
  assert.equal(a.fecha, HITO_PRUEBA);
  assert.equal(a.hito, HITO_PRUEBA);
  assert.equal(b.fecha, HITO_PRUEBA, 'una fecha dentro de la celda, pero que no la abre, no se toma');
  assert.equal(b.hito, HITO_PRUEBA);
});

test('fecha de la fila: sin fecha en el Estado ni en el hito, fecha y hito son null y la fila no se rompe ni se pierde', () => {
  // Arrange
  const texto = tablero(filaIdc('En curso: detalle de ejemplo', '—'));
  // Act
  const fila = unica(texto);
  // Assert
  assert.equal(fila.fecha, null);
  assert.equal(fila.hito, null);
  assert.equal(fila.titulo, 'Cerebro de ejemplo');
});

test('contrato: validarMonitor acepta en una fila de proyecto el campo hito, con AAAA-MM-DD o con null', () => {
  // Arrange
  const conFecha = monitorConProyecto({ hito: HITO_PRUEBA });
  const sinHito = monitorConProyecto({ hito: null });
  // Act
  const r1 = validarMonitor(conFecha);
  const r2 = validarMonitor(sinHito);
  // Assert
  assert.equal(r1.ok, true, `hito con fecha: ${r1.codigo}`);
  assert.equal(r2.ok, true, `hito null: ${r2.codigo}`);
});

test('contrato: un hito que no es AAAA-MM-DD ni null se rechaza con FORMATO o TIPO', () => {
  // Arrange
  const texto = monitorConProyecto({ hito: '10-12' });
  const numero = monitorConProyecto({ hito: 7 });
  // Act
  const r1 = validarMonitor(texto);
  const r2 = validarMonitor(numero);
  // Assert
  assert.equal(r1.codigo, 'FORMATO');
  assert.equal(r2.codigo, 'TIPO');
});
