/**
 * El plazo de los candados de un comando y su traducción: si otra operación retiene lo que necesita, falla pronto, sin
 * cambiar nada, y se puede repetir.
 */
import type { Transaccion } from "@/db/con-cliente";
import { ErrorComando } from "./errores";

export const CUENTAS_OCUPADAS =
  "Hay otra operación en curso sobre las cuentas: no se cambió nada. Repita en unos segundos. " +
  "Si vuelve a pasar, siga «Comando ocupado» en AGENTS.md.";

/** `lock_not_available` de PostgreSQL. */
const CANDADO_OCUPADO = "55P03";
/** El de Prisma para una consulta en crudo que falló en la base. */
const CONSULTA_EN_CRUDO_FALLIDA = "P2010";

/** El código de PostgreSQL llega en `meta.code`; si un P2010 no lo trae, se lee de su mensaje. */
function esCandadoOcupado(error: unknown): boolean {
  const { code, meta, message } = (error ?? {}) as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  if (meta?.code !== undefined) return meta.code === CANDADO_OCUPADO;
  return code === CONSULTA_EN_CRUDO_FALLIDA && String(message).includes(`Code: \`${CANDADO_OCUPADO}\``);
}

/**
 * Se llama antes de tomar el primer candado. Vale solo para esa transacción y es por cada espera, no por todo el
 * comando. Menos que el plazo de la transacción: así falla por el candado, que dice qué pasó.
 */
export async function ponerPlazoDeCandado(tx: Transaccion): Promise<void> {
  await tx.$queryRaw`SET LOCAL lock_timeout = '2s'`;
}

export async function traduciendoOcupado<T>(trabajo: () => Promise<T>, mensaje: string = CUENTAS_OCUPADAS): Promise<T> {
  try {
    return await trabajo();
  } catch (error) {
    if (!esCandadoOcupado(error)) throw error;
    throw new ErrorComando(mensaje);
  }
}
