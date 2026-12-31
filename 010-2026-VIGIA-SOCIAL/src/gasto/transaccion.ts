/**
 * Cómo llega `src/gasto` a la base: una transacción que le inyectan, ya con su cliente fijado. Ninguna lleva red
 * dentro. El cliente no se pasa aparte: es el de la transacción (`vs010_cliente_actual()` y las políticas de fila).
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

export type EnTransaccion = <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;

export class ErrorRespuestaDeGasto extends ErrorMostrable {
  constructor() {
    super("La base devolvió un dato de gasto que no se entiende. Revise que las migraciones estén al día y reintente.");
    this.name = "ErrorRespuestaDeGasto";
  }
}

/** Un `bigint` de la base como número, sin perder precisión en silencio. */
export function montoDe(valor: unknown): number {
  const numero = typeof valor === "bigint" ? Number(valor) : valor;
  if (typeof numero !== "number" || !Number.isSafeInteger(numero)) throw new ErrorRespuestaDeGasto();
  return numero;
}

/** El día UTC de un instante, como lo guarda la base. */
export const diaUtc = (fecha: Date): string => fecha.toISOString().slice(0, 10);

/**
 * Un bloqueo por cliente hasta el fin de la transacción. Va solo, antes de leer: en READ COMMITTED, las sentencias
 * siguientes ya ven lo que confirmó quien lo tenía. `$executeRaw` porque la función no devuelve nada.
 */
export async function bloquearGasto(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('vs010:gasto:' || vs010_cliente_actual()::text, 0))`;
}
