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
import { clasificar, validarEsperaCuenta } from "./clasificar";
import { alTocarFreno, frenado, modoDe, recortar, trasSondeo, validarModo, type AjustesModo, type EstadoCiclo, type Modo } from "./freno";
import { siguientePausa, type Evento } from "./pausa";
import type { DetenidoPropio } from "./tope-propio";

export type ModoLectura = "normal" | "sondeo";

/** «retiro»: comprobar que un permiso ya no sirve. Se apunta siempre: ni los topes ni el freno lo niegan. */
export type ModoContador = ModoLectura | "retiro";

/**
 * Por qué no se concede una reserva. «reloj_atrasado» (la hora es anterior al inicio del ciclo guardado) manda sobre
 * todos; «sin_gasto_previo» manda sobre «tope», «tope» sobre los de lo propio, y
 * estos sobre «freno». Los de lo propio no dicen nada de las menciones.
 */
export type Negativa = "reloj_atrasado" | "sin_gasto_previo" | "tope" | DetenidoPropio | "freno";

export interface ContadorDeModo extends ContadorGasto {
  /** Quién negó la última reserva pedida aquí, o `null` si se concedió. */
  negadaPor(): Negativa | null;
}

export interface ContadorCiclo {
  /**
   * La reserva normal se niega con el freno puesto; la de sondeo, no. Las dos respetan el tope; la de retiro, ninguno. Comprobar y
   * apuntar es un solo paso: dos reservas a la vez no pasan juntas de ningún límite.
   */
  para(modo: ModoContador): ContadorDeModo;
  /** Peor caso de lo dudoso y de las reservas abiertas ese día UTC. */
  dudosoDelDia(ahora: Date): Promise<number>;
  /** Lo gastado antes de que Vigía contara, en el ciclo vigente. `null`: no registrado, y no se concede nada. */
  previoDelCiclo(ahora: Date): Promise<number | null>;
  cicloDeCobro(ahora: Date): Promise<CicloCobro>;
  /** Ya no queda nada del tope del ciclo vigente. */
  topeAgotado(ahora: Date): Promise<boolean>;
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

/**
 * Lanza si el ciclo no queda entero. En modo «sondeo» solo se puede pedir UNA reserva en total: una sola
 * fuente, un intento, una página (`topePaginas: 1`). Cualquier otra se niega y el sondeo cuenta como «caida»,
 * aunque X esté bien: la pausa no se levantaría nunca.
 *
 * Las reservas van de una en una: `negadaPor` es la de la última. Si se niega algo de lo propio, quien lee lo atrapa,
 * sigue con las menciones y el ciclo termina bien, sin sumar fallas; por eso el sondeo se hace con menciones.
 */
export type Leer<T> = (modo: ModoLectura, contador: ContadorGasto) => Promise<T>;

/** `modo`, `hasta` y `proximoSondeo` como en `Modo`. Con «tope_de_gasto», `hasta` es el fin del ciclo de cobro. */
export interface Situacion {
  readonly modo: Modo["modo"];
  readonly motivo:
    | Modo["motivo"]
    | "tope_de_gasto"
    | "sin_dia_de_ciclo"
    | "sin_gasto_previo"
    | "reloj_atrasado"
    | DetenidoPropio;
  readonly hasta: Date | null;
  readonly proximoSondeo: Date | null;
  readonly finDeCiclo: Date | null;
}

type Cierre<T> =
  | { readonly resultado: "leido" | "sondeo_bueno"; readonly valor: T }
  | { readonly resultado: "falla"; readonly error: unknown }
  | { readonly resultado: "no_toca" | "freno" | "tope_de_gasto" | "sin_gasto_previo" | "reloj_atrasado" | DetenidoPropio };

export type ResultadoCiclo<T> = (Cierre<T> | { readonly resultado: "sin_dia_de_ciclo" }) & {
  readonly situacion: Situacion;
};

/** No dicen nada de si la lectura va bien: la pausa queda como estaba, también tras un sondeo. */
const AJENOS = [ErrorXCancelado, ErrorXConfiguracion, ErrorXPaginacionRepetida];

const SIN_DIA: Situacion = Object.freeze({
  modo: "esperar",
  motivo: "sin_dia_de_ciclo",
  hasta: null,
  proximoSondeo: null,
  finDeCiclo: null,
});

const SIN_PREVIO = Object.freeze({
  modo: "esperar",
  motivo: "sin_gasto_previo",
  hasta: null,
  proximoSondeo: null,
} as const);

const RELOJ_ATRASADO = Object.freeze({
  modo: "esperar",
  motivo: "reloj_atrasado",
  hasta: null,
  proximoSondeo: null,
} as const);

/** Lo que impide leer por el contador manda sobre la pausa y el freno. */
function bloqueoDe(resultado: string, finDeCiclo: Date) {
  if (resultado === "tope_de_gasto") {
    return { modo: "esperar", motivo: "tope_de_gasto", hasta: finDeCiclo, proximoSondeo: null } as const;
  }
  if (resultado === "sin_gasto_previo") return SIN_PREVIO;
  return resultado === "reloj_atrasado" ? RELOJ_ATRASADO : null;
}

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
  const bloqueo = bloqueoDe(cierre.resultado, fin);
  // Lo propio detenido no cambia cuándo se lee: solo dice por qué no se leyó.
  const { resultado } = cierre;
  const propio = resultado === "tope_propio" || resultado === "tope_propio_mal_puesto" ? { motivo: resultado } : null;
  const situacion = Object.freeze({ ...(bloqueo ?? { ...modo, ...propio }), finDeCiclo: fin });
  return Object.freeze({ ...cierre, situacion });
}

