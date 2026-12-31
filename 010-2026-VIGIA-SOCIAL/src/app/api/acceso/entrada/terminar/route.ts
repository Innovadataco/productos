import { leerPedido } from "@/acceso/pedido";
import { terminarEntrada } from "@/acceso/entrada";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await terminarEntrada(await leerPedido(request)));
