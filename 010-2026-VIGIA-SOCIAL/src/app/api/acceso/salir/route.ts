import { leerPedido } from "@/acceso/pedido";
import { salir } from "@/acceso/sesion";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await salir(await leerPedido(request)));
