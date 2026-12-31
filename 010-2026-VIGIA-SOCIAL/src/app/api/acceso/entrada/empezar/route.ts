import { leerPedido } from "@/acceso/pedido";
import { empezarEntrada } from "@/acceso/entrada";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await empezarEntrada(await leerPedido(request)));
