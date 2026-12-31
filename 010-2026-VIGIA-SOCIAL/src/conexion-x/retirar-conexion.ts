/** El retiro que pide una persona, para rechazar y para desconectar: el motivo lo decide el estado de la fila. */
import { exigirMismoCliente } from "./comun";
import type { CuerpoRetirarX } from "./contrato";
import type { DepsWeb } from "./deps";
import type { EstadoFila } from "./tipos";

const MOTIVO_POR_ESTADO: Partial<Record<EstadoFila, "rechazada" | "pedido">> = {
  por_confirmar: "rechazada",
  identificando: "pedido",
  vigente: "pedido",
};

export async function retirarConexion(d: DepsWeb, id: string): Promise<CuerpoRetirarX> {
  exigirMismoCliente(d.almacen, d.cifrador, d.sesion);
  if (!(await d.sesion.sigue())) return { estado: "sin_sesion" };
  const fila = await d.almacen.ultima();
  const motivo = fila?.id === id ? MOTIVO_POR_ESTADO[fila.estado] : undefined;
  if (!motivo) return { estado: "no_vale" };
  return { estado: (await d.almacen.pedirRetiro(id, motivo)) ? "retirando" : "no_vale" };
}
