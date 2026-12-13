/**
 * El aviso del precio por acción del simulador de /operar. Puro: todo entra por parámetro.
 * Criterio: la referencia es el último precio que conoce el sistema, el mismo que prellena el campo (precio-sugerido.ts: trii escrito, si no Yahoo,
 * si no el último cierre), con su fuente; NO depende del campo «Precio actual». Sin referencia no hay aviso.
 * Si el precio escrito se aleja MÁS del umbral (20 %) de esa referencia, se avisa antes de simular. Si además se parece a cantidad × último precio
 * (a menos del mismo umbral de ese total), el aviso dice que parece el total; si no, es el aviso general. Lo que no se lee (vacío, no es una ficha) no
 * avisa: de validar se ocupa el servidor. El precio y la referencia escritos se leen con `leerMontoEs` (el normalizador único de los campos de precio, con o sin «$»); la cantidad, con `leerEnteroEs`. Se compara con decimales exactos: sin error de flotantes en el borde.
 */
import { Prisma } from "@prisma/client";
import type { FuentePrecio } from "./precio-sugerido";
import { leerEnteroEs, leerMontoEs } from "@/plan/importar/valores-es";
import { MAX_LARGO_NUMERO } from "./precio-es";

export type FuenteReferencia = FuentePrecio;

/** Cuánto se puede alejar el precio escrito del último precio (fracción) antes de avisar: 20 %. */
export const UMBRAL_AVISO_PRECIO = 0.2;
const UMBRAL = new Prisma.Decimal(String(UMBRAL_AVISO_PRECIO));
const CIEN = 100;

export interface AvisoPrecio {
  readonly tipo: "total" | "lejos";
  /** La referencia tal como se ve, sin espacios ni «$» inicial (el texto del aviso pone el «$»), para citarla. */
  readonly ultimo: string;
  /** De dónde sale la referencia, para citarla. */
  readonly fuente: FuenteReferencia;
  /** «dato viejo» (Yahoo) o la fecha del cierre (cierre), para citarlo junto a la fuente. trii no lleva. */
  readonly calificador?: string;
}

export interface ReferenciaPrecio {
  readonly valor: string;
  readonly fuente: FuenteReferencia;
  readonly calificador?: string | undefined;
}

/** «$ 2.345,50» o «2.345,50» → decimal mayor que cero, por `leerMontoEs`; null si no se lee, pasa del largo que el servidor admite (el texto crudo, `MAX_LARGO_NUMERO`) o no es mayor que cero. */
function leerPrecio(texto: string): Prisma.Decimal | null {
  if (texto.length > MAX_LARGO_NUMERO) return null;
  const leido = leerMontoEs(texto.trim());
  const d = leido === null ? null : new Prisma.Decimal(leido);
  return d !== null && d.gt(0) ? d : null;
}

/** La cantidad escrita: un entero mayor que cero (como en el pedido, `leerEnteroEs`); null si no se lee. Solo el total «cantidad × precio» la usa. */
function leerCantidad(texto: string): Prisma.Decimal | null {
  if (texto.length > MAX_LARGO_NUMERO) return null;
  const n = leerEnteroEs(texto.trim());
  return n !== null && n > 0n ? new Prisma.Decimal(n.toString()) : null;
}

const seAleja = (valor: Prisma.Decimal, referencia: Prisma.Decimal): boolean => valor.minus(referencia).abs().gt(referencia.times(UMBRAL));

/** La fuente tal como la cita el aviso general («del …») y como la cita el del total («(…)»): una sola fuente de los rótulos. */
const ROTULO: Readonly<Record<FuenteReferencia, string>> = { trii: "precio de trii Pro", yahoo: "precio de Yahoo", cierre: "último cierre" };

const calificadorDe = (a: Pick<AvisoPrecio, "fuente" | "calificador">): string | undefined => (a.fuente === "trii" ? undefined : a.calificador);

/** «del precio de Yahoo (dato viejo)», «del último cierre del 12-mar-2027», «del precio de trii Pro». */
function fuenteGeneral(a: AvisoPrecio): string {
  const q = calificadorDe(a);
  if (q === undefined) return `del ${ROTULO[a.fuente]}`;
  return a.fuente === "cierre" ? `del ${ROTULO.cierre} del ${q}` : `del ${ROTULO[a.fuente]} (${q})`;
}

/** «(precio de Yahoo, dato viejo)», «(último cierre del 12-mar-2027)», «(precio de trii Pro)». */
function fuenteTotal(a: AvisoPrecio): string {
  const q = calificadorDe(a);
  if (q === undefined) return `(${ROTULO[a.fuente]})`;
  return a.fuente === "cierre" ? `(${ROTULO.cierre} del ${q})` : `(${ROTULO[a.fuente]}, ${q})`;
}

/** Solo para mostrar: la referencia sin espacios ni «$» inicial (NBSP incluido), porque el texto del aviso ya antepone «$ ». No cambia lo que se compara. */
const sinSignoPeso = (valor: string): string => valor.trim().replace(/^\$\s*/, "");

export function avisoDePrecio(entrada: { readonly precio: string; readonly cantidad: string; readonly referencia: ReferenciaPrecio | null }): AvisoPrecio | null {
  if (entrada.referencia === null) return null;
  const ultimo = leerPrecio(entrada.referencia.valor);
  const precio = leerPrecio(entrada.precio);
  if (ultimo === null || precio === null || !seAleja(precio, ultimo)) return null;
  const cantidad = leerCantidad(entrada.cantidad);
  const esTotal = cantidad !== null && cantidad.isInteger() && !seAleja(precio, cantidad.times(ultimo));
  const { fuente, calificador } = entrada.referencia;
  return { tipo: esTotal ? "total" : "lejos", ultimo: sinSignoPeso(entrada.referencia.valor), fuente, ...(calificador === undefined || fuente === "trii" ? {} : { calificador }) };
}

export function textoAvisoPrecio(aviso: AvisoPrecio): string {
  if (aviso.tipo === "total") return `¿Quiso decir $ ${aviso.ultimo} por acción? ${fuenteTotal(aviso)}. Escribió el total, no el precio por acción.`;
  return `El precio está a más del ${UMBRAL.times(CIEN).toString()} % ${fuenteGeneral(aviso)} ($ ${aviso.ultimo}). ¿Es correcto?`;
}
