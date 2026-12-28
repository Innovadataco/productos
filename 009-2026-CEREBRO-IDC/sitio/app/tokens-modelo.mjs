// @ts-check
/**
 * Modelo del panel de tokens (Control de operación) y de la franja del Inicio. Sin DOM, sin reloj y sin red.
 * «Ahora» se calcula UNA vez aquí (`textoAhora`, de `tokens.ahoraPorMinuto`): las dos pantallas llaman a esta función.
 * Con `{calculando: true}` dice «calculando…» y sin dato «sin dato»: nunca 0 en lugar de una cifra que falta.
 */
import { aBogota } from './monitor-modelo.mjs';
import { formatoTokens, nombreMes, SIN_DATO } from './tokens-formato.mjs';

export const CALCULANDO = 'calculando…';
/** Lecturas que guarda la curva de «Ahora» (en memoria de la pestaña; nada se persiste). */
export const TOPE_SERIE = 60;
/** Lienzo de la curva (unidades del viewBox del SVG). */
export const ANCHO_CHISPA = 240;
export const ALTO_CHISPA = 54;
const PASOS = 100;
const PISO_COLUMNA = 6;
const MARCA_HORA_VACIA = 3;
const MARGEN_CHISPA = 1.1;
/** La punta de la curva se corre esto a la izquierda del borde (como el boceto) para que el halo no se corte. */
export const DESPLAZA_PUNTA = 2;
const MIN_HORA = 60;
const MIN_DIA = 24 * MIN_HORA;
const DECIMAL_TRAZO = 1;

/** Las 4 clases de tokens, en el orden en que se dibujan: [clave del JSON, clave del modelo, rótulo]. */
const CLASES = Object.freeze([
  ['salida', 'salida', 'Salida'], ['entrada', 'entrada', 'Entrada'], ['cache_escrita', 'cacheEscrita', 'Caché escrita'], ['cache_leida', 'cacheLeida', 'Caché leída'],
].map((c) => Object.freeze(c)));

/** @param {unknown} t @returns {'dato' | 'calculando' | 'sin-dato'} */
export function estadoTokens(t) {
  if (typeof t !== 'object' || t === null) return 'sin-dato';
  return /** @type {any} */ (t).calculando === true ? 'calculando' : 'dato';
}

/** El valor de «Ahora» (tokens por minuto, promedio de los últimos 5 min) o null si no hay dato. @param {unknown} t `monitor.tokens` @returns {number | null} */
export function valorAhora(t) {
  return estadoTokens(t) === 'dato' ? /** @type {any} */ (t).ahoraPorMinuto : null;
}

/** La cifra «Ahora» de las dos pantallas. @param {unknown} t `monitor.tokens` @returns {string} */
export function textoAhora(t) {
  const estado = estadoTokens(t);
  if (estado === 'calculando') return CALCULANDO;
  return estado === 'dato' ? formatoTokens(valorAhora(t), 'entero') : SIN_DATO;
}

/**
 * Los textos de las tres cifras (Inicio y panel): «Ahora», hoy y el mes. Calculando y sin dato salen como texto, nunca 0.
 * @param {unknown} t `monitor.tokens`
 * @returns {{estado: 'dato' | 'calculando' | 'sin-dato', ahora: string, hoy: string, mes: string, mesNombre: string}}
 */
export function resumenTokens(t) {
  const estado = estadoTokens(t);
  const ausente = estado === 'calculando' ? CALCULANDO : SIN_DATO;
  if (estado !== 'dato') return { estado, ahora: textoAhora(t), hoy: ausente, mes: ausente, mesNombre: '' };
  const d = /** @type {any} */ (t);
  return { estado, ahora: textoAhora(t), hoy: formatoTokens(d.hoy.total, 'millones'), mes: formatoTokens(d.mes.total, 'millones'), mesNombre: nombreMes(d.mes.mes) };
}

/**
 * La leyenda de cifra parcial (contrato v0.4.3): con `sinLeer` (el `sin_leer` del contrato) entero > 0 dice cuántos archivos no se pudieron leer
 * (singular con 1); con 0, sin el campo, «calculando» o sin dato es '' (nada que mostrar).
 * @param {unknown} t `monitor.tokens` @returns {string}
 */
export function leyendaParcial(t) {
  if (estadoTokens(t) !== 'dato') return '';
  const n = /** @type {any} */ (t).sinLeer;
  if (!Number.isSafeInteger(n) || n <= 0) return '';
  return `cifra parcial · ${n} ${n === 1 ? 'archivo' : 'archivos'} sin leer`;
}

/** Un porcentaje en pasos enteros de 0 a 100 (las alturas y anchos salen de clases por paso, no de estilos). @param {unknown} p @returns {number} */
export function pasoDe(p) {
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) return 0;
  return Math.min(PASOS, Math.round(p));
}

/**
 * Alto de cada columna: proporcional a la mayor, con piso de 6 si hay consumo; sin consumo, 3 si ya pasó y 0 si viene.
 * @param {readonly number[]} datos @param {number} actual índice de la columna actual (-1 si no se sabe)
 * @returns {{paso: number, clase: string}[]}
 */
function columnas(datos, actual) {
  const mayor = Math.max(...datos);
  return datos.map((v, i) => ({
    paso: v > 0 ? Math.max(PISO_COLUMNA, pasoDe((v / mayor) * PASOS)) : (i <= actual ? MARCA_HORA_VACIA : 0),
    clase: actual < 0 || i > actual ? '' : (i === actual ? 'actual' : 'hecha'),
  }));
}

