// Monitor 5 · el recolector entrega la serie de los ULTIMOS 60 MINUTOS, minuto a minuto (`tokens.ultimos_60_min`),
// para que la curva de la pagina no nazca vacia. Transcripciones y fixture inventados; nada del disco real.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import { linea, montar } from './apoyo/transcripciones-tokens.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 17, hora: 14, minuto: 30 });
const MINUTOS = 60;
const FIXTURE = fs.readFileSync(new URL('../sitio/fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const esEnteroNoNegativo = (v) => Number.isInteger(v) && v >= 0;
const suma = (xs) => xs.reduce((a, b) => a + b, 0);

/** Una respuesta inventada de `n` tokens de salida, `minutosAntes` antes de AHORA. */
const respuesta = (minutosAntes, n, id) => linea({ ms: AHORA - minutosAntes * MINUTO_MS, id: `msg_${id}`, req: `req_${id}`, uso: [n, 0, 0, 0] });

/** El campo `tokens` que entrega el contador real sobre transcripciones inventadas. */
async function tokensDe(raiz, lineas) {
  montar(raiz, [{ conv: 'conv-serie', lineas }], AHORA);
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA });
  await contador.esperarPrimeraPasada();
  const t = await contador.leer(AHORA);
  contador.detener();
  return t;
}

/** El fixture del contrato (inventado) con `ultimos_60_min` puesto; la serie es la dada. */
const monitorConSerie = (serie) => {
  const base = JSON.parse(FIXTURE);
  base.tokens = { ...base.tokens, ultimos_60_min: serie };
  return JSON.stringify(base);
};
/** Una serie valida: ascendente y, en los ultimos 5 minutos, el valor de `ahora_por_minuto` del fixture. */
const serieValida = () => {
  const { ahora_por_minuto: ahora } = JSON.parse(FIXTURE).tokens;
  return Array.from({ length: MINUTOS }, (_, i) => (i >= MINUTOS - 5 ? ahora : 7 * i + 3));
};
const codigoCon = (serie) => validarMonitor(monitorConSerie(serie)).codigo;

test('recolector: con respuestas en 3 minutos distintos de la ultima hora, ultimos_60_min trae 60 enteros >= 0, el ultimo es el minuto actual y la suma es la de las respuestas', async () => {
  await conTemporal(async (raiz) => {
    // Arrange: minuto actual (0), hace 7 y hace 41; una de hace 75 queda fuera de la hora
    const lineas = [respuesta(0, 11, 'a'), respuesta(7, 23, 'b'), respuesta(41, 37, 'c'), respuesta(75, 59, 'd')];
    // Act
    const t = await tokensDe(raiz, lineas);
    // Assert
    const serie = t.ultimos_60_min;
    assert.ok(Array.isArray(serie), 'tokens trae ultimos_60_min');
    assert.equal(serie.length, MINUTOS, 'uno por minuto, exactamente 60');
    assert.ok(serie.every(esEnteroNoNegativo), 'todos enteros >= 0');
    assert.equal(serie[MINUTOS - 1], 11, 'el ultimo es el minuto actual');
    assert.equal(serie[MINUTOS - 1 - 7], 23, 'hace 7 minutos');
    assert.equal(serie[MINUTOS - 1 - 41], 37, 'hace 41 minutos');
    assert.equal(suma(serie), 11 + 23 + 37, 'suma de las respuestas de la hora; la de hace 75 minutos no entra');
  });
});

test('recolector: sin respuestas en la ultima hora, ultimos_60_min son 60 ceros y no falta ni sobra ningun minuto', async () => {
  await conTemporal(async (raiz) => {
    // Arrange: una sola respuesta, de hace mas de una hora
    const lineas = [respuesta(90, 13, 'e')];
    // Act
    const t = await tokensDe(raiz, lineas);
    // Assert
    assert.ok(Array.isArray(t.ultimos_60_min), 'tokens trae ultimos_60_min');
    assert.deepEqual(t.ultimos_60_min, Array.from({ length: MINUTOS }, () => 0));
  });
});

test('contrato: validarMonitor acepta tokens.ultimos_60_min con 60 enteros', () => {
  // Arrange
  const texto = monitorConSerie(serieValida());
  // Act
  const r = validarMonitor(texto);
  // Assert
  assert.equal(r.ok, true, r.codigo);
  assert.equal(r.monitor.tokens.ultimos_60_min.length, MINUTOS);
});

test('contrato: validarMonitor rechaza una serie de 59 o de 61 valores con RANGO', () => {
  // Arrange
  const corta = serieValida().slice(1);
  const larga = [...serieValida(), 1];
  // Act / Assert
  assert.equal(corta.length, MINUTOS - 1);
  assert.equal(codigoCon(corta), 'RANGO');
  assert.equal(larga.length, MINUTOS + 1);
  assert.equal(codigoCon(larga), 'RANGO');
});

test('contrato: validarMonitor rechaza un negativo (RANGO) y un no entero (TIPO) dentro de la serie', () => {
  // Arrange
  const conNegativo = serieValida().map((v, i) => (i === 10 ? -1 : v));
  const conDecimal = serieValida().map((v, i) => (i === 10 ? 1.5 : v));
  // Act / Assert
  assert.equal(codigoCon(conNegativo), 'RANGO');
  assert.equal(codigoCon(conDecimal), 'TIPO');
});
