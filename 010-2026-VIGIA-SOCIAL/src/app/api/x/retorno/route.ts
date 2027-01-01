/** A donde X devuelve el navegador. La dirección lleva el código: no se registra. */
import { getRetorno, headRetorno } from "@/conexion-x/servidor";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => getRetorno(request);
export const HEAD = () => headRetorno();
