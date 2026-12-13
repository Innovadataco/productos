/**
 * Aritmética pura de la corrección del reloj del navegador contra el servidor. No lee ningún reloj: los tiempos locales
 * (del reloj monótono del navegador) llegan por argumento.
 *
 * Se miden t0 y t1 alrededor del pedido; la hora del servidor se toma como la del punto medio del viaje, así que a
 * t1 la hora del servidor es `ahoraMs + (t1 - t0) / 2` y el error máximo es esa misma media.
 */
export const PERIODO_SINCRONIA_MS = 60_000;
export const RTT_MAXIMO_MS = 3_000;
export const REINTENTO_MS = 15_000;
export const VENCIMIENTO_MS = 180_000;

export interface BaseDeReloj {
  /** La hora del servidor, en ms UTC, en el instante local `localMs`. */
  readonly servidorMs: number;
  /** El instante local (reloj monótono) de esa hora. */
  readonly localMs: number;
  /** Cota del error de la medida: media ida y vuelta. */
  readonly errorMs: number;
}

export type Medida = { readonly ok: true; readonly base: BaseDeReloj } | { readonly ok: false; readonly motivo: "RTT_ALTO" | "INVALIDA" };

export function medirSincronia(t0: number, t1: number, ahoraMs: number): Medida {
  if (![t0, t1, ahoraMs].every(Number.isFinite) || t1 < t0) return { ok: false, motivo: "INVALIDA" };
  const viaje = t1 - t0;
  if (viaje > RTT_MAXIMO_MS) return { ok: false, motivo: "RTT_ALTO" };
  return { ok: true, base: { servidorMs: ahoraMs + viaje / 2, localMs: t1, errorMs: viaje / 2 } };
}

export const ahoraEstimado = (base: BaseDeReloj, localMs: number): number => base.servidorMs + (localMs - base.localMs);

export const sincroniaVencida = (base: BaseDeReloj, localMs: number): boolean => localMs - base.localMs >= VENCIMIENTO_MS;
