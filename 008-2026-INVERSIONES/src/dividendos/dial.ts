/**
 * Geometría del dial de la rentabilidad por dividendo: un medio círculo de SVG (centro 100,100; radio 80; el del mockup aprobado). Puro.
 * - La escala es DINÁMICA: de al menos 1 %, redondeada hacia arriba al siguiente 0,5 % sobre el mayor valor mostrado; la misma para todos los
 *   diales de la pantalla (así se comparan).
 * - El valor se acota a la escala: si la pasa, el dial se llena (`lleno`) y el texto de la pantalla dice el valor real.
 * - La marca del promedio (solo el dial del portafolio) es una raya radial del arco hacia afuera.
 * Es un dato informativo: sin umbral ni color de riesgo. Ningún número del SVG puede ser NaN ni Infinity.
 */
export const ESCALA_MINIMA_PCT = 1;
export const PASO_ESCALA_PCT = 0.5;

const CENTRO = 100;
const RADIO = 80;
const RADIO_MARCA_INTERIOR = 66;
const RADIO_MARCA_EXTERIOR = 94;
const DECIMALES_SVG = 1;
const DECIMALES_RUIDO = 6;

export interface MarcaDial {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface GeometriaDial {
  readonly escalaPct: number;
  /** El valor sobre la escala, entre 0 y 1. */
  readonly fraccion: number;
  /** El valor llegó a la escala o la pasó. */
  readonly lleno: boolean;
  /** El medio círculo completo. */
  readonly fondo: string;
  /** El arco del valor; null si es cero (no hay nada que pintar). */
  readonly relleno: string | null;
  readonly marca: MarcaDial | null;
}

const limpio = (x: number): number => Math.round(x * 10 ** DECIMALES_RUIDO) / 10 ** DECIMALES_RUIDO;
const coordenada = (x: number): number => Number(x.toFixed(DECIMALES_SVG));

/** La escala común: al menos 1 %, hacia arriba al siguiente múltiplo de 0,5 % sobre el mayor valor (los null, negativos y no finitos no cuentan). */
export function escalaDelDial(valoresPct: readonly (number | null)[]): number {
  const mayor = valoresPct.reduce<number>((m, v) => (v !== null && Number.isFinite(v) && v > m ? v : m), 0);
  return Math.max(ESCALA_MINIMA_PCT, Math.ceil(limpio(mayor / PASO_ESCALA_PCT)) * PASO_ESCALA_PCT);
}

const acotar = (valorPct: number, escalaPct: number): number => (Number.isNaN(valorPct) ? 0 : Math.min(1, Math.max(0, valorPct) / escalaPct));

/** El punto del arco a una fracción de la escala, a un radio dado. */
function punto(fraccion: number, radio: number): readonly [number, number] {
  const angulo = fraccion * Math.PI;
  return [coordenada(CENTRO - radio * Math.cos(angulo)), coordenada(CENTRO - radio * Math.sin(angulo))];
}

const arco = (fraccion: number): string => {
  const [x, y] = punto(fraccion, RADIO);
  return `M${coordenada(CENTRO - RADIO).toFixed(1)} ${CENTRO.toFixed(1)}A${RADIO} ${RADIO} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`;
};

export function geometriaDial(valorPct: number, escalaPct: number, promedioPct: number | null = null): GeometriaDial {
  const escala = Number.isFinite(escalaPct) && escalaPct > 0 ? escalaPct : ESCALA_MINIMA_PCT;
  const fraccion = acotar(valorPct, escala);
  let marca: MarcaDial | null = null;
  if (promedioPct !== null) {
    const f = acotar(promedioPct, escala);
    const [x1, y1] = punto(f, RADIO_MARCA_INTERIOR);
    const [x2, y2] = punto(f, RADIO_MARCA_EXTERIOR);
    marca = { x1, y1, x2, y2 };
  }
  return { escalaPct: escala, fraccion, lleno: fraccion >= 1, fondo: arco(1), relleno: fraccion > 0 ? arco(fraccion) : null, marca };
}
