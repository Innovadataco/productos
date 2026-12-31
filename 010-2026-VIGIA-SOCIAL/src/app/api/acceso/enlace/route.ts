import { leerPedido } from "@/acceso/pedido";
import { mirarEnlace } from "@/acceso/registro";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await mirarEnlace(await leerPedido(request)));
