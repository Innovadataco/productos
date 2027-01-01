/**
 * El ciclo de las conexiones con X: a cada cliente, identificar lo recién conectado y retirar lo pendiente. Va aparte
 * de leer para que un retiro lento no frene la lectura, y el vistazo no espera a las rondas. Cada ronda tiene un
 * presupuesto: agotado, no toma otro paso ni otra fila, así que ocupa su cupo ese tiempo más lo que tarde el paso o
 * la fila que ya había empezado.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import { rotados } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

export interface DepsConexiones {
  clientes(): Promise<readonly string[]>;
  atender(cliente: string, senal: AbortSignal): Promise<void>;
  readonly registro: Registro;
  readonly reloj: Pick<Reloj, "ahora">;
}

export type TareaConexiones = ((senal: AbortSignal) => Promise<void>) & {
  /** Se resuelve cuando no queda ninguna ronda en curso. */
  reposo(): Promise<void>;
};

const CLIENTES_A_LA_VEZ = 4;
const PRESUPUESTO_DE_RONDA_MS = 60_000;
/** Tras una ronda que falla, como al leer. */
const TREGUA_MS = 60_000;

export function crearTareaConexiones(d: DepsConexiones): TareaConexiones {
  const enCurso = new Map<string, Promise<void>>();
  /** Por dónde empieza el siguiente vistazo: donde se quedó este, para que los cupos alcancen a todos. */
  let siguiente = 0;
  const treguas = new Map<string, number>();

  /** Una tregua del futuro (el reloj cambió) cuenta como cumplida. */
  const enTregua = (cliente: string): boolean => {
    const desde = treguas.get(cliente);
    const ahora = d.reloj.ahora().getTime();
    return desde !== undefined && desde <= ahora && ahora - desde < TREGUA_MS;
  };

  const alFallar = (cliente: string, error: unknown): void => {
    treguas.set(cliente, d.reloj.ahora().getTime());
    anotarSinCaer("falló la conexión de un cliente", () =>
      d.registro.error("falló la conexión de un cliente", {
        ciclo: "conexiones", cliente, motivo: motivoMostrable(error),
      }),
    );
  };

  const lanzar = (cliente: string, senal: AbortSignal): void => {
    // Solo se mira entre pasos y filas: no corta envíos.
    const deLaRonda = AbortSignal.any([senal, AbortSignal.timeout(PRESUPUESTO_DE_RONDA_MS)]);
    const trabajo = d
      .atender(cliente, deLaRonda)
      .catch((error: unknown) => alFallar(cliente, error))
      .finally(() => void enCurso.delete(cliente));
    enCurso.set(cliente, trabajo);
  };

  const vistazo = async (senal: AbortSignal): Promise<void> => {
    for (const cliente of rotados(await d.clientes(), siguiente)) {
      if (senal.aborted || enCurso.size >= CLIENTES_A_LA_VEZ) return;
      siguiente += 1;
      if (!enCurso.has(cliente) && !enTregua(cliente)) lanzar(cliente, senal);
    }
  };

  return Object.assign(vistazo, {
    reposo: async (): Promise<void> => {
      while (enCurso.size > 0) await Promise.all(enCurso.values());
    },
  });
}
