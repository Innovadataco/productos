/**
 * Lo último que se supo del modelo. Empieza sin saberse: ninguna mención se toma sin que una sonda haya pasado, y tras
 * una parada se vuelve a probar, con esperas cada vez más largas.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import type { Cola } from "@/analisis/cola";
import { esperaDelCiclo } from "@/analisis/espera";
import type { Sonda } from "@/analisis/sonda";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

export interface DepsDelModelo {
  readonly cola: Cola;
  readonly sonda: Sonda;
  readonly reloj: Reloj;
  readonly registro: Registro;
}

/** «cortada»: la sonda no pasó porque el agente se está apagando; no dice nada del modelo. */
export type Prueba = "vivo" | "caido" | "cortada";

export interface EstadoDelModelo {
  /** Si no está vivo y ya toca, prueba. `true` solo si se puede tomar una mención. */
  listo(senal: AbortSignal): Promise<boolean>;
  probar(senal: AbortSignal): Promise<Prueba>;
  /** `marcar`: que en todos los clientes se vea que el modelo no responde. */
  parar(marcar: boolean, senal: AbortSignal): Promise<void>;
}

export function crearEstadoDelModelo({ cola, sonda, reloj, registro }: DepsDelModelo): EstadoDelModelo {
  let vivo = false;
  let paradas = 0;
  let proximaPrueba = 0;
  let porLimpiar = false;

  /** Nunca lanza: si lanzara al marcar, el ciclo seguiría tomando menciones sin modelo. `false` si alguno quedó. */
  const enTodos = async (senal: AbortSignal, hacer: (cliente: string) => Promise<void>): Promise<boolean> => {
    let enTodosHecho = true;
    const alFallar = (cliente: string | undefined, error: unknown): void => {
      enTodosHecho = false;
      anotarSinCaer("anotar el estado del modelo", () =>
        registro.error("no se pudo anotar el estado del modelo", {
          ciclo: "clasificar",
          cliente,
          error: motivoMostrable(error),
        }),
      );
    };
    try {
      await porCadaCliente(await cola.clientes(), { vuelta: 0, aLaVez: 1, senal, alFallar }, hacer);
    } catch (error) {
      alFallar(undefined, error);
    }
    return enTodosHecho;
  };

  /** Una marca que no se pudo quitar diría que el modelo sigue caído: se insiste en la vuelta siguiente. */
  const limpiar = async (senal: AbortSignal): Promise<void> => {
    porLimpiar = !(await enTodos(senal, (cliente) => cola.limpiarSinRespuesta(cliente)));
  };

  const probar = async (senal: AbortSignal): Promise<Prueba> => {
    // Una sonda que lanza vale lo mismo que una que no pasa.
    const falla = await sonda(senal).catch(motivoMostrable);
    if (falla === null) return "vivo";
    if (senal.aborted) return "cortada";
    anotarSinCaer("la sonda no pasó", () => registro.warn("la sonda no pasó", { ciclo: "clasificar", causa: falla }));
    return "caido";
  };

  const parar = async (marcar: boolean, senal: AbortSignal): Promise<void> => {
    vivo = false;
    paradas += 1;
    const espera = esperaDelCiclo(paradas);
    proximaPrueba = reloj.ahora().getTime() + espera;
    anotarSinCaer("clasificar en espera", () =>
      registro.warn("se detiene la clasificación", { ciclo: "clasificar", paradas, esperaMs: espera }),
    );
    if (!marcar) return;
    await enTodos(senal, (cliente) => cola.marcarSinRespuesta(cliente, reloj.ahora()));
  };

  /** Si la hora del equipo retrocede, lo que falta nunca supera la espera puesta. */
  const todaviaNo = (): boolean => {
    const falta = proximaPrueba - reloj.ahora().getTime();
    return paradas > 0 && falta > 0 && falta <= esperaDelCiclo(paradas);
  };

  const listo = async (senal: AbortSignal): Promise<boolean> => {
    if (senal.aborted) return false;
    if (vivo) {
      if (porLimpiar) await limpiar(senal);
      return true;
    }
    if (todaviaNo()) return false;
    const prueba = await probar(senal);
    if (prueba === "caido") await parar(true, senal);
    if (prueba !== "vivo") return false;
    vivo = true;
    paradas = 0;
    await limpiar(senal);
    return true;
  };

  return Object.freeze({ listo, probar, parar });
}
