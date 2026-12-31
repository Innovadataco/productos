import "server-only";
import type { CuerpoRechazo } from "./contrato";

/** Lo que devuelve cada función de acceso: código, cuerpo y las cookies que hay que poner. */
export type Resultado<C> = Readonly<
  | { codigo: 200; cuerpo: C; cookies: readonly string[] }
  | { codigo: 400 | 403 | 429 | 503; cuerpo: CuerpoRechazo; cookies: readonly [] }
>;

/** Pone cuerpo, código, cada Set-Cookie y `Cache-Control: no-store`. */
export function responder<C>(resultado: Resultado<C>): Response {
  const cabeceras = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const cookie of resultado.cookies) cabeceras.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(resultado.cuerpo), { status: resultado.codigo, headers: cabeceras });
}
