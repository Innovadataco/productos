/** La llave vigente del cliente de una transacción. La leen el agente y la web. */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

export interface LlaveGuardada {
  readonly version: number;
  readonly sobre: unknown;
}

export class ErrorSinLlaveVigente extends ErrorMostrable {
  constructor() {
    super("El cliente no tiene una llave vigente.");
    this.name = "ErrorSinLlaveVigente";
  }
}

/** La vigente del cliente de la transacción. */
export async function leerLlave(tx: Transaccion): Promise<LlaveGuardada> {
  const [fila] = await tx.$queryRaw<LlaveGuardada[]>`
    SELECT version, sobre FROM llave_cliente WHERE sobre IS NOT NULL ORDER BY version DESC LIMIT 1`;
  if (!fila) throw new ErrorSinLlaveVigente();
  return fila;
}

/** `null` en vez de lanzar, para quien puede seguir sin ella. */
export async function llaveSiHay(tx: Transaccion): Promise<LlaveGuardada | null> {
  try {
    return await leerLlave(tx);
  } catch (error) {
    if (error instanceof ErrorSinLlaveVigente) return null;
    throw error;
  }
}
