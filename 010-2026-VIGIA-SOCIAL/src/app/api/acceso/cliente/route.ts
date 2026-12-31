/**
 * Elige el cliente de la sesión cuando hay exactamente uno. El navegador no manda ni recibe cuál: solo el estado.
 */
import { leerPedidoVacio } from "@/acceso/forma";
import { origenPermitido } from "@/acceso/origen";
import { leerPedido, type PedidoDePost } from "@/acceso/pedido";
import { NO_DISPONIBLE, ORIGEN_NO_PERMITIDO, PEDIDO_INVALIDO, type Rechazado } from "@/acceso/rechazos";
import { responder } from "@/acceso/resultado";
import { clientesDeSesion, elegirClienteDeSesion } from "@/acceso/sesion";
import { entornoDeAcceso } from "@/acceso/tramite";
import type { CuerpoCliente } from "@/conexion/entrada/cuerpo-cliente";

const soloEstado = (estado: CuerpoCliente["estado"]) => responder({ codigo: 200, cuerpo: { estado }, cookies: [] });

/** El mismo orden que las funciones del 1b, antes de leer la sesión. */
function rechazo(pedido: PedidoDePost): Rechazado | null {
  if (!entornoDeAcceso()) return NO_DISPONIBLE;
  if (!origenPermitido(pedido.origen)) return ORIGEN_NO_PERMITIDO;
  return leerPedidoVacio(pedido.cuerpo) === null ? PEDIDO_INVALIDO : null;
}

export async function POST(request: Request): Promise<Response> {
  const pedido = await leerPedido(request);
  const rechazado = rechazo(pedido);
  if (rechazado) return responder(rechazado);
  const lista = await clientesDeSesion(pedido.cookies);
  if (lista.codigo !== 200) return responder(lista);
  if (lista.cuerpo.estado === "sin_sesion") return soloEstado("sin_sesion");
  const [uno, ...otros] = lista.cuerpo.clientes;
  if (!uno) return soloEstado("sin_cliente");
  if (otros.length > 0) return soloEstado("varios_clientes");
  return responder(await elegirClienteDeSesion(pedido, uno.id));
}
