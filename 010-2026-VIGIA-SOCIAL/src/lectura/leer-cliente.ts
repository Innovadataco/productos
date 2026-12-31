/**
 * Un ciclo de lectura de un cliente: turno, borrado de lo vencido, permiso, pausa y gasto, las fuentes, los
 * seguidores y las cifras.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { ErrorMostrable } from "@/errores";
import { ejecutarCiclo, type DepsCiclo, type Leer, type RepositorioEstado, type ResultadoCiclo } from "@/gasto/ciclo";
import { ErrorTurnoPerdido } from "./almacen";
import type { DepsLote } from "./armar-lote";
import { borrarVencido, type ResultadoBorrado } from "./borrar";
import { leerCifras } from "./leer-cifras";
import { crearSesion, leerFuente, type ConexionX, type DepsFuente } from "./leer-fuente";
import type { PiezaPermiso } from "./permiso";
import { leerSeguidores } from "./seguidores";
import type { Fuente } from "./tipos";

export interface DepsCliente extends DepsLote {
  readonly permiso: PiezaPermiso;
  /** La pausa la da el almacén, atada al turno. */
  readonly ciclo: Omit<DepsCiclo, "teniaCursor" | "repositorio">;
  readonly x: ConexionX;
}

export type ResultadoCliente =
  | { readonly resultado: "ocupado" | "turno_perdido" | "borrado_fallido" }
  | { readonly resultado: "sin_permiso"; readonly borrado: ResultadoBorrado }
  | { readonly resultado: "ciclo"; readonly ciclo: ResultadoCiclo<void>; readonly borrado: ResultadoBorrado };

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

// Las menciones primero: son lo que vence.
const FUENTES: readonly Fuente[] = ["menciones", "propias"];

/** La primera falla corta el resto, ya guardado lo anterior. */
const lecturas =
  (d: DepsFuente): Leer<void> =>
  async (modo, contador) => {
    // El sondeo tiene una reserva: una sola fuente.
    if (modo === "sondeo") return leerFuente(d, FUENTES[0]!, modo, contador);
    for (const fuente of FUENTES) await leerFuente(d, fuente, modo, contador);
    // Los seguidores antes que las cifras: se intentan una vez al día y una relectura rota no debe dejarlos fuera.
    await leerSeguidores(d, contador);
    await leerCifras(d, contador);
  };

/** `null`: falló. Entonces no se lee: no se guarda nada nuevo encima de lo que no se pudo borrar. */
async function borrarPrimero(d: DepsCliente, turnoId: string): Promise<ResultadoBorrado | null> {
  try {
    return await borrarVencido(d.almacen, turnoId, d.ajustes);
  } catch (error) {
    if (error instanceof ErrorTurnoPerdido) throw error;
    const clase = error instanceof Error ? error.constructor.name : typeof error;
    d.ciclo.registro.error("no se pudo borrar lo vencido; no se lee", { error: clase });
    return null;
  }
}

async function leerConTurno(d: DepsCliente, turnoId: string): Promise<ResultadoCliente> {
  // Antes que el permiso, la pausa y el gasto: nada de eso debe retrasar el borrado.
  const borrado = await borrarPrimero(d, turnoId);
  if (borrado === null) return { resultado: "borrado_fallido" };
  const permiso = await d.permiso.obtener(d.x.senal);
  if (permiso === null) return { resultado: "sin_permiso", borrado };
  const sesion = crearSesion(d.permiso, permiso, d.x.senal);
  const deps: DepsFuente = { ...d, turnoId, sesion, ahora: d.ciclo.ahora, registro: d.ciclo.registro };
  const estado = vigilado(d.almacen.estadoDeCiclo(turnoId));
  try {
    const depsCiclo = { ...d.ciclo, repositorio: estado.repositorio };
    const ciclo = await ejecutarCiclo<void>(depsCiclo, lecturas(deps));
    return { resultado: "ciclo", ciclo, borrado };
  } catch (error) {
    throw estado.perdido() ? new ErrorTurnoPerdido() : error;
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

async function conTurno(d: DepsCliente): Promise<ResultadoCliente> {
  const turnoId = d.nuevoId();
  if (!(await d.almacen.tomarTurno(turnoId))) return { resultado: "ocupado" };
  try {
    return await leerConTurno(d, turnoId);
  } finally {
    await soltar(d, turnoId);
  }
}

export async function leerCliente(d: DepsCliente): Promise<ResultadoCliente> {
  try {
    return await conTurno(d);
  } catch (error) {
    if (error instanceof ErrorTurnoPerdido) return { resultado: "turno_perdido" };
    throw sinDatosAjenos(error);
  }
}
