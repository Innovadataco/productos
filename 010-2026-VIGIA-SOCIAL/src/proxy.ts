/**
 * Pone la política de contenido, con un nonce nuevo por pedido. Va en la respuesta y en el pedido que sigue a Next.
 * Next toma el nonce de sus guiones de la cabecera del pedido, que esta versión pisa además con la de la respuesta: la
 * que manda es la de la respuesta, y ninguna de las dos puede salir de lo que traiga quien pide.
 */
import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { politicaDeContenido } from "./seguridad/politica-de-contenido";

const BYTES_DE_NONCE = 16;
const CABECERA = "content-security-policy";
/** Next también lee el nonce de la de solo informe; `x-nonce` no la usa nadie aquí. */
const DESCARTADAS = ["content-security-policy-report-only", "x-nonce"];

export function proxy(pedido: NextRequest): NextResponse {
  const nonce = randomBytes(BYTES_DE_NONCE).toString("base64");
  const politica = politicaDeContenido(nonce, process.env.NODE_ENV === "development");
  const cabeceras = new Headers(pedido.headers);
  for (const nombre of DESCARTADAS) cabeceras.delete(nombre);
  cabeceras.set(CABECERA, politica);
  const respuesta = NextResponse.next({ request: { headers: cabeceras } });
  respuesta.headers.set(CABECERA, politica);
  return respuesta;
}

/** Todas las rutas, también /api y las precargas. Solo quedan fuera los archivos compilados. */
export const config = { matcher: ["/((?!_next/static/).*)"] };
