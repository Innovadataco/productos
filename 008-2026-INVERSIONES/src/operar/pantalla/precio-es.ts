/**
 * La lectura del precio OPCIONAL del simulador, en un solo lugar: la usan el precio actual (entrada.ts), los precios de la punta (punta.ts) y la sugerencia del precio de trii escrito (precio-sugerido.ts); aviso-precio.ts importa de aquí `MAX_LARGO_NUMERO`. Los únicos usuarios: `grep precio-es src`.
 * Vacío (o solo espacios) es null; escrito, un precio mayor que cero, de hasta dos decimales y hasta un millón de pesos (inclusive), como en la
 * ficha («4.613,27»); si no se lee, undefined. El largo se mide ANTES de leer (el tope del pedido). Puro.
 */
import { Prisma } from "@prisma/client";
import { leerMontoEs } from "@/plan/importar/valores-es";

/** Un número escrito cabe de sobra en esto (el tope del motor tiene 14 cifras, más puntos de miles y decimales). */
export const MAX_LARGO_NUMERO = 32;
/** El tope de un precio que se escribe a mano: un millón de pesos (inclusive). */
export const PRECIO_MAX = new Prisma.Decimal(1_000_000);
/** Decimales de un precio escrito: los centavos. */
const PRECIO_DECIMALES = 2;

export function precioOpcionalEs(v: unknown): Prisma.Decimal | null | undefined {
  if (typeof v !== "string" || v.length > MAX_LARGO_NUMERO) return undefined;
  if (v.trim() === "") return null;
  const leido = leerMontoEs(v.trim());
  if (leido === null) return undefined;
  const d = new Prisma.Decimal(leido);
  return d.gt(0) && d.lte(PRECIO_MAX) && d.decimalPlaces() <= PRECIO_DECIMALES ? d : undefined;
}
