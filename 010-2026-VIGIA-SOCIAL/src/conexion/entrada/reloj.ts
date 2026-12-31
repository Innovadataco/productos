/** El reloj de verdad. */
import type { Reloj } from "../../pantallas/entrada/puertos";

/** Lo que se usa de `window`. */
export interface VentanaDelReloj {
  readonly Date: { now(): number };
  setTimeout(hacer: () => void, ms: number): number;
  clearTimeout(id: number): void;
}

/** Se llama sobre la ventana: sueltas, sus funciones fallan. */
export function crearReloj(ventana: VentanaDelReloj): Reloj {
  return {
    ahora: () => ventana.Date.now(),
    programar(ms, hacer) {
      const id = ventana.setTimeout(hacer, ms);
      return () => ventana.clearTimeout(id);
    },
  };
}
