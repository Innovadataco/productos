import type { Azar } from "@/pantallas/esfera/tipos";

/** Congruencial con semilla: la misma semilla repite la misma secuencia en [0, 1). */
export function azarSembrado(semilla = 1): Azar {
  let actual = semilla >>> 0;
  return () => {
    actual = (Math.imul(actual, 1664525) + 1013904223) >>> 0;
    return actual / 2 ** 32;
  };
}
