/** Trozos comunes de frases y respuestas. */
import { TEMA_OTRO } from "@/clasificador/etiquetas";
import type { Conteos, MencionesPorTema } from "./resumen";

const ARTICULO = /^(el|la|los|las) /i;
const NUMEROS = ["", "Una", "Dos", "Tres", "Cuatro", "Cinco", "Seis", "Siete", "Ocho", "Nueve", "Diez"];

export const menciones = (n: number): string => (n === 1 ? "1 mención" : `${n} menciones`);
export const cuentas = (n: number): string => (n === 1 ? "1 cuenta" : `${n} cuentas`);
/** «iba 1», «iban 8». */
export const iban = (n: number): string => (n === 1 ? "iba" : "iban");
export const llegaron = (n: number): string => (n === 1 ? "llegó" : "llegaron");
export const enPalabras = (n: number): string => NUMEROS[n] ?? String(n);

/** Con artículo en la lista («el corte de agua») se lee seguido; sin él no se adivina el género: se cita. */
export const porTema = (nombre: string): string =>
  ARTICULO.test(nombre) ? `por ${nombre}` : `por el tema «${nombre}»`;

export const sinArticulo = (nombre: string): string => nombre.replace(ARTICULO, "");

export const enLaVentana = (minutos: number): string =>
  minutos === 60 ? "en la última hora" : `en los últimos ${minutos} minutos`;

export const conMayuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);

/** El de más críticas. Con empate, o si gana «otro», ninguno. */
export function temaDominante(temas: readonly MencionesPorTema[]): string | null {
  const mayor = Math.max(0, ...temas.map((t) => t.enContra));
  const primeros = temas.filter((t) => t.enContra === mayor);
  const unico = mayor > 0 && primeros.length === 1 ? primeros[0]!.nombre : null;
  return unico === TEMA_OTRO ? null : unico;
}

/** Lo recibido menos lo que espera revisión: esto último lo cuenta aparte la pantalla y no cambia las frases. */
export const contables = (c: Conteos): number => c.menciones - c.porRevisar;

export const falta = (c: Conteos): boolean => c.analizadas < contables(c);

/** «2 en contra» o «ninguna en contra», diciendo entre cuántas cuando no está todo analizado o no se puede afirmar. */
export function enContraDe(c: Conteos, conReserva = falta(c)): string {
  if (c.analizadas === 0) return "ninguna analizada";
  const base = `${c.enContra === 0 ? "ninguna" : c.enContra} en contra`;
  if (!conReserva) return base;
  return c.analizadas === 1
    ? `${base} en la única que ya analicé`
    : `${base} entre las ${c.analizadas} que ya analicé`;
}
