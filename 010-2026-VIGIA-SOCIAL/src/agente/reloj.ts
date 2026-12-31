/** El tiempo de los ciclos, inyectable para probarlos sin esperar de verdad. */
export interface Reloj {
  ahora(): Date;
  /** Se resuelve al cumplirse el plazo o al abortar la señal; nunca rechaza. */
  esperar(ms: number, senal: AbortSignal): Promise<void>;
}

function esperar(ms: number, senal: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    // Una señal ya abortada no vuelve a avisar: hay que mirarla antes de armar el temporizador.
    if (senal.aborted) return resolver();
    const terminar = (): void => {
      clearTimeout(temporizador);
      senal.removeEventListener("abort", terminar);
      resolver();
    };
    const temporizador = setTimeout(terminar, ms);
    senal.addEventListener("abort", terminar);
  });
}

export const relojReal: Reloj = Object.freeze({ ahora: () => new Date(), esperar });
