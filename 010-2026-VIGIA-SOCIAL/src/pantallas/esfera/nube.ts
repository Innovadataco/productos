import { ANGULO_DORADO, PARTICULAS, PASO_PERMUTACION } from "./parametros";
import type { Azar, Nube } from "./tipos";

const DISPERSION_MINIMA = 0.5;
const DISPERSION_EXTRA = 1.7;
/** Frecuencia con que el matiz ondula a lo largo de la espiral. */
const ONDA_MATIZ = 0.13;

/** Punto `indice` de la espiral de Fibonacci sobre la esfera de radio 1. */
function ubicar(base: Float32Array, matiz: Float32Array, posicion: number, indice: number): void {
  const y = 1 - (2 * (indice + 0.5)) / PARTICULAS;
  const r = Math.sqrt(1 - y * y);
  const angulo = indice * ANGULO_DORADO;
  base[3 * posicion] = Math.cos(angulo) * r;
  base[3 * posicion + 1] = y;
  base[3 * posicion + 2] = Math.sin(angulo) * r;
  matiz[posicion] = (Math.sin(angulo * ONDA_MATIZ) + 1) / 2;
}

/** Dirección al azar y distancia entre 0,5 y 2,2 radios. */
function dispersar(dispersion: Float32Array, posicion: number, azar: Azar): void {
  const giro = azar() * Math.PI * 2;
  const z = azar() * 2 - 1;
  const w = Math.sqrt(1 - z * z);
  const distancia = DISPERSION_MINIMA + azar() * DISPERSION_EXTRA;
  dispersion[3 * posicion] = Math.cos(giro) * w * distancia;
  dispersion[3 * posicion + 1] = z * distancia;
  dispersion[3 * posicion + 2] = Math.sin(giro) * w * distancia;
}

export function crearNube(azar: Azar): Nube {
  const base = new Float32Array(3 * PARTICULAS);
  const dispersion = new Float32Array(3 * PARTICULAS);
  const matiz = new Float32Array(PARTICULAS);
  for (let posicion = 0; posicion < PARTICULAS; posicion += 1) {
    ubicar(base, matiz, posicion, (posicion * PASO_PERMUTACION) % PARTICULAS);
    dispersar(dispersion, posicion, azar);
  }
  return { cantidad: PARTICULAS, base, dispersion, matiz };
}
