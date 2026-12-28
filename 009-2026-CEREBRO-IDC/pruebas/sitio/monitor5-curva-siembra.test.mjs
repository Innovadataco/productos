// @ts-check
/**
 * monitor-5 · la curva de «Ahora» nace sembrada. El recolector entrega `tokens.ultimos_60_min` (60 enteros, uno por minuto; el último es el
 * minuto actual) y la página arma la curva con esa serie en la PRIMERA lectura, en vez de empezar vacía y crecer con las lecturas sucesivas.
 * La curva se observa donde la pinta `pintarChispa`: el atributo `d` de `tk-trazo` (línea) y de `tk-area`, y la punta (`tk-punta`).
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { trazoChispa } from '../../sitio/app/tokens-modelo.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const PUNTOS = 60;
/** Escala de la serie inventada: ninguna cifra redonda (los valores salen de una progresión con resto). */
const BASE = 4321;
const PASO_ONDA = 7;
/** 60 enteros no todos cero, con subidas y bajadas y un tramo en cero al principio (minutos sin consumo). */
const ULTIMOS = Object.freeze(Array.from({ length: PUNTOS }, (_, i) => (i < 5 ? 0 : ((i * 13) % PASO_ONDA + 1) * BASE + i)));

/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
/** @param {(o: any) => void} mutar @returns {string} el monitor.json ficticio con `tokens` cambiado */
const monitor = (mutar) => { const o = JSON.parse(TEXTO); mutar(o.tokens); return JSON.stringify(o); };

/** Monta el panel de tokens y espera SOLO la primera lectura. @param {string} cuerpo */
async function montarPrimeraLectura(cuerpo) {
  const d = crearDocFalso();
  const { ciclo } = iniciarTokens({ doc: d.doc, pedir: respuesta(cuerpo), unaVez: () => () => {} });
  await ciclo.espera();
  /** @param {string} id @returns {any} */
  const el = (id) => d.elementos.get(id);
  return { el };
}
/**
 * Cuántos puntos tiene la curva pintada: un comando M o L por punto de la línea; con un solo punto no hay línea y lo único visible es la punta.
 * @param {any} el lector de elementos por id
 */
function puntosDeCurva(el) {
  const linea = el('tk-trazo').getAttribute('d') ?? '';
  if (linea !== '') return linea.split(/(?=[ML])/).filter((/** @type {string} */ p) => p.trim() !== '').length;
  return el('tk-punta').clases.has('oculto') ? 0 : 1;
}

test('con `ultimos_60_min` en el monitor, la PRIMERA lectura deja la curva de «Ahora» con 60 puntos y no con 1', async () => {
  // Arrange
  const cuerpo = monitor((t) => { t.ultimos_60_min = [...ULTIMOS]; });
  // Act
  const { el } = await montarPrimeraLectura(cuerpo);
  // Assert
  assert.equal(puntosDeCurva(el), PUNTOS, 'la curva trae un punto por minuto de la serie sembrada');
});

test('la curva sembrada es exactamente la de la serie `ultimos_60_min`: la misma línea y la misma área que dibuja el modelo con esos 60 valores', async () => {
  // Arrange
  const cuerpo = monitor((t) => { t.ultimos_60_min = [...ULTIMOS]; });
  const esperado = trazoChispa(ULTIMOS);
  assert.ok(esperado !== null && esperado.linea !== '', 'el trazo esperado existe (la serie no es toda cero)');
  // Act
  const { el } = await montarPrimeraLectura(cuerpo);
  // Assert
  assert.equal(el('tk-trazo').getAttribute('d'), esperado.linea, 'línea');
  assert.equal(el('tk-area').getAttribute('d'), esperado.area, 'área');
  assert.equal(el('tk-punta').getAttribute('cy'), String(esperado.punta.y), 'la punta queda en el último minuto de la serie');
});

test('sin `ultimos_60_min` (contraste): la curva arranca con un solo punto, sin línea, y la punta se ve', async () => {
  // Arrange: el monitor ficticio con el campo nuevo BORRADO (el fixture ya lo trae)
  const cuerpo = monitor((t) => { delete t.ultimos_60_min; });
  // Act
  const { el } = await montarPrimeraLectura(cuerpo);
  // Assert
  assert.equal(puntosDeCurva(el), 1);
  assert.equal(el('tk-trazo').getAttribute('d'), '', 'un solo punto no dibuja línea');
  assert.equal(el('tk-punta').clases.has('oculto'), false, 'la punta del único punto se ve');
});
