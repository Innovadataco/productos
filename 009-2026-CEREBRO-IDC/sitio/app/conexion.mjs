// @ts-check
/**
 * Conexión en tiempo real de la página: une `sse.mjs` con la foto. Cada `event: foto` o `event: delta`
 * pasa por aplicar() -> validarFoto -> pintar; lo que no vale rompe la conexión y no se pinta.
 * Dice si el tiempo real está sano, para que la lectura periódica de `foto.json` quede como respaldo.
 */
import { aplicar } from '../esquema/delta.mjs';
import { iniciarSse } from './sse.mjs';
import { LATIDO_VIVO_MS } from './barra.mjs';

/**
 * @typedef {object} OpcionesConexion
 * @property {(url: string) => any} crearFuente
 * @property {(texto: string) => {ok: boolean, foto?: object}} validar
 * @property {() => number} ahora
 * @property {(fn: () => void, ms: number) => (() => void)} unaVez
 * @property {() => number} azar
 * @property {(foto: object) => void} alFoto se llama con cada foto válida, para pintarla
 * @property {() => void} alCambio la conexión abrió, se cerró o llegó un latido
 */

/**
 * @param {string} texto
 * @returns {unknown} el JSON, o undefined si no lo es
 */
function leerJson(texto) {
  try { return JSON.parse(texto); } catch { return undefined; }
}

/**
 * @param {OpcionesConexion} o
 * @returns {{
 *   foto: () => object | null,
 *   tiempoReal: () => {abierta: boolean, latidoMs: number} | null,
 *   sana: () => boolean,
 *   detener: () => void,
 * }}
 */
export function crearConexion(o) {
  /** @type {object | null} */
  let ultima = null;
  let abrioAlgunaVez = false;
  /** @type {{abierta: () => boolean, ultimoLatidoMs: () => number | null, detener: () => void} | null} */
  let sse = null;

  /** @param {object} foto */
  function aceptar(foto) {
    ultima = foto;
    o.alFoto(foto);
    return true;
  }

  /** @param {string} datos */
  function alFoto(datos) {
    const r = o.validar(datos);
    return r.ok === true && r.foto !== undefined && aceptar(r.foto);
  }

  /** @param {string} datos */
  function alDelta(datos) {
    const delta = leerJson(datos);
    if (ultima === null || delta === undefined) return false;
    const nueva = aplicar(/** @type {any} */ (ultima), delta);
    return nueva.ok === true && alFoto(JSON.stringify(nueva.foto));
  }

  function alCambio() {
    if (sse?.abierta() === true) abrioAlgunaVez = true;
    o.alCambio();
  }

  const edadLatido = () => {
    const ultimo = sse?.ultimoLatidoMs() ?? null;
    return ultimo === null ? Infinity : o.ahora() - ultimo;
  };

  sse = iniciarSse({
    crearFuente: o.crearFuente, unaVez: o.unaVez, azar: o.azar, ahora: o.ahora,
    alFoto, alDelta, alLatido: alCambio, alCambio,
  });

  return {
    foto: () => ultima,
    tiempoReal: () => (abrioAlgunaVez ? { abierta: sse?.abierta() === true, latidoMs: edadLatido() } : null),
    sana: () => sse?.abierta() === true && edadLatido() < LATIDO_VIVO_MS,
    detener: () => sse?.detener(),
  };
}
