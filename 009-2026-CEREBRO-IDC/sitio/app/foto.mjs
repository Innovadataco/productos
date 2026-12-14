// @ts-check
/**
 * Lectura de la foto del mismo origen (ESPECIFICACION §6: la página pide solo su propia foto).
 * Nunca lanza y nunca devuelve el código ni el texto del error: el motivo no se muestra.
 */
import { TAMANO_MAX_BYTES } from '../esquema/esquema.mjs';

/** URL relativa: siempre el mismo origen. */
export const RUTA_FOTO = 'foto.json';

/** Opciones de la petición: sin caché, solo la cookie de sesión del mismo origen, sin seguir redirecciones. */
const OPCIONES = Object.freeze({ cache: 'no-store', credentials: 'same-origin', redirect: 'error' });

const FALLA = Object.freeze({ ok: false });
/** La sesión cayó (401): no es un fallo de lectura y la página no lo pinta como tal. */
const SESION_CAIDA = Object.freeze({ ok: false, sesionCaida: true });
const NO_AUTORIZADO = 401;

/** Tope de la foto serializada, en bytes (ESPECIFICACION v0.19 §4: 1 MiB). */
export const TOPE_BYTES = TAMANO_MAX_BYTES;

/**
 * @param {unknown} dependencias
 * @returns {dependencias is {pedir: Function, validar: Function}}
 */
function dependenciasValidas(dependencias) {
  return typeof dependencias === 'object' && dependencias !== null
    && typeof (/** @type {any} */ (dependencias)).pedir === 'function'
    && typeof (/** @type {any} */ (dependencias)).validar === 'function';
}

/**
 * @param {unknown} resultado lo que devolvió el validador
 * @returns {Readonly<{ok: true, foto: object}> | Readonly<{ok: false}>}
 */
function aceptar(resultado) {
  const r = /** @type {any} */ (resultado);
  const esFoto = typeof r?.foto === 'object' && r.foto !== null && !Array.isArray(r.foto);
  return r?.ok === true && esFoto ? Object.freeze({ ok: true, foto: r.foto }) : FALLA;
}

/**
 * Lee el cuerpo como bytes y se detiene al pasar el tope; no pasa nada al validador si lo excede.
 * @param {any} respuesta
 * @param {AbortSignal} [signal] si se aborta, se cancela el lector y no se devuelve texto
 * @returns {Promise<string | null>} el texto, o null si excede el tope, no hay cuerpo, no es UTF-8 o se abortó
 */
async function leerCuerpoAcotado(respuesta, signal) {
  const declarado = Number(respuesta.headers?.get?.('content-length'));
  if (Number.isFinite(declarado) && declarado > TOPE_BYTES) {
    await respuesta.body?.cancel?.().catch(() => undefined);
    return null;
  }
  if (signal?.aborted) {
    await respuesta.body?.cancel?.().catch(() => undefined);
    return null;
  }
  const lector = respuesta.body?.getReader?.();
  if (lector === undefined) return null;
  const cancelarAlAbortar = () => { lector.cancel().catch(() => undefined); };
  signal?.addEventListener('abort', cancelarAlAbortar, { once: true });
  try {
    return await juntarBytes(lector, signal);
  } finally {
    signal?.removeEventListener('abort', cancelarAlAbortar);
  }
}

/**
 * @param {any} lector
 * @param {AbortSignal} [signal]
 * @returns {Promise<string | null>}
 */
async function juntarBytes(lector, signal) {
  /** @type {Uint8Array[]} */
  const trozos = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    if (signal?.aborted) return null;
    total += value.byteLength;
    if (total > TOPE_BYTES) {
      await lector.cancel().catch(() => undefined);
      return null;
    }
    trozos.push(value);
  }
  if (signal?.aborted) return null;
  const bytes = new Uint8Array(total);
  let desde = 0;
  for (const t of trozos) { bytes.set(t, desde); desde += t.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

/**
 * @param {{pedir: Function, validar: Function, irALogin?: () => void}} dependencias
 * @param {AbortSignal | undefined} signal
 * @returns {Promise<Readonly<{ok: true, foto: object}> | Readonly<{ok: false, sesionCaida?: true}>>}
 */
async function leerSinLimite({ pedir, validar, irALogin }, signal) {
  try {
    const respuesta = await pedir(RUTA_FOTO, signal ? { ...OPCIONES, signal } : OPCIONES);
    if (respuesta?.status === NO_AUTORIZADO) return sesionCaida(irALogin);
    if (!respuesta?.ok || respuesta.redirected === true) return FALLA;
    const texto = await leerCuerpoAcotado(respuesta, signal);
    if (texto === null || signal?.aborted) return FALLA;
    return aceptar(validar(texto));
  } catch {
    return FALLA;
  }
}

/**
 * Lleva a /login y avisa que la sesión cayó. Si `irALogin` falla, no rompe la lectura.
 * @param {(() => void) | undefined} irALogin
 */
function sesionCaida(irALogin) {
  try { irALogin?.(); } catch { /* la lectura ya fracasó; no hay más que hacer */ }
  return SESION_CAIDA;
}

/**
 * Pide `foto.json`, la pasa por el validador y devuelve `{ok: true, foto}` o `{ok: false}`.
 * Con `signal`, abortar en cualquier momento (petición o cuerpo) da `{ok: false}`.
 * Un 401 llama a `irALogin` (inyectado) y devuelve `{ok: false, sesionCaida: true}`.
 * @param {{pedir: (url: string, opciones: object) => Promise<any>, validar: (texto: string) => unknown, signal?: AbortSignal, irALogin?: () => void}} dependencias
 * @returns {Promise<Readonly<{ok: true, foto: object}> | Readonly<{ok: false, sesionCaida?: true}>>}
 */
export async function leerFoto(dependencias) {
  if (!dependenciasValidas(dependencias)) return FALLA;
  const { signal } = dependencias;
  if (signal?.aborted) return FALLA;
  const trabajo = leerSinLimite(dependencias, signal);
  if (signal === undefined) return trabajo;
  /** @type {() => void} */
  let alAbortar = () => {};
  const abortada = new Promise((ok) => { alAbortar = () => ok(FALLA); signal.addEventListener('abort', alAbortar, { once: true }); });
  try {
    return await Promise.race([trabajo, abortada]);
  } finally {
    signal.removeEventListener('abort', alAbortar);
  }
}
