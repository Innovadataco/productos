import {
  ANCHO_MAXIMO_RADIO,
  CENTRO_POR_ALTO,
  DENSIDAD_MAXIMA,
  RADIO_POR_ALTO,
  RADIO_POR_ANCHO,
} from "./parametros";
import type { Medida, Medidas } from "./tipos";

export function calcularMedidas({ ancho, alto, densidad }: Medida): Medidas {
  return {
    ancho,
    alto,
    densidad: Math.min(densidad || 1, DENSIDAD_MAXIMA),
    radio: Math.min(Math.min(ancho, ANCHO_MAXIMO_RADIO) * RADIO_POR_ANCHO, alto * RADIO_POR_ALTO),
    cx: ancho / 2,
    cy: alto * CENTRO_POR_ALTO,
  };
}
