/**
 * El contador de gasto de X sobre la base. Cada paso es una transacción corta, sin red, con el bloqueo del cliente:
 * comprobar y apuntar es uno solo. Si la conexión cae al cerrar, la reserva queda abierta y sigue contando.
 */
import type { Transaccion } from "@/db/con-cliente";
import type { Reserva } from "@/x/contador";
import { leerAjustesDeContador, type AjustesDeContador } from "./ajustes";
import type { ContadorCiclo, ContadorDeModo, ModoLectura, Negativa } from "./ciclo";
import { dudosoDe } from "./consultas";
import { frenado } from "./freno";
import { abrirCiclo, apuntarReserva, cerrarReserva, type Cierre } from "./reservas";
import { bloquearGasto, type EnTransaccion } from "./transaccion";

export { ErrorReservaNoAbierta } from "./reservas";

export interface DepsContador {
  readonly enTransaccion: EnTransaccion;
  readonly ahora: () => Date;
  /** Por omisión, los parámetros del cliente. */
  readonly leerAjustes?: (tx: Transaccion) => Promise<AjustesDeContador>;
}

type Deps = Required<DepsContador>;
type Intento = { readonly id: string } | { readonly negada: Negativa };

function exigirMonto(valor: number, minimo: number): void {
  if (!Number.isSafeInteger(valor) || valor < minimo) throw new RangeError("El monto del gasto no es válido");
}

/** Sin gasto previo manda sobre el tope, y el tope sobre el freno. */
async function intentarReserva(d: Deps, tx: Transaccion, modo: ModoLectura, peor: number): Promise<Intento> {
  await bloquearGasto(tx);
  const ahora = d.ahora();
  const a = await d.leerAjustes(tx);
  const ciclo = await abrirCiclo(tx, ahora, a.diaDeCiclo);
  if (ciclo.previoMicroUsd === null) return { negada: "sin_gasto_previo" };
  if (ciclo.totalMicroUsd + peor > a.topeMicroUsd) return { negada: "tope" };
  if (modo === "normal" && frenado(await dudosoDe(tx, ahora), a.limiteDudosoMicroUsd)) {
    return { negada: "freno" };
  }
  return { id: await apuntarReserva(tx, ciclo, ahora, peor) };
}

function reservaDe(d: Deps, id: string): Reserva {
  const cerrar = (cierre: Cierre) =>
    d.enTransaccion(async (tx) => {
      await bloquearGasto(tx);
      await cerrarReserva(tx, id, cierre, d.ahora());
    });
  return Object.freeze({
    confirmar: async (costoMicroUsd: number) => {
      exigirMonto(costoMicroUsd, 0);
      await cerrar({ estado: "confirmada", costoMicroUsd });
    },
    liberar: () => cerrar({ estado: "liberada" }),
    darPorGastado: () => cerrar({ estado: "dudosa" }),
  });
}

function contadorDeModo(d: Deps, modo: ModoLectura): ContadorDeModo {
  let negada: Negativa | null = null;
  return {
    reservar: async (peorCaso) => {
      exigirMonto(peorCaso, 1);
      const r = await d.enTransaccion((tx) => intentarReserva(d, tx, modo, peorCaso));
      negada = "negada" in r ? r.negada : null;
      return "id" in r ? reservaDe(d, r.id) : null;
    },
    negadaPor: () => negada,
  };
}

export function crearContador(deps: DepsContador): ContadorCiclo {
  const d: Deps = { leerAjustes: leerAjustesDeContador, ...deps };
  const vigente = (ahora: Date) =>
    d.enTransaccion(async (tx) => {
      await bloquearGasto(tx);
      return abrirCiclo(tx, ahora, (await d.leerAjustes(tx)).diaDeCiclo);
    });
  return Object.freeze({
    para: (modo: ModoLectura) => contadorDeModo(d, modo),
    dudosoDelDia: (ahora: Date) => d.enTransaccion((tx) => dudosoDe(tx, ahora)),
    previoDelCiclo: async (ahora: Date) => (await vigente(ahora)).previoMicroUsd,
    cicloDeCobro: async (ahora: Date) => {
      const { inicio, fin } = await vigente(ahora);
      return Object.freeze({ inicio, fin });
    },
  });
}
