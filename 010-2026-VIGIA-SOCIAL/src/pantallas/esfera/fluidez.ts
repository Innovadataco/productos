/**
 * Decide cuándo bajar a 1.200 puntos. Mide el intervalo entre cuadros (incluye el costo de pintar),
 * en tandas de 30. Baja solo con dos tandas lentas seguidas (un tirón al arrancar no basta); una buena reinicia la
 * cuenta. Baja una sola vez y no vuelve a subir, para que no oscile.
 */
import {
  CUADROS_PROMEDIO,
  LIMITE_CUADRO_MS,
  MUESTRA_MAXIMA_MS,
  PARTICULAS,
  PARTICULAS_REDUCIDAS,
  TANDAS_LENTAS,
} from "./parametros";

export interface Fluidez {
  /** Hora del cuadro anterior; `null` al empezar o al reanudar. */
  readonly anterior: number | null;
  readonly suma: number;
  readonly cuadros: number;
  /** Tandas lentas seguidas. */
  readonly lentas: number;
  readonly reducida: boolean;
}

export function crearFluidez(): Fluidez {
  return { anterior: null, suma: 0, cuadros: 0, lentas: 0, reducida: false };
}

export function registrarCuadro(fluidez: Fluidez, ms: number): Fluidez {
  if (fluidez.anterior === null || fluidez.reducida) return { ...fluidez, anterior: ms };
  const suma = fluidez.suma + Math.min(ms - fluidez.anterior, MUESTRA_MAXIMA_MS);
  const cuadros = fluidez.cuadros + 1;
  if (cuadros < CUADROS_PROMEDIO) return { ...fluidez, anterior: ms, suma, cuadros };
  const lentas = suma / cuadros > LIMITE_CUADRO_MS ? fluidez.lentas + 1 : 0;
  return { anterior: ms, suma: 0, cuadros: 0, lentas, reducida: lentas >= TANDAS_LENTAS };
}

/**
 * El primer cuadro tras reanudar no se mide (su intervalo es la pausa). Se descartan la tanda a medias y la lenta ya
 * contada: una pausa no es evidencia de lentitud.
 */
export function pausarFluidez(fluidez: Fluidez): Fluidez {
  return { ...fluidez, anterior: null, suma: 0, cuadros: 0, lentas: 0 };
}

export function cuantosPuntos(fluidez: Fluidez): number {
  return fluidez.reducida ? PARTICULAS_REDUCIDAS : PARTICULAS;
}
