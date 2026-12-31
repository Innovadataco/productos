/**
 * Un ciclo de lectura: consulta pausa y freno, lee y anota el resultado. Estado, contador y lectura
 * entran inyectados. Se supone un solo ciclo a la vez por cliente (el turno es del 5b).
 */
import type { Registro } from "@/registro/log";
import type { ContadorGasto } from "@/x/contador";
import {
  ErrorXCancelado,
  ErrorXConfiguracion,
  ErrorXNoDisponible,
  ErrorXPaginacionRepetida,
  ErrorXSinSaldo,
} from "@/x/errores";
import { esDiaDeCiclo, type CicloCobro } from "./ciclo-cobro";
import { clasificar } from "./clasificar";
import { alTocarFreno, frenado, modoDe, trasSondeo, type AjustesModo, type EstadoCiclo, type Modo } from "./freno";
import { siguientePausa, type Evento } from "./pausa";

export type ModoLectura = "normal" | "sondeo";

export interface ContadorCiclo {
  /** La reserva normal se niega con el freno puesto; la de sondeo, no. Las dos respetan el tope. */
  para(modo: ModoLectura): ContadorGasto;
  /** Peor caso de lo dudoso y de las reservas abiertas ese día UTC. */
  dudosoDelDia(ahora: Date): Promise<number>;
  cicloDeCobro(ahora: Date): Promise<CicloCobro>;
}

export interface RepositorioEstado {
  leer(): Promise<EstadoCiclo>;
  guardar(estado: EstadoCiclo): Promise<void>;
}

export interface AjustesCiclo extends AjustesModo {
  readonly esperaCuentaMin: number;
  readonly diaDeCiclo: number | undefined;
}

export interface DepsCiclo {
  readonly ahora: () => Date;
  readonly repositorio: RepositorioEstado;
  readonly contador: ContadorCiclo;
  readonly ajustes: AjustesCiclo;
  readonly registro: Pick<Registro, "error">;
  readonly teniaCursor?: () => boolean;
}

/** Lanza si el ciclo no queda entero. En el sondeo solo se concede una reserva: un intento de una página. */
export type Leer<T> = (modo: ModoLectura, contador: ContadorGasto) => Promise<T>;

export interface Situacion {
  readonly modo: Modo["modo"];
  readonly motivo: Modo["motivo"] | "tope_de_gasto" | "sin_dia_de_ciclo";
  readonly hasta: Date | null;
  readonly finDeCiclo: Date | null;
}

type Cierre<T> =
  | { readonly resultado: "leido" | "sondeo_bueno"; readonly valor: T }
  | { readonly resultado: "falla"; readonly error: unknown }
  | { readonly resultado: "no_toca" | "freno" | "tope_de_gasto" };

export type ResultadoCiclo<T> = (Cierre<T> | { readonly resultado: "sin_dia_de_ciclo" }) & {
  readonly situacion: Situacion;
};

/** No dicen nada de si la lectura va bien: la pausa queda como estaba, también tras un sondeo. */
const AJENOS = [ErrorXCancelado, ErrorXConfiguracion, ErrorXPaginacionRepetida];

const SIN_DIA: Situacion = Object.freeze({
  modo: "esperar",
  motivo: "sin_dia_de_ciclo",
  hasta: null,
  finDeCiclo: null,
});

async function estaFrenado(d: DepsCiclo): Promise<boolean> {
  return frenado(await d.contador.dudosoDelDia(d.ahora()), d.ajustes.limiteDudosoMicroUsd);
}

/** Si el freno está puesto, deja fijado cuándo toca el primer sondeo. */
async function guardar(d: DepsCiclo, e: EstadoCiclo): Promise<EstadoCiclo> {
  const freno = (await estaFrenado(d)) ? alTocarFreno(e.freno, d.ahora(), d.ajustes.pausa) : e.freno;
  const estado = Object.freeze({ pausa: e.pausa, freno });
  await d.repositorio.guardar(estado);
  return estado;
}

async function terminar<T>(d: DepsCiclo, cierre: Cierre<T>, e: EstadoCiclo): Promise<ResultadoCiclo<T>> {
  const estado = await guardar(d, e);
  const ahora = d.ahora();
  const { fin } = await d.contador.cicloDeCobro(ahora);
  const modo = modoDe(estado, await d.contador.dudosoDelDia(ahora), ahora, d.ajustes);
  const tope = { modo: "esperar", motivo: "tope_de_gasto", hasta: fin } as const;
  const situacion = Object.freeze({ ...(cierre.resultado === "tope_de_gasto" ? tope : modo), finDeCiclo: fin });
  return Object.freeze({ ...cierre, situacion });
}

const conEvento = (d: DepsCiclo, e: EstadoCiclo, ev: Evento): EstadoCiclo => ({
  pausa: siguientePausa(e.pausa, ev, d.ahora(), d.ajustes.pausa),
  freno: e.freno,
});

