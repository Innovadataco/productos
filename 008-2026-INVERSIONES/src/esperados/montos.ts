/**
 * INV-SPEC-18 · F2 · Aritmética de montos de los movimientos esperados. Puro.
 * `Prisma.Decimal` trae 20 dígitos significativos por omisión: un bruto de más de 20 dígitos (valor de 6 decimales por una cantidad grande)
 * se redondearía en silencio. Por eso toda operación pasa por `Exacto` (80 dígitos) y el resultado vuelve como `Prisma.Decimal` normal: así
 * lo que sale de este módulo es del mismo tipo que lo que entra, y se compara sin sorpresas. Nunca Number ni Float.
 */
import { Prisma } from "@prisma/client";

type Decimal = Prisma.Decimal;

/** Los dígitos significativos de las operaciones internas: sobra para valor (6 decimales) × cantidad (bigint) × TRM. */
const DIGITOS_EXACTOS = 80;
const Exacto = Prisma.Decimal.clone({ precision: DIGITOS_EXACTOS });

/** Los centavos del peso, como en src/dividendos/controles.ts. */
const CENTAVOS = 2;

/** Copia exacta (sin redondear) al tipo ancho; el original no se toca. */
const ancho = (d: Decimal): Decimal => new Exacto(d);

/** Vuelve al `Prisma.Decimal` normal, con todos sus dígitos: el constructor no redondea. */
const normal = (d: Decimal): Decimal => new Prisma.Decimal(d.toFixed());

/** Los decimales de la tasa de retención: la columna `retencionTasa` es NUMERIC(12,10). */
const DECIMALES_TASA = 10;

/** A 2 decimales, mitad hacia arriba (0,005 → 0,01; 0,025 → 0,03). */
export function aCentavos(monto: Decimal): Decimal {
  return normal(ancho(monto).toDecimalPlaces(CENTAVOS, Prisma.Decimal.ROUND_HALF_UP));
}

/**
 * La tasa de retención a 10 decimales, mitad hacia arriba: lo que cabe en la columna. Se redondea ANTES de aplicarla, así lo que se calcula es
 * idéntico a lo que se guarda y la segunda corrida no ve un «cambio» donde no lo hay.
 */
export function aTasa(tasa: Decimal): Decimal {
  return normal(ancho(tasa).toDecimalPlaces(DECIMALES_TASA, Prisma.Decimal.ROUND_HALF_UP));
}

export const multiplicar = (a: Decimal, b: Decimal): Decimal => normal(ancho(a).mul(b));

export const restar = (a: Decimal, b: Decimal): Decimal => normal(ancho(a).sub(b));

/** a / b con 80 dígitos significativos. El divisor cero es un error de quien llama: RangeError, nunca Infinity ni NaN. */
export function dividir(a: Decimal, b: Decimal): Decimal {
  if (b.isZero()) throw new RangeError("División entre cero.");
  return normal(ancho(a).div(b));
}

/** Una cantidad de acciones (bigint) como Decimal, exacta: nunca pasa por Number. */
export const deCantidad = (cantidad: bigint): Decimal => new Prisma.Decimal(cantidad.toString());
