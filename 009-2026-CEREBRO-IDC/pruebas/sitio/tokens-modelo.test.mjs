// @ts-check
/** Modelo del panel de tokens: la cifra «Ahora», las columnas por hora y por día, la composición y la curva en memoria. Datos del fixture inventado. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leerMonitor } from '../../sitio/app/monitor-modelo.mjs';
import {
  estadoTokens, textoAhora, modeloPanel, pasoDe, agregarLectura, sembrarSerie, trazoChispa, SERIE_VACIA, TOPE_SERIE, ANCHO_CHISPA, ALTO_CHISPA,
} from '../../sitio/app/tokens-modelo.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const MIL = 10 ** 3;
/** @param {(o: any) => void} [mutar] @returns {any} */
const monitor = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); const r = leerMonitor(JSON.stringify(o)); assert.equal(r.ok, true); return /** @type {any} */ (r).monitor; };

test('estadoTokens y textoAhora: con dato la cifra completa; calculando dice «calculando…» y sin dato «sin dato»; nunca 0 inventado', () => {
  assert.equal(estadoTokens(monitor().tokens), 'dato');
  assert.equal(textoAhora(monitor().tokens), '284.000');
  assert.equal(estadoTokens(monitor((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; }).tokens), 'calculando');
  assert.equal(textoAhora(monitor((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; }).tokens), 'calculando…');
  assert.equal(estadoTokens(null), 'sin-dato');
  assert.equal(textoAhora(null), 'sin dato');
  assert.equal(textoAhora(undefined), 'sin dato');
});

test('textoAhora: un 0 real, con dato, se escribe 0 (es una medición, no la falta de ella)', () => {
  assert.equal(textoAhora(monitor((o) => { o.tokens.ahora_por_minuto = 0; }).tokens), '0');
});

test('pasoDe: de 0 a 100 en pasos enteros, topado, y lo que no es número es 0', () => {
  assert.equal(pasoDe(0), 0);
  assert.equal(pasoDe(0.5), 1);
  assert.equal(pasoDe(37.4), 37);
  assert.equal(pasoDe(100), 100);
  assert.equal(pasoDe(250), 100);
  for (const raro of [-3, NaN, Infinity, null, undefined, '5']) assert.equal(pasoDe(/** @type {any} */ (raro)), 0, String(raro));
});

test('modeloPanel «hoy»: 24 columnas, la hora de Bogotá de `generado` es la actual, las anteriores quedan hechas y las que vienen sin pintar', () => {
  const m = monitor();
  const hoy = modeloPanel(m.tokens, m.generado).hoy;
  assert.equal(hoy.columnas.length, 24);
  assert.equal(hoy.columnas[23].clase, 'actual');
  assert.ok(hoy.columnas.slice(0, 23).every((c) => c.clase === 'hecha'));
  assert.equal(hoy.total, '5,0 M');
  assert.equal(hoy.transcurrido, 100, '23:59 de 24 h redondea a 100');
  const otro = modeloPanel(m.tokens, '2026-12-17T06:30:00-05:00').hoy;
  assert.equal(otro.columnas[6].clase, 'actual');
  assert.equal(otro.columnas[7].clase, '');
  assert.equal(otro.transcurrido, 27, '06:30 es el 27 % del día');
});

test('modeloPanel «hoy»: la altura va del 6 % (si hay consumo) al 100 % (la hora mayor); una hora en cero ya pasada marca 3 y una por venir 0', () => {
  const m = monitor();
  const cols = modeloPanel(m.tokens, '2026-12-17T12:30:00-05:00').hoy.columnas;
  assert.equal(cols[23].paso, 100, 'la hora mayor del día llena la barra');
  assert.equal(cols[8].paso, 6, '9 mil de 1,5 millones no baja del piso de 6');
  assert.equal(cols[10].paso, 3, 'hora pasada sin consumo');
  assert.equal(cols[14].paso, 0, 'hora por venir');
  assert.equal(cols[0].paso, Math.round((310 * MIL) / (1500 * MIL) * 100));
});

test('modeloPanel «hoy»: la composición sale en las 4 clases, en orden, con su texto en millones y su ancho en pasos (mínimo 1 si hay consumo)', () => {
  const m = monitor();
  const clases = modeloPanel(m.tokens, m.generado).hoy.clases;
  assert.deepEqual(clases.map((c) => c.id), ['salida', 'entrada', 'cache_escrita', 'cache_leida']);
  assert.deepEqual(clases.map((c) => c.nombre), ['Salida', 'Entrada', 'Caché escrita', 'Caché leída']);
  assert.deepEqual(clases.map((c) => c.texto), ['0,031 M', '0,001 M', '0,119 M', '4,9 M']);
  assert.equal(clases[1].paso, 1, 'entrada es la milésima parte pero se ve');
  assert.equal(clases[3].paso, 97);
});

test('modeloPanel «mes»: nombre del mes en español, una columna por día, el día de Bogotá marcado y el % transcurrido del mes', () => {
  const m = monitor();
  const mes = modeloPanel(m.tokens, m.generado).mes;
  assert.equal(mes.rotulo, 'Diciembre · por día');
  assert.equal(mes.total, '63,5 M');
  assert.equal(mes.columnas.length, 31);
  assert.equal(mes.columnas[16].clase, 'actual');
  assert.equal(mes.columnas[15].clase, 'hecha');
  assert.equal(mes.columnas[17].clase, '');
  assert.equal(mes.porcentaje, 55);
  assert.equal(mes.transcurrido, 55);
  assert.equal(mes.columnas.find((c) => c.paso === 100) !== undefined, true);
});

