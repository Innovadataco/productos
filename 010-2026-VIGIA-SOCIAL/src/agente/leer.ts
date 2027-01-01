/**
 * El ciclo de leer: a cada cliente cuando le toca, cuatro a la vez y con un plazo. Mira seguido y casi siempre no le
 * toca a nadie. El vistazo no espera a las lecturas: una colgada no frena a los demás.
 */
import { crearLimiteDeAvisos, SIN_CLAVE_COMPROBADA } from "@/agente/avisos";
import { anotarSinCaer } from "@/agente/ciclo";
import { rotados } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import { ErrorClaveMaestraAusente } from "@/cifrado/errores";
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

export type TareaLeer = ((senal: AbortSignal) => Promise<void>) & {
  /** Se resuelve cuando no queda ninguna lectura en curso. */
  reposo(): Promise<void>;
};

/** Falló antes de llamar a X: no se gastó nada y no hay que esperar el intervalo. */
export class FalloAntesDeLeer extends Error {
  constructor(readonly causa: unknown) {
    super("La lectura no llegó a empezar.");
    this.name = "FalloAntesDeLeer";
  }
}

const CUPOS = 4;
/** Menos que los 5 min del turno: quien se cuelga lo suelta antes de que otro proceso pueda tomarlo. */
const PLAZO_MS = 4 * 60_000;
const REINTENTO_MS = 60_000;
/** No se llegó a leer: no hay que esperar el intervalo entero. */
const SIN_LEER: ReadonlySet<ResultadoCliente["resultado"]> = new Set(["ocupado", "turno_perdido", "borrado_fallido"]);

/** Cuándo se intentó leer a cada cliente y a quién no molestar todavía. Vive lo que el proceso. */
interface Agenda {
  readonly intentos: Map<string, number>;
  readonly treguas: Map<string, number>;
  /** Lo que se reintenta cada minuto y solo se arregla a mano se dice de hora en hora. */
  readonly tocaAvisar: (cliente: string) => boolean;
}

/** Un instante futuro (el reloj cambió) cuenta como cumplido: si no, no se leería hasta alcanzarlo. */
const cumplido = (desde: number, ms: number, ahora: number): boolean => desde > ahora || ahora - desde >= ms;

/** El más reciente de los que ya pasaron: uno futuro no puede tapar al otro. */
function ultimoPasado(ahora: number, ...instantes: ReadonlyArray<number | undefined>): number | undefined {
  const pasados = instantes.filter((i): i is number => i !== undefined && i <= ahora);
  return pasados.length === 0 ? undefined : Math.max(...pasados);
}

async function leLlego(d: DepsLeer, agenda: Agenda, cliente: string): Promise<boolean> {
  const tregua = agenda.treguas.get(cliente);
  if (tregua !== undefined && !cumplido(tregua, REINTENTO_MS, d.reloj.ahora().getTime())) return false;
  agenda.treguas.delete(cliente);
  const { intervaloMs, ultimaEn } = await d.cadencia(cliente);
  const ahora = d.reloj.ahora().getTime();
  const desde = ultimoPasado(ahora, agenda.intentos.get(cliente), ultimaEn?.getTime());
  return desde === undefined || cumplido(desde, intervaloMs, ahora);
}

function anotarLectura(d: DepsLeer, cliente: string, inicio: number, r: ResultadoCliente): void {
  const detalle = r.resultado === "ciclo" ? { ciclo_x: r.ciclo.resultado, motivo: r.ciclo.situacion.motivo } : {};
  anotarSinCaer("lectura terminada", () =>
    d.registro.info("lectura terminada", {
      ciclo: "leer", cliente, resultado: r.resultado, ...detalle, duracionMs: d.reloj.ahora().getTime() - inicio,
    }),
  );
}

function anotarFallo(d: DepsLeer, agenda: Agenda, cliente: string, error: unknown): void {
  const sinClave = error instanceof ErrorClaveMaestraAusente;
  if (sinClave && !agenda.tocaAvisar(cliente)) return;
  const motivo = sinClave ? SIN_CLAVE_COMPROBADA : motivoMostrable(error);
  anotarSinCaer("falló la lectura", () =>
    d.registro.error("falló la lectura", { ciclo: "leer", cliente, motivo, ...datosDeError(error) }),
  );
}

