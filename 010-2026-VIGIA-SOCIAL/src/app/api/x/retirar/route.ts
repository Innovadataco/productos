/** Desconectar una cuenta vigente: cualquier usuario del cliente. */
import { postRetirar } from "@/conexion-x/servidor";

export const dynamic = "force-dynamic";

export const POST = (request: Request) => postRetirar(request);
