/** Un bucle del agente: corre su tarea a su ritmo, sin solaparse y sin morir porque la tarea falle. */
import type { Reloj } from "@/agente/reloj";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

export interface Ciclo {
  readonly nombre: string;
  /** Se resuelve cuando la señal se aborta y la vuelta en curso acaba; nunca rechaza. */
  correr(senal: AbortSignal): Promise<void>;
  /** Pide otra vuelta sin esperar al plazo. */
  despertar(): void;
}

export interface OpcionesCiclo {
  readonly nombre: string;
  readonly cadaMs: number;
  tarea(senal: AbortSignal): Promise<void>;
  /** Lo que la tarea dejó en marcha: al apagarse el ciclo lo espera. */
  readonly reposo?: () => Promise<void>;
  readonly reloj: Reloj;
  readonly registro: Registro;
}

/** Registrar no puede tumbar a quien registra: si el registro falla, se dice por stderr. */
export function anotarSinCaer(que: string, anotar: () => void): void {
  try {
    anotar();
  } catch (error) {
    process.stderr.write(`${que}; no se pudo registrar: ${motivoMostrable(error)}\n`);
  }
}

export function crearCiclo({ nombre, cadaMs, tarea, reposo, reloj, registro }: OpcionesCiclo): Ciclo {
  let pedida = false;
  let espera: AbortController | undefined;

  const despertar = (): void => {
    pedida = true;
    espera?.abort();
  };

  const darVuelta = async (senal: AbortSignal): Promise<void> => {
    try {
      await tarea(senal);
    } catch (error) {
      anotarSinCaer(`falló el ciclo ${nombre}`, () =>
        registro.error("la tarea del ciclo falló", { ciclo: nombre, error: motivoMostrable(error) }),
      );
    }
  };

  /** Lo que falta desde el inicio de la vuelta; acotado por si la hora del equipo cambió. */
  const faltaDesde = (inicio: number): number =>
    Math.min(cadaMs, Math.max(0, inicio + cadaMs - reloj.ahora().getTime()));

  /** Aun sin nada que esperar pasa por el reloj: así las señales del sistema tienen su turno. */
  const dormir = async (inicio: number): Promise<void> => {
    espera = new AbortController();
    await reloj.esperar(pedida ? 0 : faltaDesde(inicio), espera.signal);
    espera = undefined;
  };

  const correr = async (senal: AbortSignal): Promise<void> => {
    senal.addEventListener("abort", despertar);
    while (!senal.aborted) {
      // Lo pedido hasta aquí lo cubre esta vuelta; lo que llegue durante ella, la siguiente.
      pedida = false;
      const inicio = reloj.ahora().getTime();
      await darVuelta(senal);
      if (!senal.aborted) await dormir(inicio);
    }
    senal.removeEventListener("abort", despertar);
    await reposo?.();
  };

  return Object.freeze({ nombre, correr, despertar });
}
