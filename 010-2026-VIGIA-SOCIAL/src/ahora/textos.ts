/** Trozos comunes de frases y respuestas. */
import { TEMA_OTRO } from "@/clasificador/etiquetas";
import type { AutoresPorTema, Conteos } from "./resumen";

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

/** El que critican más cuentas, si son más de la mitad de las que están en contra. Con empate, o si gana «otro», ninguno. */
export function temaDominante(temas: readonly AutoresPorTema[], enContra: number): string | null {
  const mayor = Math.max(0, ...temas.map((t) => t.autores));
  const primeros = temas.filter((t) => t.autores === mayor);
  const unico = mayor * 2 > enContra && primeros.length === 1 ? primeros[0]!.nombre : null;
  return unico === TEMA_OTRO ? null : unico;
}

export const PRIMERA_LECTURA = "Todavía no he terminado la primera lectura.";
export const SIN_LEER = "Todavía no he podido leer.";
export const HOY_SIN_MENCIONES = "Hoy no ha llegado ninguna mención.";
/** Las dos, tras «Hasta las 23:50 de ayer». */
export const nadaDeHoyPero = (deAnoche: string): string => `${deAnoche}; de hoy no tengo ninguna.`;
export const NADA_DE_HOY = "alcancé a leer; de hoy no tengo ninguna mención.";
/** Hay de hoy, pero de una lectura que no ha terminado. */
export const DE_HOY_UNA_PARTE = "llega la última lectura terminada; de hoy tengo solo una parte";
/** Hay posteriores a la última lectura terminada, de una que no ha terminado. */
export const DESPUES_UNA_PARTE = "llega la última lectura terminada; de ahí en adelante tengo solo una parte";
/** Cero guardadas, y pudo perderse alguna: no se afirma que no llegó. */
export const HOY_NO_CONSTA = "Hoy no me consta ninguna mención.";
export const EN_REVISION = "en espera de revisión de una persona";

export const SIN_ANALIZAR_O_REVISAR = "sin analizar o por revisar";

/** Algo no se va a analizar nunca: llegó sin texto o se venció. */
export const hayPerdidas = (c: Conteos): boolean => c.analizadas + c.sinAnalizar + c.porRevisar < c.menciones;

/** Por qué no hay nada analizado, sin prometer un análisis que no va a llegar. */
export function sinAnalisis(c: Conteos): string {
  if (hayPerdidas(c)) return "ninguna analizada";
  if (c.sinAnalizar > 0) return `todavía ${c.porRevisar > 0 ? SIN_ANALIZAR_O_REVISAR : "sin analizar"}`;
  return EN_REVISION;
}

/** Hay algo recibido que no se sabe si es en contra: pendiente, por revisar, sin texto o vencido. */
export const falta = (c: Conteos): boolean => c.analizadas < c.menciones;

/** Ninguna se va a analizar sin que antes la vea una persona. */
export const todoPorRevisar = (c: Conteos): boolean => c.menciones > 0 && c.porRevisar === c.menciones;

export const entreLasAnalizadas = (n: number): string =>
  n === 1 ? "en la única que ya analicé" : `entre las ${n} que ya analicé`;

/** «2 en contra» o «ninguna en contra», diciendo entre cuántas cuando no está todo analizado o no se puede afirmar. */
export function enContraDe(c: Conteos, conReserva = falta(c)): string {
  if (c.analizadas === 0) return "ninguna analizada";
  const base = `${c.enContra === 0 ? "ninguna" : c.enContra} en contra`;
  return conReserva ? `${base} ${entreLasAnalizadas(c.analizadas)}` : base;
}
