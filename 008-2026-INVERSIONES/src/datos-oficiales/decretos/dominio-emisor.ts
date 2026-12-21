/**
 * STUB de F1 (rojo) de INV-SPEC-17 / D-042: solo las firmas exportadas, con cuerpos que devuelven un valor neutro y ERRÓNEO, para
 * que las pruebas fallen por sus aserciones y no por la importación. F2 los reemplaza por la implementación (módulo puro, sin
 * dependencias): el dominio del emisor de una especie y la regla de qué referencias de un decreto se aceptan.
 */

export type ResultadoDominio = { readonly ok: true; readonly dominio: string } | { readonly ok: false; readonly motivo: string };

/** Quién respalda la referencia de un decreto: la SFC (página o radicado), la BVC o la página del emisor de la especie. */
export type FuenteReferencia = "SFC" | "BVC" | "EMISOR";

/** Valida el dominio que se guarda de una especie (STUB: rechaza todo). */
export function validarDominioEmisor(_texto: unknown): ResultadoDominio {
  return { ok: false, motivo: "NO_IMPLEMENTADO" };
}

/** El host de una referencia https en forma canónica y bien formada; null si no lo es (STUB: siempre null). */
export function hostDeReferencia(_referencia: string): string | null {
  return null;
}

/** ¿El host es el dominio o un subdominio suyo, con límite de punto? (STUB: siempre false). */
export function hostEnDominio(_host: string, _dominio: string): boolean {
  return false;
}

/** Quién respalda la referencia, dado el dominio guardado de la especie (null si no tiene); null si nadie (STUB: siempre null). */
export function referenciaAceptada(_referencia: string, _dominio: string | null): FuenteReferencia | null {
  return null;
}
