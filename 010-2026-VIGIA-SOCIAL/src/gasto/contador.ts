/**
 * El contador de gasto de X sobre la base. Cada paso es una transacción corta, sin red, con el bloqueo del cliente:
 * comprobar y apuntar es uno solo. Si la conexión cae al cerrar, la reserva queda abierta y sigue contando.
 */
import type { Transaccion } from "@/db/con-cliente";
import type { ClaseDeGasto, Reserva } from "@/x/contador";
import { leerAjustesDeContador, type AjustesDeContador } from "./ajustes";
import type { ContadorCiclo, ContadorDeModo, ModoContador, Negativa } from "./ciclo";
import { dudosoDe, gastadoPropioDe, type CicloGuardado } from "./consultas";
import { frenado } from "./freno";
import { abrirCiclo, apuntarReserva, cerrarReserva, type Cierre } from "./reservas";
import { detenidoLoPropio } from "./tope-propio";
import { bloquearGasto, type EnTransaccion } from "./transaccion";

export { ErrorReservaNoAbierta } from "./reservas";

export interface DepsContador {
  /** El mismo que fija `enTransaccion`; la lectura lo compara con el de sus otras piezas. */
  readonly clienteId: string;
  readonly enTransaccion: EnTransaccion;
  readonly ahora: () => Date;
  /** Por omisión, los parámetros del cliente. */
  readonly leerAjustes?: (tx: Transaccion) => Promise<AjustesDeContador>;
}

type Deps = Required<DepsContador>;
type Intento = { readonly id: string } | { readonly negada: Negativa };

interface Pedido {
  readonly modo: ModoContador;
  readonly clase: ClaseDeGasto;
  readonly peor: number;
}

function exigirMonto(valor: number, minimo: number): void {
  if (!Number.isSafeInteger(valor) || valor < minimo) throw new RangeError("El monto del gasto no es válido");
}

/** `null`: ninguno de los topes lo impide. El total manda sobre el de lo propio. */
async function negadaPorTopes(tx: Transaccion, a: AjustesDeContador, ciclo: CicloGuardado, p: Pedido, ahora: Date) {
  if (ahora < ciclo.inicio) return "reloj_atrasado";
  if (ciclo.previoMicroUsd === null) return "sin_gasto_previo";
  if (ciclo.totalMicroUsd + p.peor > a.topeMicroUsd) return "tope";
  if (p.clase !== "propio") return null;
  const topes = {
    configurado: a.topePropioMicroUsd,
    delCiclo: ciclo.topePropioMicroUsd,
    topeDelCiclo: a.topeMicroUsd,
  };
  return detenidoLoPropio(topes, await gastadoPropioDe(tx, ciclo.inicio), p.peor);
}

/** Comprobar y apuntar, en la misma transacción y con el bloqueo del cliente. */
async function intentarReserva(d: Deps, tx: Transaccion, p: Pedido): Promise<Intento> {
  await bloquearGasto(tx);
  const ahora = d.ahora();
  const a = await d.leerAjustes(tx);
  const ciclo = await abrirCiclo(tx, ahora, a.diaDeCiclo, a.topePropioMicroUsd);
  if (p.modo === "retiro") return { id: await apuntarReserva(tx, ciclo, ahora, p) };
  const negada = await negadaPorTopes(tx, a, ciclo, p, ahora);
  if (negada) return { negada };
  if (p.modo === "normal" && frenado(await dudosoDe(tx, ahora), a.limiteDudosoMicroUsd)) {
    return { negada: "freno" };
  }
  return { id: await apuntarReserva(tx, ciclo, ahora, p) };
}

/** El tipo ya lo exige; esto para quien llegue sin tipos: sin clase no se sabe contra qué tope va. */
function exigirClase(clase: ClaseDeGasto): void {
  if (clase !== "propio" && clase !== "menciones") throw new RangeError("La clase del gasto no es válida");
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

function contadorDeModo(d: Deps, modo: ModoContador): ContadorDeModo {
  let negada: Negativa | null = null;
  return {
    reservar: async (peor, clase) => {
      exigirMonto(peor, 1);
      exigirClase(clase);
      const r = await d.enTransaccion((tx) => intentarReserva(d, tx, { modo, clase, peor }));
      negada = "negada" in r ? r.negada : null;
      return "id" in r ? reservaDe(d, r.id) : null;
    },
    negadaPor: () => negada,
  };
}

export function crearContador(deps: DepsContador): ContadorCiclo & { readonly clienteId: string } {
  const d: Deps = { leerAjustes: leerAjustesDeContador, ...deps };
  const vigente = (ahora: Date) =>
    d.enTransaccion(async (tx) => {
      await bloquearGasto(tx);
      const a = await d.leerAjustes(tx);
      return abrirCiclo(tx, ahora, a.diaDeCiclo, a.topePropioMicroUsd);
    });
  return Object.freeze({
    clienteId: d.clienteId,
    para: (modo: ModoContador) => contadorDeModo(d, modo),
    dudosoDelDia: (ahora: Date) => d.enTransaccion((tx) => dudosoDe(tx, ahora)),
    previoDelCiclo: async (ahora: Date) => (await vigente(ahora)).previoMicroUsd,
    cicloDeCobro: async (ahora: Date) => {
      const { inicio, fin } = await vigente(ahora);
      return Object.freeze({ inicio, fin });
    },
    topeAgotado: async (ahora: Date) =>
      d.enTransaccion(async (tx) => {
        await bloquearGasto(tx);
        const a = await d.leerAjustes(tx);
        const ciclo = await abrirCiclo(tx, ahora, a.diaDeCiclo, a.topePropioMicroUsd);
        return ciclo.totalMicroUsd >= a.topeMicroUsd;
      }),
  });
}
