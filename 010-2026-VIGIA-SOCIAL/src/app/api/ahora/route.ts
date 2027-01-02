/** Lo que la pantalla pide sola cada minuto. No renueva la sesión: una pestaña abierta también vence por inactividad. */
import { leerAhora } from "@/conexion/ahora/lector";
import { contestarCarga, conToken } from "@/conexion/ahora/servidor";
import { conTope } from "@/conexion/ahora/tope";
import { conSesionSinRenovar } from "@/db/con-sesion";

export const dynamic = "force-dynamic";

export const GET = (request: Request) =>
  conToken(request.headers.get("cookie"), async (token) =>
    contestarCarga(await conSesionSinRenovar(token, conTope((tx) => leerAhora(tx, { ahora: new Date() })))),
  );
