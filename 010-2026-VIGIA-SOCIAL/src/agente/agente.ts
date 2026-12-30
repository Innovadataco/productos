/**
 * Proceso agente de 010. En la fase A solo arranca, deja registro y se apaga limpio ante SIGTERM o SIGINT.
 */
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
}

/** El máximo que admite `setInterval`: el temporizador no hace nada, solo impide que Node termine. */
const LATIDO_MS = 2 ** 31 - 1;

export interface Agente {
  /** Se resuelve con el código de salida al recibir la primera señal; se rechaza si no puede arrancar. */
  iniciar(): Promise<number>;
}

export function crearAgente({ registro, proceso }: OpcionesAgente): Agente {
  return Object.freeze({
    iniciar(): Promise<number> {
      return new Promise((resolver, rechazar) => {
        const latido = setInterval(() => {}, LATIDO_MS);
        const manejadores = SENALES.map((senal) => ({ senal, manejador: () => apagar(senal) }));
        const soltar = (): void => {
          manejadores.forEach((m) => proceso.off(m.senal, m.manejador));
          clearInterval(latido);
        };
        const apagar = (senal: Senal): void => {
          soltar();
          resolver(0);
          try {
            registro.info("agente apagado", { senal });
          } catch (error) {
            // El registro es lo que falló: el aviso va por stderr y el apagado sigue siendo limpio.
            const motivo = error instanceof Error ? error.message : "error desconocido";
            process.stderr.write(`agente apagado; no se pudo registrar: ${motivo}\n`);
          }
        };
        manejadores.forEach((m) => proceso.once(m.senal, m.manejador));
        try {
          registro.info("agente arrancó");
        } catch (error) {
          soltar();
          rechazar(error);
        }
      });
    },
  });
}
