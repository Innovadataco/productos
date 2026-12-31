import { leerPedido } from "@/acceso/pedido";
import { terminarRegistro } from "@/acceso/registro";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await terminarRegistro(await leerPedido(request)));
