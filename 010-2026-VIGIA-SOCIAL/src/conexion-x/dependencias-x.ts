/** Con qué habla el conector con X en un proceso de verdad (agente y web); no en `src/x/`, que no puede nombrar el `fetch` global. */
import { randomBytes } from "node:crypto";
import type { DependenciasX } from "@/x/transporte";

/** Rechaza en cuanto se aborte la señal: si no, cancelar aguardaría la espera entera. */
function esperar(ms: number, senal?: AbortSignal): Promise<void> {
  return new Promise((resolver, rechazar) => {
    // Una señal ya abortada no vuelve a avisar.
    if (senal?.aborted) return rechazar(senal.reason);
    const cortar = (): void => {
      clearTimeout(temporizador);
      rechazar(senal?.reason);
    };
    const temporizador = setTimeout(() => {
      senal?.removeEventListener("abort", cortar);
      resolver();
    }, ms);
    senal?.addEventListener("abort", cortar, { once: true });
  });
}

export function crearDependenciasX(): DependenciasX {
  return Object.freeze({
    fetch: (entrada, opciones) => globalThis.fetch(entrada, opciones),
    ahora: () => new Date(),
    esperar,
    azar: Math.random,
    bytesAleatorios: (n: number) => new Uint8Array(randomBytes(n)),
  } satisfies DependenciasX);
}
