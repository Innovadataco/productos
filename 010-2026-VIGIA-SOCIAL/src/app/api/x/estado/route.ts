/** Lo que muestra la pantalla de conexión. Si se pide sola no renueva la sesión, y corre en solo lectura. */
import { leerMostrada } from "@/conexion-x/almacen-web-base";
import type { CuerpoEstadoX } from "@/conexion-x/contrato";
import { conexionPara } from "@/conexion-x/mostrar";
import { conSesionDelPedido } from "@/conexion-x/servidor-comun";
import { conSesionSinRenovar } from "@/db/con-sesion";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  conSesionDelPedido(request.headers.get("cookie"), async (token): Promise<CuerpoEstadoX> => ({
    estado: "conexion",
    conexion: await conSesionSinRenovar(token, async (tx, { usuarioId }) =>
      conexionPara(await leerMostrada(tx), usuarioId, new Date()),
    ),
  }));
