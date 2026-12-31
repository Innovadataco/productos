/** Reloj de mentira: el tiempo solo pasa cuando la prueba lo pide, sin temporizadores de verdad. */
import type { Reloj } from "@/agente/reloj";

interface Espera {
  readonly hasta: number;
  readonly resolver: () => void;
}

/** Bastantes microtareas para que cada ciclo llegue a su siguiente espera. */
const VUELTAS_DE_MICROTAREA = 50;

export async function asentar(): Promise<void> {
  for (let i = 0; i < VUELTAS_DE_MICROTAREA; i += 1) await Promise.resolve();
}

export function crearRelojSimulado(inicio = Date.UTC(2026, 0, 1)) {
  let actual = inicio;
  const esperas = new Set<Espera>();

  const reloj: Reloj = {
    ahora: () => new Date(actual),
    esperar: (ms, senal) =>
      new Promise((resolver) => {
        if (senal.aborted) return resolver();
        const terminar = () => {
          esperas.delete(espera);
          senal.removeEventListener("abort", terminar);
          resolver();
        };
        const espera: Espera = { hasta: actual + ms, resolver: terminar };
        esperas.add(espera);
        senal.addEventListener("abort", terminar);
      }),
  };

  const siguiente = (limite: number) =>
    [...esperas].filter((e) => e.hasta <= limite).sort((a, b) => a.hasta - b.hasta)[0];

  return {
    reloj,
    /** Cumple en orden las esperas que vencen dentro del plazo. */
    async avanzar(ms: number): Promise<void> {
      const meta = actual + ms;
      await asentar();
      for (let espera = siguiente(meta); espera; espera = siguiente(meta)) {
        actual = Math.max(actual, espera.hasta);
        espera.resolver();
        await asentar();
      }
      actual = meta;
    },
    /** La hora del equipo cambia sin que venza nada. */
    saltar(ms: number): void {
      actual += ms;
    },
    pendientes: () => esperas.size,
  };
}
