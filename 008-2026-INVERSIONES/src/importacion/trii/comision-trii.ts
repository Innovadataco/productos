/**
 * Comisión que Trii descuenta de cada dividendo, ESTIMADA con una regla (INV-SPEC-28).
 *
 * Fuente de la regla: la dio el Líder de Fábrica (la evidencia vive en la gestión, no en este repo público). Es un
 * ESTIMADO aproximado por diseño: Trii no publica cómo redondea ni la tarifa. Lo que se estima solo entra a la caja como un ajuste
 * INFERIDO, que un valor real cargado después corrige (comando `registrar-comision-dividendos`).
 *
 * Regla: descuento = máx(redondeo MITAD ARRIBA al peso de (valor × 1,19 %), mínimo de 238 pesos).
 * Función pura: sin base, sin reloj, sin efectos. Los valores van como Decimal, nunca como punto flotante.
 */
import { Prisma } from "@prisma/client";

/** 1,19 % del valor que trae el archivo de Trii. */
export const PORCENTAJE = new Prisma.Decimal("0.0119");
/** Descuento mínimo por pago, en pesos. */
export const MINIMO_COP = new Prisma.Decimal(238);

/** Motivo fijo del ajuste estimado: sin cifras de ningún dividendo, para que una fila no delate nada. */
export const MOTIVO_COMISION_ESTIMADA = "Comisión de dividendo de Trii estimada con la regla (1,19 %, mínimo 238) · pendiente de real";

export type ResultadoComision =
  | { readonly estima: true; readonly descuento: Prisma.Decimal }
  | { readonly estima: false; readonly motivo: "NO_SUPERA_MINIMO" };

/** La regla está calibrada en pesos: con otra moneda no se aplica (falla cerrado, no adivina). */
export class ErrorComisionTrii extends Error {
  constructor(readonly codigo: "MONEDA_NO_COP") {
    super(codigo);
    this.name = "ErrorComisionTrii";
  }
}

/**
 * Descuento estimado de un dividendo cuyo valor de archivo es `valorArchivo`.
 * No estima cuando el descuento se comería todo el valor (descuento ≥ valor): el neto quedaría en cero o negativo.
 */
export function comisionEstimadaTrii(valorArchivo: Prisma.Decimal, moneda: string): ResultadoComision {
  if (moneda !== "COP") throw new ErrorComisionTrii("MONEDA_NO_COP");
  const porcentual = valorArchivo.mul(PORCENTAJE).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP);
  const descuento = Prisma.Decimal.max(porcentual, MINIMO_COP);
  if (descuento.gte(valorArchivo)) return { estima: false, motivo: "NO_SUPERA_MINIMO" };
  return { estima: true, descuento };
}