/** Anota lo que el error cambia en el estado. `null`: hay que volver a lanzarlo. */
async function anotarFallo<T>(
  d: DepsCiclo,
  error: unknown,
  e: EstadoCiclo,
  modo: ModoLectura,
): Promise<ResultadoCiclo<T> | null> {
  if (error instanceof ErrorXSinSaldo) {
    const porFreno = modo === "normal" && (await estaFrenado(d));
    return terminar<T>(d, { resultado: porFreno ? "freno" : "tope_de_gasto" }, e);
  }
  const conCursor = d.teniaCursor?.() ?? false;
  const evento = clasificar(error, { ahora: d.ahora(), esperaCuentaMin: d.ajustes.esperaCuentaMin, conCursor });
  if (evento.tipo === "neutro") {
    // En un sondeo solo los ajenos restauran; con otro neutro queda lo anotado antes de llamar.
    if (modo === "normal" || AJENOS.some((clase) => error instanceof clase)) await guardar(d, e);
    return null;
  }
  if (evento.tipo === "falla" && evento.motivo === "interno") {
    await guardar(d, conEvento(d, e, evento));
    return null;
  }
  return terminar<T>(d, { resultado: "falla", error }, conEvento(d, e, evento));
}

/** Si anotar falla, manda el error original; del segundo se registra solo la clase: su mensaje puede traer datos. */
async function alFallar<T>(d: DepsCiclo, error: unknown, e: EstadoCiclo, modo: ModoLectura) {
  let resultado: ResultadoCiclo<T> | null;
  try {
    resultado = await anotarFallo<T>(d, error, e, modo);
  } catch (segundo) {
    const clase = segundo instanceof Error ? segundo.name : typeof segundo;
    d.registro.error("no se pudo anotar el fallo de la lectura", { error: clase });
    throw error;
  }
  if (resultado === null) throw error;
  return resultado;
}

async function leerNormal<T>(d: DepsCiclo, leer: Leer<T>, e: EstadoCiclo): Promise<ResultadoCiclo<T>> {
  let valor: T;
  try {
    valor = await leer("normal", d.contador.para("normal"));
  } catch (error) {
    return alFallar<T>(d, error, e, "normal");
  }
  return terminar(d, { resultado: "leido", valor }, conEvento(d, e, { tipo: "ciclo_bueno" }));
}

/**
 * Antes de llamar guarda el estado como si el sondeo fallara: si el proceso muere, el siguiente queda
 * espaciado. El resultado se aplica sobre la pausa de antes del sondeo.
 */
async function anotarSondeo(d: DepsCiclo, e: EstadoCiclo): Promise<EstadoCiclo> {
  const freno = (await estaFrenado(d)) ? trasSondeo(e.freno, d.ahora(), d.ajustes.pausa) : e.freno;
  const porPausa = e.pausa.fallas >= d.ajustes.pausa.fallas;
  const previo = e.pausa.motivo;
  const motivo = previo === "respuesta_invalida" || previo === "rechazo" || previo === "interno" ? previo : "caida";
  const comoFalla = porPausa ? conEvento(d, e, { tipo: "falla", motivo }).pausa : e.pausa;
  await d.repositorio.guardar(Object.freeze({ pausa: comoFalla, freno }));
  return { pausa: e.pausa, freno };
}

/** El sondeo tiene una reserva: reintentos y páginas siguientes se niegan, lo pida o no quien lee. */
function deUnaReserva(contador: ContadorGasto) {
  let pedida = false;
  let concedida = false;
  let negadaOtra = false;
  const reservar: ContadorGasto["reservar"] = async (peorCaso) => {
    if (pedida) {
      negadaOtra = concedida;
      return null;
    }
    pedida = true;
    const reserva = await contador.reservar(peorCaso);
    concedida = reserva !== null;
    return reserva;
  };
  return { contador: { reservar }, negoOtra: () => negadaOtra };
}

async function sondear<T>(d: DepsCiclo, leer: Leer<T>, e: EstadoCiclo): Promise<ResultadoCiclo<T>> {
  const base = await anotarSondeo(d, e);
  const sola = deUnaReserva(d.contador.para("sondeo"));
  let valor: T;
  try {
    valor = await leer("sondeo", sola.contador);
  } catch (error) {
    // La reserva negada por esta regla no es falta de saldo: el único intento no bastó.
    const fallo = error instanceof ErrorXSinSaldo && sola.negoOtra() ? new ErrorXNoDisponible() : error;
    return alFallar<T>(d, fallo, base, "sondeo");
  }
  if (await estaFrenado(d)) return terminar(d, { resultado: "sondeo_bueno", valor }, base);
  return leerNormal(d, leer, base);
}

export async function ejecutarCiclo<T>(d: DepsCiclo, leer: Leer<T>): Promise<ResultadoCiclo<T>> {
  if (!esDiaDeCiclo(d.ajustes.diaDeCiclo)) {
    return Object.freeze({ resultado: "sin_dia_de_ciclo", situacion: SIN_DIA });
  }
  const estado = await guardar(d, await d.repositorio.leer());
  const ahora = d.ahora();
  const { modo } = modoDe(estado, await d.contador.dudosoDelDia(ahora), ahora, d.ajustes);
  if (modo === "esperar") return terminar<T>(d, { resultado: "no_toca" }, estado);
  return modo === "normal" ? leerNormal(d, leer, estado) : sondear(d, leer, estado);
}
