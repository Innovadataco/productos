/** Un solo cuadro en curso: arranca, para y reanuda. */
import type { EntornoEsfera } from "./tipos";

export interface Bucle {
  readonly arrancar: () => void;
  readonly parar: () => void;
}

export function crearBucle(
  entorno: Pick<EntornoEsfera, "pedirCuadro" | "cancelarCuadro">,
  alCuadro: (ms: number) => void,
): Bucle {
  let pendiente: number | null = null;
  const siguiente = (ms: number) => {
    pendiente = entorno.pedirCuadro(siguiente);
    alCuadro(ms);
  };
  return {
    arrancar: () => {
      if (pendiente === null) pendiente = entorno.pedirCuadro(siguiente);
    },
    parar: () => {
      if (pendiente !== null) entorno.cancelarCuadro(pendiente);
      pendiente = null;
    },
  };
}
