/** Colores precalculados, para no crear cadenas en cada cuadro. */
import { LISO_PASOS, PASOS_COLOR, TONOS, VACIA_PASOS } from "./parametros";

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
/** Los de BOCETO-4-ENTRADA, para los tonos lisos: en 0,55 dan un malva. */
const CALMA_LISA: Par = [
  [60, 120, 255],
  [134, 230, 255],
];
const ALERTA_LISA: Par = [
  [255, 48, 88],
  [255, 190, 150],
];
const HALO: Par = [
  [20, 120, 160],
  [230, 30, 70],
];

/** Sin nivel: gris claro, ni el azul de la calma ni el rojo de la alerta. */
const VACIA: Par = [
  [238, 240, 246],
  [168, 172, 180],
];
const HALO_VACIA: Color = [150, 154, 162];

export interface Paleta {
  /** Color de cada punto: `[paso de s][tono]`. */
  readonly puntos: readonly (readonly string[])[];
  /** Color del halo en cada paso, como «r,g,b»; la opacidad la pone el pintor. */
  readonly halo: readonly string[];
  /** `[escalón de liso][paso de s][tono]`: del escalón 0 (los de siempre) al último (los del boceto). */
  readonly lisos: readonly (readonly (readonly string[])[])[];
  /** `[escalón de vacía][paso de s][tono]`: del color del nivel, en el 0, al gris. */
  readonly vacios: readonly (readonly (readonly string[])[])[];
  /** `[escalón de vacía][paso de s]`: el halo, igual. */
  readonly halosVacios: readonly (readonly string[])[];
}

function mezclar(a: Color, b: Color, k: number): Color {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

const comoTexto = (color: Color): string => color.map(Math.round).join(",");

/** El color de un tono (0 a 1 entre los dos extremos) en el punto `s` entre calma y alerta. */
function colorDe(calma: Par, alerta: Par, s: number, tono: number): Color {
  return mezclar(mezclar(calma[0], alerta[0], s), mezclar(calma[1], alerta[1], s), tono);
}

function tabla(pasos: readonly number[], liso: number): readonly (readonly string[])[] {
  const color = (s: number, tono: number) =>
    mezclar(colorDe(CALMA, ALERTA, s, tono), colorDe(CALMA_LISA, ALERTA_LISA, s, tono), liso);
  return pasos.map((s) => Array.from({ length: TONOS }, (_, i) => `rgb(${comoTexto(color(s, i / (TONOS - 1)))})`));
}

function tablaVacia(pasos: readonly number[], vacia: number): readonly (readonly string[])[] {
  const color = (s: number, tono: number) =>
    mezclar(colorDe(CALMA, ALERTA, s, tono), mezclar(VACIA[0], VACIA[1], tono), vacia);
  return pasos.map((s) => Array.from({ length: TONOS }, (_, i) => `rgb(${comoTexto(color(s, i / (TONOS - 1)))})`));
}

const escalones = <T>(cuantos: number, crear: (peso: number) => T): readonly T[] =>
  Array.from({ length: cuantos }, (_, i) => crear(i / (cuantos - 1)));

export function crearPaleta(): Paleta {
  const pasos = Array.from({ length: PASOS_COLOR }, (_, paso) => paso / (PASOS_COLOR - 1));
  return {
    puntos: tabla(pasos, 0),
    halo: pasos.map((s) => comoTexto(mezclar(HALO[0], HALO[1], s))),
    lisos: escalones(LISO_PASOS, (liso) => tabla(pasos, liso)),
    vacios: escalones(VACIA_PASOS, (vacia) => tablaVacia(pasos, vacia)),
    halosVacios: escalones(VACIA_PASOS, (vacia) =>
      pasos.map((s) => comoTexto(mezclar(mezclar(HALO[0], HALO[1], s), HALO_VACIA, vacia))),
    ),
  };
}

/** Paso de la tabla que corresponde a `s` entre 0 y 1. */
export function pasoDe(s: number): number {
  return Math.round(Math.max(0, Math.min(1, s)) * (PASOS_COLOR - 1));
}
