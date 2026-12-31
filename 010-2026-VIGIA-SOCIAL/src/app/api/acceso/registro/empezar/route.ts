import { leerPedido } from "@/acceso/pedido";
import { empezarRegistro } from "@/acceso/registro";
import { responder } from "@/acceso/resultado";

export const POST = async (request: Request) => responder(await empezarRegistro(await leerPedido(request)));
