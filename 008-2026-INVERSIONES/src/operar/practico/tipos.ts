/** Lo que entrega la proyección de la especie (proyeccion.ts) a la vista práctica. Puro: números y estados, sin texto. */
export interface PuntoProyeccionEspecie {
  readonly mes: number;
  readonly p5: number;
  readonly p50: number;
  readonly p95: number;
}

export type ProyeccionEspecie =
  | {
      readonly estado: "OK";
      /** El precio con el que arranca cada trayectoria (el de trii Pro que escribió el dueño o su último cierre). */
      readonly referencia: number;
      readonly puntos: readonly PuntoProyeccionEspecie[];
    }
  | { readonly estado: "HISTORIA_CORTA"; readonly dias: number }
  | { readonly estado: "SIN_CIERRES" };