/** Hora, minuto y día de Bogotá de `generado`; null si no se puede leer. @param {unknown} generado */
function relojDe(generado) {
  const b = aBogota(generado);
  if (b === null) return null;
  const [hora, minuto] = b.hora.split(':').map(Number);
  return { hora, minuto, dia: Number(b.dia.slice(-2)) };
}

/** Las 4 clases del día con su texto y el ancho de su tramo en la barra. @param {any} t @returns {{id: string, nombre: string, texto: string, paso: number}[]} */
function composicion(t) {
  const total = CLASES.reduce((suma, [, clave]) => suma + t.hoy.clases[clave], 0);
  return CLASES.map(([id, clave, nombre]) => {
    const valor = t.hoy.clases[clave];
    return { id, nombre, texto: formatoTokens(valor, 'millones'), paso: valor > 0 ? Math.max(1, pasoDe((valor / total) * PASOS)) : 0 };
  });
}

/** @param {string} total @returns {{total: string, columnas: never[], clases: never[], transcurrido: number}} */
const vacioDe = (total) => ({ total, columnas: [], clases: [], transcurrido: 0 });

/**
 * Todo lo que pinta el panel, ya calculado.
 * @param {any} tokens `monitor.tokens` (null, `{calculando}` o completo)
 * @param {unknown} generado `monitor.generado` (ISO con zona)
 */
export function modeloPanel(tokens, generado) {
  const r = resumenTokens(tokens);
  if (r.estado !== 'dato') return { estado: r.estado, ahora: r.ahora, hoy: vacioDe(r.hoy), mes: { ...vacioDe(r.mes), rotulo: 'Mes · por día', porcentaje: null } };
  const reloj = relojDe(generado);
  const minutosDelDia = reloj === null ? 0 : reloj.hora * MIN_HORA + reloj.minuto;
  const dias = tokens.mes.porDia.length;
  const diaIdx = reloj === null ? -1 : reloj.dia - 1;
  const fraccionMes = reloj === null ? null : (diaIdx + minutosDelDia / MIN_DIA) / dias;
  const porcentaje = fraccionMes === null ? null : pasoDe(fraccionMes * PASOS);
  return {
    estado: r.estado,
    ahora: r.ahora,
    hoy: {
      total: r.hoy,
      columnas: columnas(tokens.hoy.porHora, reloj === null ? -1 : reloj.hora),
      transcurrido: pasoDe((minutosDelDia / MIN_DIA) * PASOS),
      clases: composicion(tokens),
    },
    mes: { rotulo: `${r.mesNombre} · por día`, total: r.mes, columnas: columnas(tokens.mes.porDia, diaIdx), transcurrido: porcentaje ?? 0, porcentaje, clases: [] },
  };
}

/** La curva de «Ahora»: los valores y el instante de la última foto que aportó uno. @typedef {Readonly<{generado: string, valores: readonly number[]}>} Serie */
/** @type {Serie} */
export const SERIE_VACIA = Object.freeze({ generado: '', valores: Object.freeze([]) });

/**
 * Suma una lectura de «Ahora» a la curva (en memoria, sin mutar). Una misma foto (mismo `generado`) no suma un punto.
 * @param {Serie} serie lecturas anteriores
 * @param {string} generado instante de la foto que trajo el valor
 * @param {unknown} valor tokens por minuto
 * @returns {Serie}
 */
export function agregarLectura(serie, generado, valor) {
  if (typeof valor !== 'number' || !Number.isSafeInteger(valor) || valor < 0 || generado === serie.generado) return serie;
  return Object.freeze({ generado, valores: Object.freeze([...serie.valores, valor].slice(-TOPE_SERIE)) });
}

/**
 * Siembra la curva con la serie de los últimos 60 minutos (monitor-5): exactamente `TOPE_SERIE` enteros ≥ 0, el último es el minuto actual.
 * Si la lista no cumple, devuelve la serie vacía (la curva arranca como antes, con la primera lectura).
 * @param {string} generado instante de la foto que trajo la serie
 * @param {unknown} valores `tokens.ultimos60Min`
 * @returns {Serie}
 */
export function sembrarSerie(generado, valores) {
  const valida = Array.isArray(valores) && valores.length === TOPE_SERIE && valores.every((v) => Number.isSafeInteger(v) && v >= 0);
  return valida ? Object.freeze({ generado, valores: Object.freeze([...valores]) }) : SERIE_VACIA;
}

/** @param {number} n @returns {string} */
const dec = (n) => n.toFixed(DECIMAL_TRAZO);

/**
 * La curva de «Ahora»: línea, área cerrada y punta, en unidades del lienzo.
 * @param {readonly number[]} serie
 * @returns {{linea: string, area: string, punta: {x: number, y: number}} | null} null si no hay lecturas
 */
export function trazoChispa(serie) {
  if (serie.length === 0) return null;
  const mayor = Math.max(...serie, 1) * MARGEN_CHISPA;
  const puntos = serie.map((v, i) => [serie.length === 1 ? ANCHO_CHISPA : (i / (serie.length - 1)) * ANCHO_CHISPA, ALTO_CHISPA - (v / mayor) * ALTO_CHISPA]);
  const linea = serie.length === 1 ? '' : puntos.map((p, i) => `${i === 0 ? 'M' : 'L'}${dec(p[0])} ${dec(p[1])}`).join(' ');
  const ultimo = puntos[puntos.length - 1];
  const area = linea === '' ? '' : `${linea} L${ANCHO_CHISPA} ${ALTO_CHISPA} L0 ${ALTO_CHISPA} Z`;
  return { linea, area, punta: { x: ultimo[0], y: ultimo[1] } };
}
