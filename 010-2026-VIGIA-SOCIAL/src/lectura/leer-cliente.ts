/**
 * Un ciclo de lectura de un cliente: borrado de lo vencido, turno, pausa y gasto, permiso, las fuentes, los
 * seguidores y las cifras.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { ErrorMostrable } from "@/errores";
import {
  ejecutarCiclo,
  type ContadorCiclo,
  type DepsCiclo,
  type Leer,
  type ModoLectura,
  type RepositorioEstado,
  type ResultadoCiclo,
} from "@/gasto/ciclo";
import type { ContadorGasto } from "@/x/contador";
import { ErrorXSinSaldo } from "@/x/errores";
import { ErrorTurnoPerdido } from "./almacen";
import type { DepsLote } from "./armar-lote";
import { borrarVencido, type ResultadoBorrado } from "./borrar";
import { exigirEntrada, type DeUnCliente } from "./entrada";
import { leerCifras } from "./leer-cifras";
import { crearSesion, leerFuente, type ConexionX, type DepsFuente } from "./leer-fuente";
import { vigilarLoPropio } from "./lo-propio";
import { conPausaPropia, type ReglasDePausa } from "./pausa-propia";
import type { PiezaPermiso } from "./permiso";
import { ErrorSinPermisoVigente, pedirPermiso } from "./permiso-al-leer";
import { leerSeguidores } from "./seguidores";

export interface DepsCliente extends DepsLote {
  readonly permiso: PiezaPermiso;
  /** La pausa la da el almacén, atada al turno. */
  readonly ciclo: Omit<DepsCiclo, "teniaCursor" | "repositorio" | "contador"> & {
    readonly contador: ContadorCiclo & DeUnCliente;
  };
  readonly x: ConexionX;
}

type Lectura =
  | { readonly resultado: "ocupado" | "sin_permiso" | "turno_perdido" }
  | { readonly resultado: "ciclo"; readonly ciclo: ResultadoCiclo<void> };

export type ResultadoCliente =
  | (Lectura & { readonly borrado: ResultadoBorrado })
  | { readonly resultado: "borrado_fallido"; readonly borrado: null };

/** Lo que se sube cuando falla algo que no es nuestro: su mensaje y su causa pueden traer datos. */
export class ErrorDeLectura extends ErrorMostrable {
  constructor(clase: string) {
    super(`La lectura falló por un error interno (${clase}).`);
    this.name = "ErrorDeLectura";
  }
}

const sinDatosAjenos = (error: unknown): unknown =>
  error instanceof ErrorMostrable || error instanceof ErrorCifrado
    ? error
    : new ErrorDeLectura(error instanceof Error ? error.constructor.name : typeof error);

/** Recuerda si se perdió el turno: tras una falla de X, el ciclo relanza esa y no la del guardado. */
function vigilado(base: RepositorioEstado) {
  let perdido = false;
  const repositorio: RepositorioEstado = {
    leer: () => base.leer(),
    async guardar(estado) {
      try {
        await base.guardar(estado);
      } catch (error) {
        perdido ||= error instanceof ErrorTurnoPerdido;
        throw error;
      }
    },
  };
  return { repositorio, perdido: () => perdido };
}

/** El contador de un ciclo y si ya negó algo por el tope de lo propio. */
type Vigilancia = ReturnType<typeof vigilarLoPropio>;

/** `false`: lo propio falló, está en espera o llegó a su tope, y no hay más que pedir de ello. */
async function leerPropias(c: Ciclo, mencionesBien: boolean): Promise<boolean> {
  const { d, reglas, modo, contador, v } = c;
  try {
    return await conPausaPropia(d, reglas, mencionesBien, () => leerFuente(d, "propias", modo, contador));
  } catch (error) {
    if (!(error instanceof ErrorXSinSaldo) || v.detenido() === null) throw error;
    return false;
  }
}

interface Ciclo {
  readonly d: DepsFuente;
  readonly reglas: ReglasDePausa;
  readonly modo: ModoLectura;
  readonly contador: ContadorGasto;
  readonly v: Vigilancia;
}

