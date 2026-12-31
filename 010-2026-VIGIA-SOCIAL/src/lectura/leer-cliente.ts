/** Un ciclo de lectura de un cliente: turno, permiso, pausa y gasto, y las fuentes. */
import { ejecutarCiclo, type DepsCiclo, type ResultadoCiclo } from "@/gasto/ciclo";
import { ErrorTurnoPerdido } from "./almacen";
import type { DepsLote } from "./armar-lote";
import { crearSesion, leerFuente, type ConexionX, type DepsFuente } from "./leer-fuente";
import type { PiezaPermiso } from "./permiso";
import type { Fuente } from "./tipos";

export interface DepsCliente extends DepsLote {
  readonly permiso: PiezaPermiso;
  readonly ciclo: Omit<DepsCiclo, "teniaCursor">;
  readonly x: ConexionX;
}

export type ResultadoCliente =
  | { readonly resultado: "ocupado" | "sin_permiso" | "turno_perdido" }
  | { readonly resultado: "ciclo"; readonly ciclo: ResultadoCiclo<void> };

// Las menciones primero: son lo que vence.
const FUENTES: readonly Fuente[] = ["menciones", "propias"];

async function leerConTurno(d: DepsCliente, turnoId: string): Promise<ResultadoCliente> {
  const permiso = await d.permiso.obtener(d.x.senal);
  if (permiso === null) return { resultado: "sin_permiso" };
  const sesion = crearSesion(d.permiso, permiso, d.x.senal);
  const deps: DepsFuente = { ...d, turnoId, sesion, ahora: d.ciclo.ahora };
  const ciclo = await ejecutarCiclo<void>(d.ciclo, async (modo, contador) => {
    // El sondeo tiene una reserva: una sola fuente. La primera que falla corta las demás.
    for (const fuente of modo === "sondeo" ? FUENTES.slice(0, 1) : FUENTES) {
      await leerFuente(deps, fuente, modo, contador);
    }
  });
  return { resultado: "ciclo", ciclo };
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

export async function leerCliente(d: DepsCliente): Promise<ResultadoCliente> {
  const turnoId = d.nuevoId();
  if (!(await d.almacen.tomarTurno(turnoId))) return { resultado: "ocupado" };
  try {
    return await leerConTurno(d, turnoId);
  } catch (error) {
    if (error instanceof ErrorTurnoPerdido) return { resultado: "turno_perdido" };
    throw error;
  } finally {
    await soltar(d, turnoId);
  }
}
