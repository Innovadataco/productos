/**
 * Proceso agente de 010: arranca, pone a correr sus ciclos y ante SIGTERM o SIGINT se apaga limpio, esperando lo que
 * esté en curso hasta agotar la gracia.
 */
import { anotarSinCaer, type Ciclo } from "@/agente/ciclo";
import { relojReal } from "@/agente/reloj";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

const SENALES = ["SIGTERM", "SIGINT"] as const;
type Senal = (typeof SENALES)[number];

/** Lo que el agente necesita de `process`; inyectable para probarlo sin señales reales. */
export interface ProcesoConSenales {
  once(senal: Senal, manejador: () => void): unknown;
  off(senal: Senal, manejador: () => void): unknown;
}

export interface OpcionesAgente {
  readonly registro: Registro;
  readonly proceso: ProcesoConSenales;
  readonly ciclos?: readonly Ciclo[];
  /** Cuánto se espera al apagar a lo que esté en curso. */
  readonly graciaMs?: number;
}

/** El máximo que admite `setInterval`: el temporizador no hace nada, solo impide que Node termine. */
const LATIDO_MS = 2 ** 31 - 1;
/** Menos que los 30 s que suele dar quien detiene el proceso antes de matarlo. */
const GRACIA_MS = 25_000;

export interface Agente {
  /** Se resuelve con el código de salida tras la primera señal; se rechaza si no puede arrancar. */
  iniciar(): Promise<number>;
}

interface Marcha {
  /** Se resuelve cuando todos han acabado. */
  readonly todos: Promise<unknown>;
  sinAcabar(): readonly string[];
}

/** Pone a correr todos a la vez; el que acabe o se rompa por su cuenta se anota y no arrastra a los demás. */
function ponerEnMarcha(ciclos: readonly Ciclo[], senal: AbortSignal, registro: Registro): Marcha {
  const vivos = new Set(ciclos);
  const seguir = async (ciclo: Ciclo): Promise<void> => {
    const { nombre } = ciclo;
    try {
      await ciclo.correr(senal);
      if (senal.aborted) return;
      anotarSinCaer(`terminó el ciclo ${nombre}`, () =>
        registro.error("un ciclo terminó sin que se lo pidieran", { ciclo: nombre }),
      );
    } catch (error) {
      anotarSinCaer(`se rompió el ciclo ${nombre}`, () =>
        registro.error("un ciclo se rompió", { ciclo: nombre, error: motivoMostrable(error) }),
      );
    } finally {
      vivos.delete(ciclo);
    }
  };
  return { todos: Promise.all(ciclos.map(seguir)), sinAcabar: () => [...vivos].map((ciclo) => ciclo.nombre) };
}

async function esperarConGracia(todos: Promise<unknown>, graciaMs: number): Promise<void> {
  const plazo = new AbortController();
  await Promise.race([todos, relojReal.esperar(graciaMs, plazo.signal)]);
  // Si acabaron antes, el temporizador de la gracia no puede quedar vivo.
  plazo.abort();
}

export function crearAgente({ registro, proceso, ciclos = [], graciaMs = GRACIA_MS }: OpcionesAgente): Agente {
  return Object.freeze({
    iniciar(): Promise<number> {
      return new Promise((resolver, rechazar) => {
        const latido = setInterval(() => {}, LATIDO_MS);
        const corte = new AbortController();
        let marcha: Marcha | undefined;
        const manejadores = SENALES.map((senal) => ({ senal, manejador: () => void apagar(senal) }));
        // Sin oyentes, una segunda señal termina el proceso por la vía normal.
        const soltarSenales = (): void => manejadores.forEach((m) => proceso.off(m.senal, m.manejador));

        const terminar = (senal: Senal): void => {
          clearInterval(latido);
          const colgados = marcha?.sinAcabar() ?? [];
          if (colgados.length > 0) {
            anotarSinCaer("vencida la gracia", () =>
              registro.warn("vencida la gracia con ciclos sin acabar", { ciclos: colgados }),
            );
          }
          anotarSinCaer("agente apagado", () => registro.info("agente apagado", { senal }));
          resolver(0);
        };

        const apagar = async (senal: Senal): Promise<void> => {
          soltarSenales();
          corte.abort();
          // Sin ciclos no hay nada que esperar: se apaga en el acto.
          if (marcha && ciclos.length > 0) await esperarConGracia(marcha.todos, graciaMs);
          terminar(senal);
        };

        manejadores.forEach((m) => proceso.once(m.senal, m.manejador));
        try {
          registro.info("agente arrancó");
        } catch (error) {
          soltarSenales();
          clearInterval(latido);
          rechazar(error);
          return;
        }
        marcha = ponerEnMarcha(ciclos, corte.signal, registro);
      });
    },
  });
}
