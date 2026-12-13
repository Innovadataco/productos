/**
 * El precio de Yahoo que prellena el campo «precio actual» del simulador de /operar. Puro: todo entra por parámetro.
 * - Un precio que el pedido rechazaría (≤ 0 o sobre el tope del campo) cuenta como sin precio.
 * - Es el VIGENTE de la última barra de HOY (hora de Colombia) que no sea posterior al reloj; sin barra del día (bolsa cerrada o
 *   sin dato) no hay precio y el campo queda vacío: un precio de otro día nunca se presenta como de hoy.
 * - «Dato viejo» es la regla de la alerta DATO_VIEJO: en la rueda, más edad que el umbral más la holgura del atraso de Yahoo. Fuera
 *   de la rueda la última barra del día es la definitiva y no se marca.
 * - Lo que el dueño escribe manda (`valorDelCampo`): solo mientras no haya escrito nada el campo sigue a Yahoo.
 * No guarda nada ni recomienda nada: el precio solo se muestra y, si el dueño simula, viaja en el pedido como si lo hubiera escrito.
 */
import { Prisma } from "@prisma/client";
import { HOLGURA_ATRASO_YAHOO_MIN, RUEDA_COT } from "../../alertas/evaluar/frescura";
import { UMBRALES_OMISION } from "../../alertas/umbrales";
import { diaCot } from "../../precios/intradia/dia-cot";
import type { BarraDelDia } from "../../precios/intradia/vigente";
import { PRECIO_ACTUAL_MAX } from "./entrada";

export interface PrecioYahoo {
  /** Con el formato de la ficha y dos decimales («2.345,50»): el pedido no acepta más. */
  readonly precio: string;
  /** hh:mm de Bogotá de la barra. */
  readonly hora: string;
  readonly viejo: boolean;
  /** El instante UTC de la barra (ISO, al minuto): el puntero que el cliente manda como `instanteYahoo`. */
  readonly instante: string;
}

/** Lo que viaja a la pantalla de cliente: el precio y su rótulo, ya como texto. */
export interface YahooVista {
  readonly precio: string;
  readonly rotulo: string;
  /** hh:mm de Bogotá de la barra y si el dato es viejo: para la línea «Último precio: Yahoo, 14:32» del campo del precio. */
  readonly hora?: string;
  readonly viejo?: boolean;
  /** El instante UTC de la barra (ISO): el puntero que el cliente manda como `instanteYahoo`. */
  readonly instante?: string;
}

const DESFASE_BOGOTA_MS = 5 * 60 * 60 * 1000;
const MS_POR_MIN = 60_000;
const MIN_POR_HORA = 60;
const DECIMALES = 2;
const dos = (n: number): string => String(n).padStart(2, "0");
const minutosDe = (h: { hora: number; minuto: number }): number => h.hora * MIN_POR_HORA + h.minuto;

/** «2345.5» → «2.345,50»: miles con punto y dos decimales con coma. */
function formatoFicha(valor: Prisma.Decimal): string {
  const [enteros = "0", decimales = ""] = valor.toDecimalPlaces(DECIMALES, Prisma.Decimal.ROUND_HALF_UP).toFixed(DECIMALES).split(".");
  return `${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${decimales}`;
}

/** Un precio guardado (p. ej. el último cierre) como texto de la ficha con dos decimales para prellenar un campo; null si el pedido lo rechazaría (≤ 0 tras el redondeo o sobre el tope). */
export function precioPrellenable(valor: Prisma.Decimal): string | null {
  const redondeado = valor.toDecimalPlaces(DECIMALES, Prisma.Decimal.ROUND_HALF_UP);
  return redondeado.gt(0) && !redondeado.gt(PRECIO_ACTUAL_MAX) ? formatoFicha(redondeado) : null;
}

export function precioYahooDelDia(barras: readonly BarraDelDia[], ahora: Date): PrecioYahoo | null {
  const delDia = barras.filter((b) => b.instante.getTime() <= ahora.getTime() && diaCot(b.instante.getTime()) === diaCot(ahora.getTime()));
  const ultima = delDia.reduce<BarraDelDia | null>((a, b) => (a === null || b.instante.getTime() > a.instante.getTime() ? b : a), null);
  if (ultima === null) return null;
  // Lo que el pedido rechazaría (≤ 0 tras el redondeo a dos decimales o por encima del tope del campo) no se prellena: «sin precio».
  const redondeado = ultima.precio.toDecimalPlaces(DECIMALES, Prisma.Decimal.ROUND_HALF_UP);
  if (!redondeado.gt(0) || redondeado.gt(PRECIO_ACTUAL_MAX)) return null;
  const local = new Date(ultima.instante.getTime() - DESFASE_BOGOTA_MS);
  const ahoraLocal = new Date(ahora.getTime() - DESFASE_BOGOTA_MS);
  const minutosAhora = ahoraLocal.getUTCHours() * MIN_POR_HORA + ahoraLocal.getUTCMinutes();
  const enRueda = minutosAhora >= minutosDe(RUEDA_COT.abre) && minutosAhora <= minutosDe(RUEDA_COT.cierra);
  const edad = Math.floor((ahora.getTime() - ultima.instante.getTime()) / MS_POR_MIN);
  return {
    precio: formatoFicha(redondeado),
    hora: `${dos(local.getUTCHours())}:${dos(local.getUTCMinutes())}`,
    instante: ultima.instante.toISOString(),
    viejo: enRueda && edad > UMBRALES_OMISION.alertaDatoViejoMin + HOLGURA_ATRASO_YAHOO_MIN,
  };
}

/** El rótulo fijo del campo; si el dato es viejo lo dice junto a la hora. */
export const rotuloYahoo = (p: PrecioYahoo): string => `Yahoo, ${p.hora}${p.viejo ? " (dato viejo)" : ""}; escriba el de trii si lo tiene`;

export const aYahooVista = (p: PrecioYahoo): YahooVista => ({ precio: p.precio, rotulo: rotuloYahoo(p), hora: p.hora, viejo: p.viejo, instante: p.instante });

/** Lo que muestra el campo: lo escrito (incluso vacío) manda; `null` es «no ha escrito» y sigue a Yahoo, o queda vacío sin él. */
export const valorDelCampo = (escrito: string | null, yahoo: Pick<PrecioYahoo, "precio"> | null | undefined): string => escrito ?? yahoo?.precio ?? "";

const FICHA = /^\d{1,3}(?:\.\d{3})*(?:,\d+)?$|^\d+(?:,\d+)?$/;

/** «2.345,50» → 2345.5: el inverso de `formatoFicha`. La hoja de vida usa así el MISMO precio del día que el simulador. Un texto que no es una ficha lanza. */
export function decimalDeFicha(texto: string): Prisma.Decimal {
  if (!FICHA.test(texto)) throw new TypeError("El precio no tiene el formato de la ficha («2.345,50»).");
  return new Prisma.Decimal(texto.replace(/\./g, "").replace(",", "."));
}
