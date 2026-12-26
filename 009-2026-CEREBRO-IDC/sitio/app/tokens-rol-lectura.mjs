// @ts-check
/**
 * Lectura de `tokens.por_rol` (monitor-4). Sin DOM, sin reloj y sin red. Lo que no cumple la forma del contrato es «sin dato» (null):
 * nunca una cifra a medias. Solo pasan los campos y los roles de la lista cerrada; ningún otro campo del archivo entra (sin título, ruta ni id).
 * Las claves de roles se leen contra la lista, no por el objeto: una clave heredada o rara no pasa.
 */
import { RANGOS_MONITOR, TOKENS_HORAS, TOKENS_POR_ROL_DIAS, TOKENS_UMBRAL_MIN } from '../esquema/monitor-esquema.mjs';
import { IDS_ROL, TIPOS } from './tokens-roles.mjs';

const RE_FECHA = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const RE_HORA = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3])$/;
const [MINIMO, MAXIMO] = RANGOS_MONITOR.tokens;
const [MINIMO_CONTEO, MAXIMO_CONTEO] = RANGOS_MONITOR.conteo;
/** Los dos grupos de `otras_hoy`, con la clave del JSON y la del modelo. */
const GRUPOS_OTRAS = Object.freeze([['tareas_programadas', 'tareasProgramadas'], ['sin_rol', 'sinRol']]);
const CLAVES_GRUPO = Object.freeze(['conversaciones', 'tokens']);

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {v is number} */
const esConteo = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= MINIMO && v <= MAXIMO;
/** @param {unknown} v @returns {v is number} */
const esConversaciones = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= MINIMO_CONTEO && v <= MAXIMO_CONTEO;
/** @param {unknown} v @returns {v is string} */
const esFecha = (v) => typeof v === 'string' && RE_FECHA.test(v);

/** Los 4 enteros de un rol. @param {unknown} v @returns {readonly number[] | null} */
function tipos(v) {
  return Array.isArray(v) && v.length === TIPOS.length && v.every(esConteo) ? Object.freeze([...v]) : null;
}

/** Un objeto `{rol: [4]}` de la lista cerrada. @param {unknown} v @returns {Readonly<Record<string, readonly number[]>> | null} */
function rolesConTipos(v) {
  if (!esObjeto(v)) return null;
  if (!Object.keys(v).every((k) => IDS_ROL.includes(k))) return null;
  /** @type {Record<string, readonly number[]>} */
  const salida = {};
  for (const id of IDS_ROL) {
    if (!Object.hasOwn(v, id)) continue;
    const t = tipos(v[id]);
    if (t === null) return null;
    salida[id] = t;
  }
  return Object.freeze(salida);
}

/** Un objeto `{rol: entero}` de la lista cerrada. @param {unknown} v @returns {Readonly<Record<string, number>> | null} */
function rolesConConteo(v) {
  if (!esObjeto(v)) return null;
  if (!Object.keys(v).every((k) => IDS_ROL.includes(k) && esConteo(v[k]))) return null;
  /** @type {Record<string, number>} */
  const salida = {};
  for (const id of IDS_ROL) if (Object.hasOwn(v, id)) salida[id] = /** @type {number} */ (v[id]);
  return Object.freeze(salida);
}

/** @param {unknown} v @returns {readonly Readonly<Record<string, readonly number[]>>[] | null} */
function leerHoras(v) {
  if (!Array.isArray(v) || v.length !== TOKENS_HORAS) return null;
  const horas = v.map(rolesConTipos);
  return horas.every((h) => h !== null) ? Object.freeze(/** @type {any} */ (horas)) : null;
}

/** @param {unknown} v @returns {readonly Readonly<{fecha: string, roles: Readonly<Record<string, readonly number[]>>}>[] | null} */
function leerDias(v) {
  if (!Array.isArray(v) || v.length !== TOKENS_POR_ROL_DIAS) return null;
  const dias = [];
  for (const d of v) {
    if (!esObjeto(d) || !esFecha(d.fecha)) return null;
    const roles = rolesConTipos(d.roles);
    if (roles === null) return null;
    dias.push(Object.freeze({ fecha: d.fecha, roles }));
  }
  return Object.freeze(dias);
}

