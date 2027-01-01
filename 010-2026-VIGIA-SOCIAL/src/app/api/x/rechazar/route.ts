/** Retirar una conexión a medias: solo quien empezó. */
import { postRechazar } from "@/conexion-x/servidor";

export const dynamic = "force-dynamic";

export const POST = (request: Request) => postRechazar(request);
