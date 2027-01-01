import {
  ALCANCE,
  ANCHO_MAXIMO_RADIO,
  CENTRO_POR_ALTO,
  CUADROS_POR_SEGUNDO,
  DENSIDAD_MAXIMA,
  DT_MAXIMO_S,
  RADIO_POR_ALTO,
  RADIO_POR_ANCHO,
  SUAVIZADO_ZONA,
} from "./parametros";
import type { Medida, Medidas, Zona } from "./tipos";

/** Si el texto le quita sitio, sube y se encoge hasta caber entera; con sitio de sobra queda como en el boceto. */
function acomodar(radio: number, cy: number, zona: Zona | undefined) {
  if (!zona) return { radio, cy };
  const cabe = Math.max(0, zona.piso - zona.techo) / 2 / ALCANCE;
  const suyo = Math.min(radio, cabe);
  return { radio: suyo, cy: Math.min(cy, zona.piso - suyo * ALCANCE) };
}

export function calcularMedidas({ ancho, alto, densidad, zona }: Medida): Medidas {
  const radio = Math.min(Math.min(ancho, ANCHO_MAXIMO_RADIO) * RADIO_POR_ANCHO, alto * RADIO_POR_ALTO);
  return {
    ancho,
    alto,
    densidad: Math.min(densidad || 1, DENSIDAD_MAXIMA),
    cx: ancho / 2,
    ...acomodar(radio, alto * CENTRO_POR_ALTO, zona),
  };
}

/** Menos de esto, en píxeles CSS, no se nota. */
const TOLERANCIA_PX = 0.1;

export const mismoSitio = (a: Medidas, b: Medidas): boolean =>
  Math.abs(a.radio - b.radio) < TOLERANCIA_PX && Math.abs(a.cy - b.cy) < TOLERANCIA_PX;

/** Un paso hacia el sitio nuevo, igual de rápido a cualquier ritmo de pantalla. */
export function acercarMedidas(desde: Medidas, meta: Medidas, dt: number): Medidas {
  if (mismoSitio(desde, meta)) return meta;
  const cuadros = Math.max(0, Math.min(dt, DT_MAXIMO_S)) * CUADROS_POR_SEGUNDO;
  const peso = 1 - (1 - SUAVIZADO_ZONA) ** cuadros;
  return { ...meta, radio: desde.radio + (meta.radio - desde.radio) * peso, cy: desde.cy + (meta.cy - desde.cy) * peso };
}
