/** Posiciones del dibujo en HTML: el SVG usa un viewBox de 1000 de ancho y lo demás va en % y px. */
import { ANCHO } from "./geometria";

export const pct = (x: number): number => Math.round((x / ANCHO) * 10000) / 100;
export const px = (y: number): string => `${Math.round(y * 10) / 10}px`;
