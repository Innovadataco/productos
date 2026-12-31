import "server-only";
import type { CuerpoRechazo } from "./contrato";

/** Los cuatro rechazos de §1.1. Ninguno pone ni borra cookies. */
export type Rechazado = Readonly<{ codigo: 400 | 403 | 429 | 503; cuerpo: CuerpoRechazo; cookies: readonly [] }>;

const rechazado = (codigo: Rechazado["codigo"], estado: CuerpoRechazo["estado"]): Rechazado =>
  Object.freeze({ codigo, cuerpo: Object.freeze({ estado }), cookies: Object.freeze([] as const) });

export const PEDIDO_INVALIDO = rechazado(400, "pedido_invalido");
export const ORIGEN_NO_PERMITIDO = rechazado(403, "origen_no_permitido");
export const OCUPADO = rechazado(429, "ocupado");
export const NO_DISPONIBLE = rechazado(503, "no_disponible");
