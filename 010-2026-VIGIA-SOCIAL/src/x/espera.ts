/** Qué hacer tras un intento fallido: función pura, sin relojes ni red. */
import {
  ErrorXLimite,
  ErrorXNoDisponible,
  ErrorXPeticionRechazada,
  ErrorXRespuestaInvalida,
  ErrorXSinCreditos,
  ErrorXSinPermiso,
  ErrorXTokenNoAceptado,
  type ErrorX,
} from "./errores";
import type { AjustesX } from "./parametros";
import type { Intento } from "./transporte";

export type Decision =
  | { readonly accion: "reintentar"; readonly esperaMs: number }
  | { readonly accion: "fallar"; readonly error: ErrorX };

// Lista cerrada de «sin fondos o en el tope», con los `type` que documenta X. El estado HTTP del tope de gasto
// no consta: vale en cualquier 4xx.
const SIN_FONDOS: readonly unknown[] = [
  "https://api.x.com/2/problems/usage-capped",
  "https://api.x.com/2/problems/credits-depleted",
  "https://api.x.com/2/problems/spend-cap-reached",
];

function esSinFondos(cuerpo: unknown): boolean {
  const objeto = (cuerpo ?? {}) as { errors?: unknown };
  const partes = [objeto, ...(Array.isArray(objeto.errors) ? objeto.errors : [])];
  return partes.some((p) => SIN_FONDOS.includes(((p ?? {}) as { type?: unknown }).type));
}

// Hasta 10 cifras: un número absurdo daría una fecha inválida.
const entero = (texto: string | null): number | null => (texto && /^[0-9]{1,10}$/.test(texto) ? Number(texto) : null);

/** Nunca cero: sería una ráfaga. */
function reintentoPedido(cabeceras: Headers): number | null {
  const segundos = entero(cabeceras.get("retry-after"));
  return segundos ? segundos * 1000 : null;
}

/** Milisegundos que X pide esperar ante un límite (429), o `null` si no lo dice bien. */
export function esperaPedida(cabeceras: Headers, ahora: Date): number | null {
  const reintento = reintentoPedido(cabeceras);
  if (reintento !== null) return reintento;
  const reinicio = entero(cabeceras.get("x-rate-limit-reset"));
  const faltan = reinicio === null ? 0 : reinicio * 1000 - ahora.getTime();
  return faltan > 0 ? faltan : null;
}

function creciente(numero: number, azar: number, a: AjustesX): number {
  const espera = a.esperaBaseMs * 2 ** (numero - 1) + Math.floor(azar * a.esperaBaseMs);
  return Math.min(espera, a.esperaMaximaMs);
}

const fallar = (error: ErrorX): Decision => ({ accion: "fallar", error });

function reintentarO(error: (esperaMs: number) => ErrorX, esperaMs: number, numero: number, a: AjustesX): Decision {
  if (numero >= a.intentos || esperaMs > a.esperaMaximaMs) return fallar(error(esperaMs));
  return { accion: "reintentar", esperaMs };
}

const sinServicio = () => new ErrorXNoDisponible();

/** `numero` es el intento que se acaba de hacer, desde 1. */
export function decidir(i: Intento, numero: number, ahora: Date, azar: number, a: AjustesX): Decision {
  if (i.clase === "ilegible") return fallar(new ErrorXRespuestaInvalida());
  if (i.clase !== "respuesta") return reintentarO(sinServicio, creciente(numero, azar, a), numero, a);

  const { estado, cabeceras, cuerpo } = i;
  const sinFondos = estado >= 400 && estado < 500 && esSinFondos(cuerpo);
  if (estado === 402 || sinFondos) return fallar(new ErrorXSinCreditos());
  if (estado === 401) return fallar(new ErrorXTokenNoAceptado());
  if (estado === 403) return fallar(new ErrorXSinPermiso());
  // El reinicio de la cuota habla del límite de llamadas, no de una caída: en 5xx solo vale `retry-after`.
  const pedida = estado === 429 ? esperaPedida(cabeceras, ahora) : reintentoPedido(cabeceras);
  const esperaMs = pedida ?? creciente(numero, azar, a);
  if (estado === 429) {
    const limite = (ms: number) => new ErrorXLimite(new Date(ahora.getTime() + ms));
    return reintentarO(limite, esperaMs, numero, a);
  }
  if (estado >= 500) return reintentarO(sinServicio, esperaMs, numero, a);
  if (estado >= 300) return fallar(new ErrorXPeticionRechazada(estado));
  return fallar(new ErrorXRespuestaInvalida());
}
