/** Una pregunta del catálogo, tocada por la persona: renueva la sesión. Del navegador solo se toma el id. */
import { leerPedido } from "@/acceso/pedido";
import { responderSugerida } from "@/conexion/ahora/lector";
import { contestarPregunta, conToken, leerOpcion, rechazar } from "@/conexion/ahora/servidor";
import { conTope } from "@/conexion/ahora/tope";
import { conSesion } from "@/db/con-sesion";

export async function POST(request: Request): Promise<Response> {
  const pedido = await leerPedido(request);
  const opcion = leerOpcion(pedido);
  if ("codigo" in opcion) return rechazar(opcion);
  return conToken(pedido.cookies, async (token) =>
    contestarPregunta(
      await conSesion(token, conTope((tx) => responderSugerida(tx, { opcionId: opcion.opcionId, ahora: new Date() }))),
    ),
  );
}