/** @param {unknown} a @returns {Readonly<{rol: string, hora: string, veces: number, tokens: number, promedio: number}> | null} */
function leerAlerta(a) {
  if (!esObjeto(a) || typeof a.rol !== 'string' || !IDS_ROL.includes(a.rol) || typeof a.hora !== 'string' || !RE_HORA.test(a.hora)) return null;
  const { veces } = a;
  if (typeof veces !== 'number' || !Number.isFinite(veces) || veces < 0 || Math.round(veces * 10) / 10 !== veces) return null;
  if (!esConteo(a.tokens) || !esConteo(a.promedio)) return null;
  return Object.freeze({ rol: a.rol, hora: a.hora, veces, tokens: a.tokens, promedio: a.promedio });
}

/** @param {unknown} v @returns {readonly NonNullable<ReturnType<typeof leerAlerta>>[] | null} */
function leerAlertas(v) {
  if (!Array.isArray(v)) return null;
  const alertas = v.map(leerAlerta);
  return alertas.every((a) => a !== null) ? Object.freeze(/** @type {any} */ (alertas)) : null;
}

/** @param {unknown} v @returns {readonly string[] | null} roles de la lista, sin repetir */
function leerSinBase(v) {
  if (!Array.isArray(v) || !v.every((r) => typeof r === 'string' && IDS_ROL.includes(r)) || new Set(v).size !== v.length) return null;
  return Object.freeze([...v]);
}

/** Un grupo `{conversaciones, tokens}` con exactamente esas dos claves. @param {unknown} v @returns {Readonly<{conversaciones: number, tokens: number}> | null} */
function leerGrupoOtras(v) {
  if (!esObjeto(v)) return null;
  const claves = Object.keys(v);
  if (claves.length !== CLAVES_GRUPO.length || !CLAVES_GRUPO.every((k) => claves.includes(k))) return null;
  return esConversaciones(v.conversaciones) && esConteo(v.tokens) ? Object.freeze({ conversaciones: v.conversaciones, tokens: v.tokens }) : null;
}

/**
 * `otras_hoy`: exactamente `tareas_programadas` y `sin_rol`, y la suma de sus tokens es la de los 4 tipos de `otras` en el último día de `dias`.
 * @param {unknown} v @param {readonly Readonly<{fecha: string, roles: Readonly<Record<string, readonly number[]>>}>[]} dias
 * @returns {Readonly<{tareasProgramadas: Readonly<{conversaciones: number, tokens: number}>, sinRol: Readonly<{conversaciones: number, tokens: number}>}> | null}
 */
function leerOtrasHoy(v, dias) {
  if (!esObjeto(v) || Object.keys(v).length !== GRUPOS_OTRAS.length) return null;
  const [tareas, sinRol] = GRUPOS_OTRAS.map(([clave]) => leerGrupoOtras(v[clave]));
  if (tareas === null || sinRol === null) return null;
  const otras = dias[dias.length - 1].roles.otras ?? [];
  if (tareas.tokens + sinRol.tokens !== otras.reduce((s, x) => s + x, 0)) return null;
  return Object.freeze({ tareasProgramadas: tareas, sinRol });
}

/**
 * @param {unknown} crudo el valor de `tokens.por_rol` tal como viene del JSON
 * @returns {Readonly<{completoDesde: string | null, umbral: number, ahora: Readonly<Record<string, number>>, horas: readonly Readonly<Record<string, readonly number[]>>[], dias: readonly Readonly<{fecha: string, roles: Readonly<Record<string, readonly number[]>>}>[], alertas: readonly Readonly<{rol: string, hora: string, veces: number, tokens: number, promedio: number}>[], sinBase: readonly string[], otrasHoy: Readonly<{tareasProgramadas: Readonly<{conversaciones: number, tokens: number}>, sinRol: Readonly<{conversaciones: number, tokens: number}>}>}> | null} null = «sin dato»
 */
export function leerPorRol(crudo) {
  if (!esObjeto(crudo)) return null;
  const { completo_desde: desde, umbral_veces: umbral } = crudo;
  if (desde !== null && !esFecha(desde)) return null;
  if (typeof umbral !== 'number' || !Number.isInteger(umbral) || umbral < TOKENS_UMBRAL_MIN || umbral > MAXIMO) return null;
  const ahora = rolesConConteo(crudo.ahora);
  const horas = leerHoras(crudo.hoy_por_hora);
  const dias = leerDias(crudo.dias);
  const alertas = leerAlertas(crudo.alertas);
  const sinBase = leerSinBase(crudo.sin_base);
  if (ahora === null || horas === null || dias === null || alertas === null || sinBase === null) return null;
  const otrasHoy = leerOtrasHoy(crudo.otras_hoy, dias);
  if (otrasHoy === null) return null;
  return Object.freeze({ completoDesde: desde, umbral, ahora, horas, dias, alertas, sinBase, otrasHoy });
}
