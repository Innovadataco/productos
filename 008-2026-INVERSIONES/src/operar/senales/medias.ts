/**
 * Las medias de 50 y de 200 cierres: UNA sola función para la señal 5 (precio frente a su historia) y la 6 (tendencia). Las dos leen su resultado,
 * así que no pueden mostrar cifras distintas de la misma serie (D8, Fábrica Inv 17-12). Es la cuenta que tenía `tendencia.ts`, sin cambios:
 * la suma de los últimos n precios en Decimal exacto, dividida por n.
 * La serie llega ya leída y en orden ascendente por día; quien llama fija cuánta historia entra. Con menos de 200 cierres lanza RangeError
 * (dividiría por n con menos de n precios): el mínimo de cada señal lo revisa quien llama antes.
 */
import { Prisma } from "@prisma/client";

type Decimal = Prisma.Decimal;

/** Cierres de la media corta y de la larga. */
export const VENTANA_MEDIA_CORTA = 50;
export const VENTANA_MEDIA_LARGA = 200;

export interface CierreConPrecio {
  readonly precio: Decimal;
}
export interface MediasDe50y200 {
  readonly media50: Decimal;
  readonly media200: Decimal;
}

const mediaDe = (cierres: readonly CierreConPrecio[], n: number): Decimal => cierres.slice(-n).reduce((s, c) => s.add(c.precio), new Prisma.Decimal(0)).div(n);

export function mediasDe50y200(cierres: readonly CierreConPrecio[]): MediasDe50y200 {
  if (cierres.length < VENTANA_MEDIA_LARGA) throw new RangeError(`Medias: hacen falta al menos ${VENTANA_MEDIA_LARGA} cierres.`);
  return { media50: mediaDe(cierres, VENTANA_MEDIA_CORTA), media200: mediaDe(cierres, VENTANA_MEDIA_LARGA) };
}
