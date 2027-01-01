/** «Sí, es mi cuenta»: solo quien empezó. */
import { postConfirmar } from "@/conexion-x/servidor";

export const dynamic = "force-dynamic";

export const POST = (request: Request) => postConfirmar(request);