/** La señal de una lectura: se corta al apagarse o al vencer su plazo, que avisa y libera el cupo. */
function conPlazo(d: DepsLeer, cliente: string, senal: AbortSignal, alVencer: () => void) {
  const plazo = new AbortController();
  const fin = new AbortController();
  void d.reloj.esperar(PLAZO_MS, fin.signal).then(() => {
    if (fin.signal.aborted) return;
    plazo.abort();
    alVencer();
    anotarSinCaer("venció el plazo de una lectura", () =>
      d.registro.warn("venció el plazo de una lectura", { ciclo: "leer", cliente }),
    );
  });
  const corte = AbortSignal.any([senal, plazo.signal]);
  return { corte, cerrar: () => fin.abort() };
}

async function leerUno(d: DepsLeer, agenda: Agenda, cliente: string, senal: AbortSignal, alVencer: () => void) {
  const inicio = d.reloj.ahora().getTime();
  agenda.intentos.set(cliente, inicio);
  const reintentarPronto = (): void => {
    agenda.intentos.delete(cliente);
    agenda.treguas.set(cliente, inicio);
  };
  const { corte, cerrar } = conPlazo(d, cliente, senal, alVencer);
  try {
    const r = await d.leer(cliente, corte);
    if (SIN_LEER.has(r.resultado)) reintentarPronto();
    anotarLectura(d, cliente, inicio, r);
  } catch (error) {
    const sinEmpezar = error instanceof FalloAntesDeLeer;
    if (sinEmpezar) reintentarPronto();
    // Cortada, que falle es lo esperado: apagarse no se anota y el plazo ya avisó.
    if (!corte.aborted) anotarFallo(d, agenda, cliente, sinEmpezar ? error.causa : error);
  } finally {
    cerrar();
  }
}

export function crearTareaLeer(d: DepsLeer): TareaLeer {
  const agenda: Agenda = {
    intentos: new Map(), treguas: new Map(), tocaAvisar: crearLimiteDeAvisos(() => d.reloj.ahora()),
  };
  const enCurso = new Map<string, Promise<void>>();
  let cupos = CUPOS;
  let vueltas = 0;

  const alFallar = (cliente: string, error: unknown): void => {
    agenda.treguas.set(cliente, d.reloj.ahora().getTime());
    anotarSinCaer("falló un cliente al leer", () =>
      d.registro.error("falló un cliente al leer", {
        ciclo: "leer", cliente, motivo: motivoMostrable(error), ...datosDeError(error),
      }),
    );
  };

  /** Ocupa un cupo, que se suelta una sola vez: al acabar o al vencer el plazo. El cliente sigue en curso hasta acabar. */
  const lanzar = (cliente: string, senal: AbortSignal): void => {
    cupos -= 1;
    let tomado = true;
    const soltar = (): void => {
      if (tomado) cupos += 1;
      tomado = false;
    };
    const trabajo = leerUno(d, agenda, cliente, senal, soltar)
      .then(() => d.trasLeer(cliente))
      .catch((error: unknown) => alFallar(cliente, error))
      .finally(() => {
        soltar();
        enCurso.delete(cliente);
      });
    enCurso.set(cliente, trabajo);
  };

  const vistazo = async (senal: AbortSignal): Promise<void> => {
    for (const cliente of rotados(await d.clientes(), vueltas++)) {
      if (senal.aborted || cupos === 0) return;
      if (enCurso.has(cliente)) continue;
      try {
        if ((await leLlego(d, agenda, cliente)) && !senal.aborted) lanzar(cliente, senal);
      } catch (error) {
        alFallar(cliente, error);
      }
    }
  };

  return Object.assign(vistazo, {
    reposo: async (): Promise<void> => {
      while (enCurso.size > 0) await Promise.all(enCurso.values());
    },
  });
}
