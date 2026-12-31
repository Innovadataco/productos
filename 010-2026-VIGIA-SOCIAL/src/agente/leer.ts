/**
 * El ciclo de leer: a cada cliente cuando le toca, dos a la vez y con un plazo. Mira seguido y casi siempre no le toca
 * a nadie.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import { motivoMostrable } from "@/errores";
import type { ResultadoCliente } from "@/lectura/leer-cliente";
import { datosDeError } from "@/lectura/registro-de-error";
import type { Registro } from "@/registro/log";

export interface Cadencia {
  readonly intervaloMs: number;
  /** Cuándo empezó la última lectura de menciones que terminó, según la base. */
  readonly ultimaEn: Date | null;
}

export interface DepsLeer {
  clientes(): Promise<readonly string[]>;
  cadencia(cliente: string): Promise<Cadencia>;
  leer(cliente: string, senal: AbortSignal): Promise<ResultadoCliente>;
  /** Corre también si la lectura falló: pudo guardar algo antes. */
  trasLeer(cliente: string): Promise<void>;
  readonly reloj: Reloj;
  readonly registro: Registro;
}

const A_LA_VEZ = 2;
/** Menos que los 5 min del turno: quien se cuelga lo suelta antes de que otro proceso pueda tomarlo. */
const PLAZO_MS = 4 * 60_000;
const REINTENTO_MS = 60_000;
/** No se llegó a leer: no hay que esperar el intervalo entero. */
const SIN_LEER: ReadonlySet<ResultadoCliente["resultado"]> = new Set(["ocupado", "turno_perdido", "borrado_fallido"]);

/** Cuándo se intentó leer a cada cliente y a quién no molestar todavía. Vive lo que el proceso. */
interface Agenda {
  readonly intentos: Map<string, number>;
  readonly treguas: Map<string, number>;
}

/** Un instante futuro (el reloj cambió) cuenta como cumplido: si no, no se leería hasta alcanzarlo. */
const cumplido = (desde: number, ms: number, ahora: number): boolean => desde > ahora || ahora - desde >= ms;

async function conPlazo<T>(reloj: Reloj, senal: AbortSignal, fn: (senal: AbortSignal) => Promise<T>): Promise<T> {
  const plazo = new AbortController();
  const fin = new AbortController();
  void reloj.esperar(PLAZO_MS, fin.signal).then(() => {
    if (!fin.signal.aborted) plazo.abort();
  });
  try {
    return await fn(AbortSignal.any([senal, plazo.signal]));
  } finally {
    fin.abort();
  }
}

export function crearTareaLeer(d: DepsLeer): (senal: AbortSignal) => Promise<void> {
  const agenda: Agenda = { intentos: new Map(), treguas: new Map() };
  const ahora = (): number => d.reloj.ahora().getTime();
  let vueltas = 0;

  const leLlego = async (cliente: string): Promise<boolean> => {
    const tregua = agenda.treguas.get(cliente);
    if (tregua !== undefined && !cumplido(tregua, REINTENTO_MS, ahora())) return false;
    agenda.treguas.delete(cliente);
    const { intervaloMs, ultimaEn } = await d.cadencia(cliente);
    const desde = agenda.intentos.get(cliente) ?? ultimaEn?.getTime();
    return desde === undefined || cumplido(desde, intervaloMs, ahora());
  };

  const leer = async (cliente: string, senal: AbortSignal): Promise<void> => {
    const inicio = ahora();
    agenda.intentos.set(cliente, inicio);
    const r = await conPlazo(d.reloj, senal, (s) => d.leer(cliente, s));
    if (SIN_LEER.has(r.resultado)) {
      agenda.intentos.delete(cliente);
      agenda.treguas.set(cliente, inicio);
    }
    const detalle = r.resultado === "ciclo" ? { ciclo_x: r.ciclo.resultado, motivo: r.ciclo.situacion.motivo } : {};
    anotarSinCaer("lectura terminada", () =>
      d.registro.info("lectura terminada", {
        ciclo: "leer", cliente, resultado: r.resultado, ...detalle, duracionMs: ahora() - inicio,
      }),
    );
  };

  const alFallar = (cliente: string, error: unknown): void => {
    agenda.treguas.set(cliente, ahora());
    d.registro.error("falló un cliente al leer", { ciclo: "leer", cliente, motivo: motivoMostrable(error), ...datosDeError(error) });
  };

  return async (senal) => {
    const vuelta = vueltas++;
    await porCadaCliente(await d.clientes(), { vuelta, aLaVez: A_LA_VEZ, senal, alFallar }, async (cliente) => {
      if (!(await leLlego(cliente))) return;
      try {
        await leer(cliente, senal);
      } catch (error) {
        anotarSinCaer("falló la lectura", () =>
          d.registro.error("falló la lectura", { ciclo: "leer", cliente, motivo: motivoMostrable(error), ...datosDeError(error) }),
        );
      }
      await d.trasLeer(cliente);
    });
  };
}
