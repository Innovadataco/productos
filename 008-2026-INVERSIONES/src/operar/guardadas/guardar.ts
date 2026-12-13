import "server-only";
/**
 * D-038 · el ÚNICO escritor de `simulacion_guardada`. Recibe la transacción (la MISMA en que se leyó y se calculó, ya de lectura-escritura) y
 * una fila armada y validada por `armarFila` (src/operar/guardadas/fila.ts): inserta y devuelve solo el número y la fecha que puso la base.
 * Solo se alcanza desde la ruta de simular, por `simular-y-guardar.ts` (tests/unit/operar/guardadas/camino-unico.candado.test.ts).
 * - Sin `numero` ni `creadaEn`: los pone la base (secuencia y `clock_timestamp()`); el rol de la app no tiene permiso de escribirlos.
 * - `select` mínimo: nunca se lee de vuelta la fila.
 * - Sin cifrado ni campos privados: la fila no los trae y este módulo no los toca.
 */
import type { Prisma } from "@prisma/client";
import { ErrorFilaSimulacion, esFilaValidada, type FilaValidada } from "./fila";
import type { TxGuardado } from "./tx-guardado";

export interface SimulacionInsertada {
  readonly numero: bigint;
  readonly creadaEn: Date;
}

const comoJson = (valor: object): Prisma.InputJsonObject => valor as unknown as Prisma.InputJsonObject;

/** Un cliente completo trae `$transaction`; el cliente de la transacción interactiva de Prisma (`$transaction(async (tx) => …)`) no (el runtime la quita, con `$connect`, `$disconnect`, `$on`, `$use` y `$extends`). Se mira el MÉTODO, nunca `instanceof`: ese tx es `instanceof PrismaClient`. */
const esClienteCompleto = (tx: unknown): boolean => typeof (tx as { $transaction?: unknown } | null)?.$transaction === "function";

export async function insertarSimulacion(tx: TxGuardado, fila: FilaValidada, usuarioId: string): Promise<SimulacionInsertada> {
  // D-038 ALTO-1: antes de tocar `tx` y de revisar la fila, solo la transacción de `enFotoYGuardar`. Un TypeError (mal uso del código, no una fila inválida), con mensaje fijo.
  if (esClienteCompleto(tx)) throw new TypeError("insertarSimulacion solo escribe con la transacción de enFotoYGuardar, nunca con un cliente de base.");
  // D-038 A1: antes de tocar `tx`, la fila debe ser la que devolvió `armarFila` (validada, con columnas derivadas de las partes jsonb).
  if (!esFilaValidada(fila)) throw new ErrorFilaSimulacion("FORMA", "fila");
  return tx.simulacionGuardada.create({
    data: {
      usuarioId,
      instrumentoId: fila.instrumentoId,
      nemotecnico: fila.nemotecnico,
      lado: fila.lado,
      cantidad: fila.cantidad,
      precioLimite: fila.precioLimite,
      comisionista: fila.comisionista,
      saldo: fila.saldo,
      fuentePrecio: fila.fuentePrecio,
      precioUsado: fila.precioUsado,
      semilla: fila.semilla,
      trayectorias: fila.trayectorias,
      huella: fila.huella,
      formato: fila.formato,
      entradas: comoJson(fila.entradas),
      precio: comoJson(fila.precio),
      versiones: comoJson(fila.versiones),
      resultado: comoJson(fila.resultado),
    },
    select: { numero: true, creadaEn: true },
  });
}
