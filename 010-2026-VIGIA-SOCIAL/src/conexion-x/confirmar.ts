/** «Sí, es mi cuenta»: solo quien empezó la conexión la puede confirmar. */
import { exigirMismoCliente } from "./comun";
import type { CuerpoConfirmarX } from "./contrato";
import type { DepsPersona } from "./deps";

export async function confirmarConexion(d: DepsPersona, id: string): Promise<CuerpoConfirmarX> {
  exigirMismoCliente(d.almacen, d.sesion);
  if (!(await d.sesion.sigue())) return { estado: "sin_sesion" };
  return { estado: (await d.almacen.confirmar(id)) ? "conectada" : "no_vale" };
}
