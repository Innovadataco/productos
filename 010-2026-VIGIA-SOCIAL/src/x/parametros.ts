/** Ajustes del conector con su omisión documentada (ADR_004). Quien llama puede cambiarlos sin tocar código. */
import { ErrorXConfiguracion } from "./errores";

/** X documenta dos juegos de nombres para lo mismo; cuál vale se confirma en la primera llamada autorizada. */
export type JuegoNombres = "tweet" | "post";

export interface AjustesX {
  /** Plazo de cada llamada, cuerpo incluido. El código de autorización vence a los 30 s. */
  readonly plazoMs: number;
  readonly intentos: number;
  /** Primera espera creciente cuando X no dice cuánto esperar. */
  readonly esperaBaseMs: number;
  /** Por encima de esto no se espera: se devuelve cuándo volver. */
  readonly esperaMaximaMs: number;
  readonly respuestaMaximaBytes: number;
  readonly paginasPorLectura: number;
  /** Precio por recurso de X, en microdólares. */
  readonly tarifaPublicacionMicroUsd: number;
  readonly tarifaUsuarioMicroUsd: number;
  /** Publicaciones y menciones propias, solo si la cuenta es la dueña de la app (ver `tarifaDe`). */
  readonly tarifaPropiaMicroUsd: number;
  readonly nombres: JuegoNombres;
}

export const AJUSTES_X: AjustesX = Object.freeze({
  plazoMs: 15_000,
  intentos: 3,
  esperaBaseMs: 1_000,
  esperaMaximaMs: 60_000,
  respuestaMaximaBytes: 10 * 1024 * 1024,
  paginasPorLectura: 5,
  tarifaPublicacionMicroUsd: 5_000,
  tarifaUsuarioMicroUsd: 10_000,
  tarifaPropiaMicroUsd: 1_000,
  nombres: "tweet",
});

// Tope de `setTimeout`: un número mayor dispara de inmediato.
const MAXIMO = 2 ** 31 - 1;

const vale = (clave: string, valor: unknown): boolean => {
  if (clave === "nombres") return valor === "tweet" || valor === "post";
  return typeof valor === "number" && Number.isInteger(valor) && valor > 0 && valor <= MAXIMO;
};

export function resolverAjustes(parciales: Partial<AjustesX> = {}): AjustesX {
  // Un `undefined` explícito no debe tapar la omisión.
  const dados = Object.entries(parciales).filter(([, valor]) => valor !== undefined);
  if (dados.some(([clave, valor]) => !vale(clave, valor))) throw new ErrorXConfiguracion();
  return Object.freeze({ ...AJUSTES_X, ...Object.fromEntries(dados) });
}
