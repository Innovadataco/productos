/** Lo que comparten los casos de uso al hablar con X y al anotar fallos. */
import { retirar, type Autorizacion } from "@/x/oauth";
import type { AjustesX } from "@/x/parametros";
import type { CredencialesX, DependenciasX } from "@/x/transporte";

/** Espera corta entre reintentos: enviar y retirar tienen que caber en el turno. */
export const AJUSTES_OAUTH = Object.freeze({ esperaMaximaMs: 5_000 });

export const ajustesOAuth = (propios?: Partial<AjustesX>): Partial<AjustesX> => ({ ...propios, ...AJUSTES_OAUTH });

/** Lo único de un error que va al registro: su mensaje y su causa pueden traer secretos. */
export const claseDe = (error: unknown): string => (error instanceof Error ? error.constructor.name : typeof error);

/** `true`: X confirmó el retiro de los dos. */
export async function retirarTokens(
  d: { readonly x: DependenciasX; readonly ajustesX?: Partial<AjustesX> },
  app: CredencialesX,
  tokens: Pick<Autorizacion, "acceso" | "renovacion">,
): Promise<boolean> {
  const r = await retirar(app, tokens, d.x, ajustesOAuth(d.ajustesX));
  return r.acceso && r.renovacion;
}
