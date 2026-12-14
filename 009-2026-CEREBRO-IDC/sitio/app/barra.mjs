// @ts-check
/**
 * Barra del mapa en tiempo real (FORMA §8, v0.7): EN VIVO, RECONECTANDO y SIN DATOS.
 * Los tiempos son edades en milisegundos, ya calculadas por quien llama.
 */
import { MS_MINUTO } from './hora.mjs';

/** Con la conexión abierta y un latido (foto o ping) de hace menos de esto, es EN VIVO. */
export const LATIDO_VIVO_MS = 45 * 1000;
/** Una foto de más de esto es SIN DATOS, esté o no abierta la conexión. */
export const SIN_DATOS_MS = 3 * MS_MINUTO;

/**
 * @param {{abierta: boolean, ultimoLatidoMs: number, edadMs: number}} datos
 *   `ultimoLatidoMs`: hace cuánto llegó la última foto o ping; `edadMs`: edad de la foto
 * @returns {'EN_VIVO' | 'RECONECTANDO' | 'SIN_DATOS'}
 */
export function estadoBarra({ abierta, ultimoLatidoMs, edadMs }) {
  if (!(edadMs <= SIN_DATOS_MS)) return 'SIN_DATOS';
  return abierta === true && ultimoLatidoMs < LATIDO_VIVO_MS ? 'EN_VIVO' : 'RECONECTANDO';
}
