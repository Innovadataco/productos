/** Colores precalculados, para no crear cadenas en cada cuadro. */
import { PASOS_COLOR, TONOS } from "./parametros";

type Color = readonly [number, number, number];
type Par = readonly [Color, Color];

const CALMA: Par = [
  [196, 255, 235],
  [92, 190, 255],
];
const ALERTA: Par = [
  [255, 214, 150],
  [255, 48, 98],
];
const HALO: Par = [
  [20, 120, 160],
  [230, 30, 70],
];

export interface Paleta {
  /** Color de cada punto: `[paso de s][tono]`. */
  readonly puntos: readonly (readonly string[])[];
  /** Color del halo en cada paso, como «r,g,b»; la opacidad la pone el pintor. */
  readonly halo: readonly string[];
}

function mezclar(a: Color, b: Color, k: number): Color {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const comoTexto = (color: Color): string => color.map(Math.round).join(",");

export function crearPaleta(): Paleta {
  const pasos = Array.from({ length: PASOS_COLOR }, (_, paso) => paso / (PASOS_COLOR - 1));
  const tonosDe = (s: number) => {
    const desde = mezclar(CALMA[0], ALERTA[0], s);
    const hasta = mezclar(CALMA[1], ALERTA[1], s);
    return Array.from({ length: TONOS }, (_, tono) => `rgb(${comoTexto(mezclar(desde, hasta, tono / (TONOS - 1)))})`);
  };
  return { puntos: pasos.map(tonosDe), halo: pasos.map((s) => comoTexto(mezclar(HALO[0], HALO[1], s))) };
}

/** Paso de la tabla que corresponde a `s` entre 0 y 1. */
export function pasoDe(s: number): number {
  return Math.round(Math.max(0, Math.min(1, s)) * (PASOS_COLOR - 1));
}