test('modeloPanel: calculando y sin dato no traen columnas ni composición (nada de ceros) y dicen su texto en los totales', () => {
  const calculando = modeloPanel(monitor((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; }).tokens, '2026-12-17T10:00:00-05:00');
  assert.equal(calculando.estado, 'calculando');
  assert.equal(calculando.hoy.total, 'calculando…');
  assert.equal(calculando.mes.total, 'calculando…');
  assert.deepEqual([calculando.hoy.columnas, calculando.hoy.clases, calculando.mes.columnas], [[], [], []]);
  const sin = modeloPanel(null, '2026-12-17T10:00:00-05:00');
  assert.equal(sin.estado, 'sin-dato');
  assert.equal(sin.hoy.total, 'sin dato');
  assert.equal(sin.mes.rotulo, 'Mes · por día');
  assert.deepEqual([sin.hoy.columnas, sin.hoy.clases, sin.mes.columnas], [[], [], []]);
});

test('modeloPanel: un `generado` que no se puede leer deja las columnas sin hora actual y sin porcentaje, pero no inventa uno', () => {
  const m = monitor();
  const p = modeloPanel(m.tokens, 'ayer');
  assert.equal(p.hoy.columnas.every((c) => c.clase === ''), true);
  assert.equal(p.hoy.transcurrido, 0);
  assert.equal(p.mes.porcentaje, null);
});

test('agregarLectura: suma lecturas sucesivas sin mutar, con tope, y no repite una misma foto (mismo `generado`) ni acepta valores que no valen', () => {
  const a = agregarLectura(SERIE_VACIA, '2026-12-17T10:00:00-05:00', 5);
  assert.deepEqual(a.valores, [5]);
  assert.deepEqual(SERIE_VACIA.valores, []);
  assert.equal(agregarLectura(a, '2026-12-17T10:00:00-05:00', 9), a, 'la misma foto no suma un punto');
  const b = agregarLectura(a, '2026-12-17T10:01:00-05:00', 9);
  assert.deepEqual(b.valores, [5, 9]);
  for (const malo of [-1, 1.5, NaN, null, '3']) assert.equal(agregarLectura(a, '2026-12-17T10:02:00-05:00', /** @type {any} */ (malo)), a, String(malo));
  let serie = SERIE_VACIA;
  for (let i = 0; i < TOPE_SERIE + 10; i += 1) serie = agregarLectura(serie, `lectura-${i}`, i);
  assert.equal(serie.valores.length, TOPE_SERIE);
  assert.equal(serie.valores.at(-1), TOPE_SERIE + 9, 'se queda con las más nuevas');
});

test('sembrarSerie: la serie nace con exactamente los 60 valores y la foto que los trajo, sin mutar; después agregarLectura suma con tope', () => {
  const valores = Array.from({ length: TOPE_SERIE }, (_, i) => i * 7 + 3);
  const sembrada = sembrarSerie('2026-12-17T10:00:00-05:00', valores);
  assert.deepEqual(sembrada.valores, valores);
  assert.equal(sembrada.generado, '2026-12-17T10:00:00-05:00');
  assert.equal(Object.isFrozen(sembrada.valores), true);
  valores[0] = 999;
  assert.equal(sembrada.valores[0], 3, 'es una copia: cambiar la lista original no cambia la serie');
  const siguiente = agregarLectura(sembrada, '2026-12-17T10:00:05-05:00', 11);
  assert.equal(siguiente.valores.length, TOPE_SERIE);
  assert.equal(siguiente.valores.at(-1), 11);
  assert.equal(siguiente.valores[0], 10, 'sale el más viejo');
  assert.equal(agregarLectura(sembrada, '2026-12-17T10:00:00-05:00', 11), sembrada, 'la misma foto no suma');
});

test('sembrarSerie: una lista que no es de 60 enteros ≥ 0 no siembra (devuelve la serie vacía)', () => {
  const buena = Array.from({ length: TOPE_SERIE }, (_, i) => i);
  for (const mala of [null, undefined, 'x', [], buena.slice(1), [...buena, 1], [...buena.slice(1), -1], [...buena.slice(1), 1.5], [...buena.slice(1), '3']]) {
    assert.equal(sembrarSerie('g', /** @type {any} */ (mala)), SERIE_VACIA, JSON.stringify(mala));
  }
});

test('trazoChispa: sin puntos no hay curva; con uno solo, la punta al borde derecho; con varios, una línea y su área cerrada dentro del lienzo', () => {
  assert.equal(trazoChispa([]), null);
  const uno = trazoChispa([5]);
  assert.equal(uno?.linea, '');
  assert.equal(uno?.punta.x, ANCHO_CHISPA);
  const t = trazoChispa([1, 5, 3, 9, 2]);
  assert.match(t?.linea ?? '', /^M0\.0 [\d.]+( L[\d.]+ [\d.]+){4}$/);
  assert.ok((t?.area ?? '').endsWith(`L${ANCHO_CHISPA} ${ALTO_CHISPA} L0 ${ALTO_CHISPA} Z`));
  const ys = [...(t?.linea ?? '').matchAll(/ ([\d.]+)(?= L|$)/g)].map((m) => Number(m[1]));
  assert.ok(ys.every((y) => y >= 0 && y <= ALTO_CHISPA), ys.join(','));
  assert.equal(t?.punta.x, ANCHO_CHISPA);
});

test('trazoChispa: una serie toda en cero es una línea al pie (no divide entre cero)', () => {
  const t = trazoChispa([0, 0, 0]);
  assert.equal(t?.punta.y, ALTO_CHISPA);
  assert.doesNotMatch(t?.linea ?? '', /NaN|Infinity/);
});
