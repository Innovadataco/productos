/**
 * Calculos puros de la medicion (sin disco, sin procesos): lectura de la salida de `/usr/bin/time -l` de macOS,
 * pendiente del RSS por regresion simple, mediana, maximo, CPU extrapolada a la hora y el veredicto de
 * aceptacion (ESPECIFICACION de la etapa 2: CPU-s/h del residente <= la de recolectar.sh en el mismo escenario,
 * RSS sin pendiente sostenida, punta a punta < 5 s). Nada aqui lee ni escribe fuera de la memoria.
 */
import { SEGUNDO_MS, HORA_MS, MINUTO_MS } from '../../recolector/constantes.mjs';

const KIB = 1024;
const SEGUNDOS_POR_HORA = HORA_MS / SEGUNDO_MS;
const MINUTOS_POR_HORA = HORA_MS / MINUTO_MS;
const MUESTRAS_MINIMAS = 3;
const FRACCION_ARRANQUE = 0.2;
const TOPE_PUNTA_A_PUNTA_MS = 5 * SEGUNDO_MS;
const UMBRAL_PENDIENTE_MB_H = 20;

/** Umbrales de aceptacion: la pendiente es el crecimiento sostenido del RSS que se da por fuga. */
export const UMBRALES = Object.freeze({ pendienteMbH: UMBRAL_PENDIENTE_MB_H, puntaAPuntaMs: TOPE_PUNTA_A_PUNTA_MS });

const RE_TIEMPOS = /^\s*([0-9]+(?:\.[0-9]+)?)\s+real\s+([0-9]+(?:\.[0-9]+)?)\s+user\s+([0-9]+(?:\.[0-9]+)?)\s+sys\s*$/m;
const RE_RSS = /^\s*([0-9]+)\s+maximum resident set size\s*$/m;

const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * @param {unknown} texto stderr de `/usr/bin/time -l` (puede traer lineas ajenas antes)
 * @returns {{ok: true, valor: {realS: number, userS: number, sysS: number, cpuS: number, rssMaxBytes: number}}|{ok: false}}
 */
export function leerTimeL(texto) {
  if (typeof texto !== 'string') return { ok: false };
  const tiempos = RE_TIEMPOS.exec(texto);
  const rss = RE_RSS.exec(texto);
  if (tiempos === null || rss === null) return { ok: false };
  const [realS, userS, sysS] = [tiempos[1], tiempos[2], tiempos[3]].map(Number);
  return { ok: true, valor: { realS, userS, sysS, cpuS: Math.round((userS + sysS) * 1e6) / 1e6, rssMaxBytes: Number(rss[1]) } };
}

/**
 * Pendiente del RSS por minimos cuadrados, sin el arranque (la primera fraccion de las muestras, donde el heap
 * todavia se esta llenando).
 * @param {Array<{minuto: number, rssKb: number}>} muestras
 * @param {{descartarFraccion?: number}} [opciones]
 * @returns {{ok: true, valor: {kbPorMin: number, mbPorHora: number}}|{ok: false}}
 */
export function pendienteRss(muestras, { descartarFraccion = FRACCION_ARRANQUE } = {}) {
  if (!Array.isArray(muestras)) return { ok: false };
  const utiles = muestras.slice(Math.floor(muestras.length * descartarFraccion)).filter((m) => esNumero(m?.minuto) && esNumero(m?.rssKb));
  if (utiles.length < MUESTRAS_MINIMAS) return { ok: false };
  const n = utiles.length;
  const mediaX = utiles.reduce((s, m) => s + m.minuto, 0) / n;
  const mediaY = utiles.reduce((s, m) => s + m.rssKb, 0) / n;
  const varianza = utiles.reduce((s, m) => s + (m.minuto - mediaX) ** 2, 0);
  if (varianza === 0) return { ok: false };
  const kbPorMin = utiles.reduce((s, m) => s + (m.minuto - mediaX) * (m.rssKb - mediaY), 0) / varianza;
  return { ok: true, valor: { kbPorMin, mbPorHora: (kbPorMin * MINUTOS_POR_HORA) / KIB } };
}

/** @param {number[]} valores @returns {number|null} la mediana (la media de las dos del medio si son pares); `null` si no hay */
export function mediana(valores) {
  if (!Array.isArray(valores) || valores.length === 0) return null;
  const ordenados = [...valores].sort((a, b) => a - b);
  const medio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 1 ? ordenados[medio] : (ordenados[medio - 1] + ordenados[medio]) / 2;
}

/** @param {number[]} valores @returns {number|null} */
export function maximo(valores) {
  return Array.isArray(valores) && valores.length > 0 ? Math.max(...valores) : null;
}

/** @param {{cpuS: number, paredS: number}} datos @returns {number|null} segundos de CPU (user+sys) por hora de pared */
export function cpuSPorHora({ cpuS, paredS }) {
  return esNumero(cpuS) && esNumero(paredS) && paredS > 0 ? (cpuS / paredS) * SEGUNDOS_POR_HORA : null;
}

const cumple = (valor, prueba) => (esNumero(valor) ? prueba(valor) : null);

function criterioCpu(id, escenario) {
  const { residenteCpuH, recolectarCpuH } = escenario ?? {};
  const bien = esNumero(residenteCpuH) && esNumero(recolectarCpuH) ? residenteCpuH <= recolectarCpuH : null;
  return { id, cumple: bien, valor: residenteCpuH ?? null, referencia: recolectarCpuH ?? null };
}

function criterioRss(id, escenario, umbral) {
  const valor = escenario?.residentePendienteMbH;
  return { id, cumple: cumple(valor, (v) => v <= umbral), valor: valor ?? null, referencia: umbral };
}

/**
 * Un criterio sin dato queda en `null`; basta uno en `false` para no aceptar; con todos en `true` se acepta.
 * @param {{
 *   reposo?: {residenteCpuH?: number, recolectarCpuH?: number, residentePendienteMbH?: number},
 *   cambios?: {residenteCpuH?: number, recolectarCpuH?: number, residentePendienteMbH?: number},
 *   puntaAPuntaMaxMs?: number|null
 * }} medidas
 * @param {{pendienteMbH?: number, puntaAPuntaMs?: number}} [umbrales]
 * @returns {{aceptado: boolean|null, criterios: Array<{id: string, cumple: boolean|null, valor: number|null, referencia: number|null}>}}
 */
export function veredicto(medidas, umbrales = {}) {
  const { pendienteMbH, puntaAPuntaMs } = { ...UMBRALES, ...umbrales };
  const m = medidas ?? {};
  const punta = m.puntaAPuntaMaxMs;
  const criterios = [
    criterioCpu('CPU_REPOSO', m.reposo),
    criterioCpu('CPU_CAMBIOS', m.cambios),
    criterioRss('RSS_REPOSO', m.reposo, pendienteMbH),
    criterioRss('RSS_CAMBIOS', m.cambios, pendienteMbH),
    { id: 'PUNTA_A_PUNTA', cumple: cumple(punta, (v) => v < puntaAPuntaMs), valor: punta ?? null, referencia: puntaAPuntaMs },
  ];
  const aceptado = criterios.some((c) => c.cumple === false) ? false : (criterios.every((c) => c.cumple === true) ? true : null);
  return Object.freeze({ aceptado, criterios: Object.freeze(criterios.map((c) => Object.freeze(c))) });
}
