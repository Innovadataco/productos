/**
 * Decide cuándo bajar a 1.200 puntos. Mide el intervalo entre cuadros (incluye el costo de pintar),
 * en tandas de 30. Baja una sola vez y no vuelve a subir, para que no oscile.
 */
import {
  CUADROS_PROMEDIO,
  LIMITE_CUADRO_MS,
  MUESTRA_MAXIMA_MS,
  PARTICULAS,
  PARTICULAS_REDUCIDAS,
} from "./parametros";

export interface Fluidez {
  /** Hora del cuadro anterior; `null` al empezar o al reanudar. */
  readonly anterior: number | null;
  readonly suma: number;
  readonly cuadros: number;
  readonly reducida: boolean;
}

export function crearFluidez(): Fluidez {
  return { anterior: null, suma: 0, cuadros: 0, reducida: false };
}

export function registrarCuadro(fluidez: Fluidez, ms: number): Fluidez {
  if (fluidez.anterior === null || fluidez.reducida) return { ...fluidez, anterior: ms };
  const suma = fluidez.suma + Math.min(ms - fluidez.anterior, MUESTRA_MAXIMA_MS);
  const cuadros = fluidez.cuadros + 1;
  if (cuadros < CUADROS_PROMEDIO) return { ...fluidez, anterior: ms, suma, cuadros };
  return { anterior: ms, suma: 0, cuadros: 0, reducida: suma / cuadros > LIMITE_CUADRO_MS };
}

/** El primer cuadro tras reanudar no se mide (su intervalo es la pausa) y la tanda a medias se descarta. */
export function pausarFluidez(fluidez: Fluidez): Fluidez {
  return { ...fluidez, anterior: null, suma: 0, cuadros: 0 };
}

export function cuantosPuntos(fluidez: Fluidez): number {
  return fluidez.reducida ? PARTICULAS_REDUCIDAS : PARTICULAS;
}
