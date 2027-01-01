/** Empezar a conectar una cuenta de X: guarda el intento y entrega la dirección de X. */
import { postEmpezar } from "@/conexion-x/servidor";

export const dynamic = "force-dynamic";

export const POST = (request: Request) => postEmpezar(request);