/** Lo que significa para el ciclo que el contador no conceda saldo. */
const RESULTADO_DE_NEGATIVA = {
  reloj_atrasado: "reloj_atrasado",
  freno: "freno",
  tope: "tope_de_gasto",
  sin_gasto_previo: "sin_gasto_previo",
  tope_propio: "tope_propio",
  tope_propio_mal_puesto: "tope_propio_mal_puesto",
} as const;

/** Con el reloj atrasado o sin gasto previo registrado no se llama a X ni se toca el estado. */
async function sinLeer<T>(d: DepsCiclo): Promise<ResultadoCiclo<T> | null> {
  const ahora = d.ahora();
  const { inicio, fin } = await d.contador.cicloDeCobro(ahora);
  const resultado =
    ahora < inicio ? "reloj_atrasado" : (await d.contador.previoDelCiclo(ahora)) === null ? "sin_gasto_previo" : null;
  if (resultado === null) return null;
  const situacion: Situacion = Object.freeze({ ...bloqueoDe(resultado, fin)!, finDeCiclo: fin });
  return Object.freeze({ resultado, situacion });
}

const conEvento = (d: DepsCiclo, e: EstadoCiclo, ev: Evento): EstadoCiclo => ({
  pausa: siguientePausa(e.pausa, ev, d.ahora(), d.ajustes.pausa),
  freno: e.freno,
});

interface Lectura {
  readonly modo: ModoLectura;
  readonly negadaPor: ContadorDeModo["negadaPor"];
}

/** Anota lo que el error cambia en el estado. `null`: hay que volver a lanzarlo. */
async function anotarFallo<T>(
  d: DepsCiclo,
  error: unknown,
  e: EstadoCiclo,
  { modo, negadaPor }: Lectura,
): Promise<ResultadoCiclo<T> | null> {
  if (error instanceof ErrorXSinSaldo) {
    return terminar<T>(d, { resultado: RESULTADO_DE_NEGATIVA[negadaPor() ?? "tope"] }, e);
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
async function alFallar<T>(d: DepsCiclo, error: unknown, e: EstadoCiclo, lectura: Lectura) {
  let resultado: ResultadoCiclo<T> | null;
  try {
    resultado = await anotarFallo<T>(d, error, e, lectura);
  } catch (segundo) {
    const clase = segundo instanceof Error ? segundo.name : typeof segundo;
    d.registro.error("no se pudo anotar el fallo de la lectura", { error: clase });
    throw error;
  }
  if (resultado === null) throw error;
  return resultado;
}

/**
 * Antes de llamar guarda el estado como si fallara: si el proceso muere o el guardado final no entra, la
 * falla queda contada. El resultado se aplica sobre `e`, así que un ciclo sano no la acumula.
 */
async function leerNormal<T>(d: DepsCiclo, leer: Leer<T>, e: EstadoCiclo): Promise<ResultadoCiclo<T>> {
  await guardar(d, conEvento(d, e, { tipo: "falla", motivo: "interno" }));
  const contador = d.contador.para("normal");
  let valor: T;
  try {
    valor = await leer("normal", contador);
  } catch (error) {
    return alFallar<T>(d, error, e, { modo: "normal", negadaPor: () => contador.negadaPor() });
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
function deUnaReserva(contador: ContadorDeModo) {
  let pedida = false;
  let concedida = false;
  let negadaOtra = false;
  const reservar: ContadorGasto["reservar"] = async (peorCaso, clase) => {
    if (pedida) {
      negadaOtra = concedida;
      return null;
    }
    pedida = true;
    const reserva = await contador.reservar(peorCaso, clase);
    concedida = reserva !== null;
    return reserva;
  };
  return { contador: { reservar }, negoOtra: () => negadaOtra, negadaPor: () => contador.negadaPor() };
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
    return alFallar<T>(d, fallo, base, { modo: "sondeo", negadaPor: sola.negadaPor });
  }
  if (await estaFrenado(d)) return terminar(d, { resultado: "sondeo_bueno", valor }, base);
  return leerNormal(d, leer, base);
}

export async function ejecutarCiclo<T>(d: DepsCiclo, leer: Leer<T>): Promise<ResultadoCiclo<T>> {
  if (!esDiaDeCiclo(d.ajustes.diaDeCiclo)) {
    return Object.freeze({ resultado: "sin_dia_de_ciclo", situacion: SIN_DIA });
  }
  validarModo(d.ajustes);
  validarEsperaCuenta(d.ajustes.esperaCuentaMin);
  const impedido = await sinLeer<T>(d);
  if (impedido) return impedido;
  const estado = await guardar(d, recortar(await d.repositorio.leer(), d.ahora(), d.ajustes.pausa));
  const ahora = d.ahora();
  const { modo } = modoDe(estado, await d.contador.dudosoDelDia(ahora), ahora, d.ajustes);
  if (modo === "esperar") {
    const resultado = (await d.contador.topeAgotado(ahora)) ? "tope_de_gasto" : "no_toca";
    return terminar<T>(d, { resultado }, estado);
  }
  return modo === "normal" ? leerNormal(d, leer, estado) : sondear(d, leer, estado);
}
