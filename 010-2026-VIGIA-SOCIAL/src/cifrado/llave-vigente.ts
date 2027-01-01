/** La llave vigente del cliente de una transacción. La leen el agente y la web. */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorMostrable } from "@/errores";

export interface LlaveGuardada {
  readonly version: number;
  readonly sobre: unknown;
  /** La versión de la clave maestra que la envuelve, según la columna: se sabe aunque el sobre esté roto. */
  readonly kidMaestra: string;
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
    SELECT version, sobre, kid_maestra AS "kidMaestra" FROM llave_cliente WHERE sobre IS NOT NULL ORDER BY version DESC LIMIT 1`;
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
