// @ts-check
/**
 * Lectura del campo `tokens` de `monitor.json` (contrato monitor-5). Sin DOM, sin reloj y sin red.
 * Tres formas: `null` («sin dato»), `{calculando: true}` (primera pasada del mes: nunca ceros) y la completa.
 * Lo que no cumple la forma del contrato es «sin dato»: nunca una cifra a medias. Solo agregados: aquí no entra
 * ningún otro campo (sin sesión, id, ruta, proyecto ni modelo), aunque el archivo lo traiga.
 */
import { leerPorRol } from './tokens-rol-lectura.mjs';
import { LISTAS_MONITOR, RANGOS_MONITOR, TOKENS_HORAS, TOKENS_DIAS_MIN, TOKENS_DIAS_MAX, TOKENS_CLASES, TOKENS_MINUTOS } from '../esquema/monitor-esquema.mjs';

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_MES = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/;
const FUENTES = LISTAS_MONITOR.fuente_tokens;
const [MINIMO, MAXIMO] = RANGOS_MONITOR.tokens;
const [MIN_SIN_LEER, MAX_SIN_LEER] = RANGOS_MONITOR.tokens_sin_leer;
/** Clave del JSON de cada clase y la del modelo (camelCase). */
const CLASES = Object.freeze(TOKENS_CLASES.map((c) => Object.freeze([c, c.replace(/_(\w)/g, (_, l) => l.toUpperCase())])));

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is number} entero seguro dentro del rango de tokens */
const esConteo = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= MINIMO && v <= MAXIMO;
/** @param {unknown} v @returns {v is number} entero seguro dentro del rango de `sin_leer` (archivos y subcarpetas del mes sin leer) */
const esSinLeer = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= MIN_SIN_LEER && v <= MAX_SIN_LEER;
/** @param {unknown} v @param {number} min @param {number} max @returns {number[] | null} */
const conteos = (v, min, max) => (Array.isArray(v) && v.length >= min && v.length <= max && v.every(esConteo) ? v : null);

/**
 * La serie de los últimos 60 minutos (monitor-5): exactamente `TOKENS_MINUTOS` enteros ≥ 0, el último es el minuto actual. Si no cumple, null:
 * el resto de tokens sigue y la curva de «Ahora» arranca sin sembrar.
 * @param {unknown} v @returns {readonly number[] | null}
 */
function leerUltimos60(v) {
  const serie = conteos(v, TOKENS_MINUTOS, TOKENS_MINUTOS);
  return serie === null ? null : Object.freeze([...serie]);
}

/** @param {unknown} h @returns {Readonly<Record<string, any>> | null} */
function leerHoy(h) {
  if (!esObjeto(h) || typeof h.fecha !== 'string' || !RE_FECHA.test(h.fecha) || !esConteo(h.total)) return null;
  const porHora = conteos(h.por_hora, TOKENS_HORAS, TOKENS_HORAS);
  if (porHora === null || !esObjeto(h.clases)) return null;
  const clases = /** @type {Record<string, number>} */ ({});
  for (const [clave, nombre] of CLASES) {
    const valor = h.clases[clave];
    if (!esConteo(valor)) return null;
    clases[nombre] = valor;
  }
  return Object.freeze({ fecha: h.fecha, total: h.total, porHora: Object.freeze([...porHora]), clases: Object.freeze(clases) });
}

/** @param {unknown} m @returns {Readonly<Record<string, any>> | null} */
function leerMes(m) {
  if (!esObjeto(m) || typeof m.mes !== 'string' || !RE_MES.test(m.mes) || !esConteo(m.total)) return null;
  const porDia = conteos(m.por_dia, TOKENS_DIAS_MIN, TOKENS_DIAS_MAX);
  return porDia === null ? null : Object.freeze({ mes: m.mes, total: m.total, porDia: Object.freeze([...porDia]) });
}

/** @param {string} f AAAA-MM-DD @returns {boolean} la fecha existe en el calendario (no 2026-13-45 ni 2026-02-30) */
const esFechaReal = (f) => { const d = new Date(`${f}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === f; };

/**
 * `por_rol` solo vale si `hoy.fecha` es una fecha real y es uno de sus días, y si «Ahora» por rol cuadra con el global: la suma difiere de
 * `ahora_por_minuto` como máximo en el número de roles (holgura del redondeo, la del validador). Si no, el panel por rol dice «sin dato»
 * y el resto de tokens sigue: «Ahora» nunca muestra dos cifras sin explicación.
 * @param {unknown} crudo `tokens.por_rol` @param {string} hoy @param {number} ahoraPorMinuto
 */
function leerPorRolDeHoy(crudo, hoy, ahoraPorMinuto) {
  const p = esFechaReal(hoy) ? leerPorRol(crudo) : null;
  if (p === null || !p.dias.some((d) => d.fecha === hoy)) return null;
  const valores = Object.values(p.ahora);
  const suma = valores.reduce((s, v) => s + v, 0);
  return Math.abs(suma - ahoraPorMinuto) <= valores.length ? p : null;
}

/**
 * @param {unknown} crudo el valor de `tokens` tal como viene del JSON
 * @returns {Readonly<{calculando: true}> | Readonly<{calculando: false, ahoraPorMinuto: number, ultimos60Min: readonly number[] | null, hoy: any, mes: any, sinLeer: number, ultimoDato: string | null, porRol: ReturnType<typeof leerPorRol>}> | null} null = «sin dato»; `porRol` null = el panel por rol dice «sin dato» y el resto sigue
 */
export function leerTokens(crudo) {
  if (!esObjeto(crudo) || typeof crudo.fuente !== 'string' || !FUENTES.includes(crudo.fuente)) return null;
  if (crudo.calculando === true) return Object.freeze({ calculando: true });
  if ('calculando' in crudo || !esConteo(crudo.ahora_por_minuto) || !esSinLeer(crudo.sin_leer)) return null;
  const hoy = leerHoy(crudo.hoy);
  const mes = leerMes(crudo.mes);
  if (hoy === null || mes === null) return null;
  const ultimo = typeof crudo.ultimo_dato === 'string' && RE_ISO.test(crudo.ultimo_dato) ? crudo.ultimo_dato : null;
  return Object.freeze({ calculando: false, ahoraPorMinuto: crudo.ahora_por_minuto, ultimos60Min: leerUltimos60(crudo.ultimos_60_min), hoy, mes, sinLeer: crudo.sin_leer, ultimoDato: ultimo, porRol: leerPorRolDeHoy(crudo.por_rol, hoy.fecha, crudo.ahora_por_minuto) });
}
