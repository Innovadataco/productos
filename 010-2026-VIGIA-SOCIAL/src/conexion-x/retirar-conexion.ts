/**
 * Los dos retiros que pide una persona. No piden cifrador ni llaves de la app: con la configuración dañada se tiene
 * que poder desconectar.
 */
import { exigirMismoCliente } from "./comun";
import type { CuerpoRetirarX } from "./contrato";
import type { DepsPersona } from "./deps";

async function retirar(d: DepsPersona, pedir: () => Promise<boolean>): Promise<CuerpoRetirarX> {
  exigirMismoCliente(d.almacen, d.sesion);
  if (!(await d.sesion.sigue())) return { estado: "sin_sesion" };
  return { estado: (await pedir()) ? "retirando" : "no_vale" };
}

/** Lo que está a medias, y solo quien empezó. Uno que llega tarde no toca una cuenta ya confirmada. */
export const rechazarConexion = (d: DepsPersona, id: string): Promise<CuerpoRetirarX> =>
  retirar(d, () => d.almacen.rechazar(id));

/** Una vigente, cualquier usuario del cliente: corta el acceso y no borra nada. */
export const desconectarConexion = (d: DepsPersona, id: string): Promise<CuerpoRetirarX> =>
  // De vigente no se vuelve atrás: mirar primero no abre paso a retirar otra cosa.
  retirar(d, async () => (await d.almacen.estadoDe(id)) === "vigente" && d.almacen.pedirRetiro(id, "pedido"));