/** Las menciones primero: son lo que vence, y si fallan se detiene todo. */
async function leerTodo(c: Ciclo): Promise<void> {
  const { d, modo, contador } = c;
  const mencionesBien = await leerFuente(d, "menciones", modo, contador);
  // El sondeo tiene una reserva: solo menciones.
  if (modo === "sondeo" || !(await leerPropias(c, mencionesBien))) return;
  // Ninguna de las dos sube sus fallas: la pausa es de las fuentes.
  await leerSeguidores(d, contador);
  await leerCifras(d, contador);
}

/** Lo propio detenido no cambia el resultado del ciclo, que salió bien: solo dice por qué falta. */
function conLoPropio(ciclo: ResultadoCiclo<void>, v: Vigilancia): ResultadoCiclo<void> {
  const motivo = v.detenido();
  if (motivo === null || ciclo.resultado !== "leido") return ciclo;
  return Object.freeze({ ...ciclo, situacion: Object.freeze({ ...ciclo.situacion, motivo }) });
}

/** Arma lo que necesita leer la primera vez que el ciclo deja leer: tras un sondeo se reutiliza. */
function lecturas(d: DepsCliente, turnoId: string, v: Vigilancia): Leer<void> {
  let deps: DepsFuente | undefined;
  return async (modo, contador) => {
    if (deps === undefined) {
      const sesion = crearSesion(d.permiso, await pedirPermiso(d.permiso, d.x.senal), d.x.senal);
      deps = { ...d, turnoId, sesion, ahora: d.ciclo.ahora, registro: d.ciclo.registro };
    }
    const { pausa, esperaCuentaMin } = d.ciclo.ajustes;
    const reglas = { pausa, esperaCuentaMin, comun: d.almacen.estadoDeCiclo(turnoId) };
    await leerTodo({ d: deps, reglas, modo, contador, v });
  };
}

async function leerConTurno(d: DepsCliente, turnoId: string): Promise<Lectura> {
  const estado = vigilado(d.almacen.estadoDeCiclo(turnoId));
  const vigilancia = vigilarLoPropio(d.ciclo.contador);
  try {
    const depsCiclo = { ...d.ciclo, contador: vigilancia.contador, repositorio: estado.repositorio };
    const ciclo = await ejecutarCiclo<void>(depsCiclo, lecturas(d, turnoId, vigilancia));
    return { resultado: "ciclo", ciclo: conLoPropio(ciclo, vigilancia) };
  } catch (error) {
    if (estado.perdido()) throw new ErrorTurnoPerdido();
    if (error instanceof ErrorSinPermisoVigente) return { resultado: "sin_permiso" };
    throw error;
  }
}

/** Si no se puede soltar, el turno vence solo: no debe tapar lo que haya pasado antes. */
async function soltar(d: DepsCliente, turnoId: string): Promise<void> {
  try {
    await d.almacen.soltarTurno(turnoId);
  } catch (error) {
    const clase = error instanceof Error ? error.name : typeof error;
    d.ciclo.registro.error("no se pudo soltar el turno de lectura", { error: clase });
  }
}

async function conTurno(d: DepsCliente): Promise<Lectura> {
  const turnoId = d.nuevoId();
  if (!(await d.almacen.tomarTurno(turnoId))) return { resultado: "ocupado" };
  try {
    return await leerConTurno(d, turnoId);
  } finally {
    await soltar(d, turnoId);
  }
}

/** `null`: falló. Entonces no se lee: no se guarda nada nuevo encima de lo que no se pudo borrar. */
async function borrarPrimero(d: DepsCliente): Promise<ResultadoBorrado | null> {
  try {
    return await borrarVencido(d.almacen, d.ajustes);
  } catch (error) {
    const clase = error instanceof Error ? error.constructor.name : typeof error;
    d.ciclo.registro.error("no se pudo borrar lo vencido; no se lee", { error: clase });
    return null;
  }
}

export async function leerCliente(d: DepsCliente): Promise<ResultadoCliente> {
  exigirEntrada(d);
  // Antes que el turno, el permiso, la pausa y el gasto: nada de eso debe retrasar el borrado.
  const borrado = await borrarPrimero(d);
  if (borrado === null) return { resultado: "borrado_fallido", borrado };
  try {
    return { ...(await conTurno(d)), borrado };
  } catch (error) {
    if (error instanceof ErrorTurnoPerdido) return { resultado: "turno_perdido", borrado };
    throw sinDatosAjenos(error);
  }
}
