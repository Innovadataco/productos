/**
 * Esperar poco lo que otra transacción tiene, y reconocer que fue eso. Lo usan los comandos y el ciclo de borrar.
 */
import type { Transaccion } from "./con-cliente";

/** `lock_not_available` de PostgreSQL. */
const CANDADO_OCUPADO = "55P03";
/** El de Prisma para una consulta en crudo que falló en la base. */
const CONSULTA_EN_CRUDO_FALLIDA = "P2010";

/** El código de PostgreSQL llega en `meta.code`; si un P2010 no lo trae, se lee de su mensaje. */
export function esCandadoOcupado(error: unknown): boolean {
  const { code, meta, message } = (error ?? {}) as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  if (meta?.code !== undefined) return meta.code === CANDADO_OCUPADO;
  return code === CONSULTA_EN_CRUDO_FALLIDA && String(message).includes(`Code: \`${CANDADO_OCUPADO}\``);
}

/**
 * Se llama antes de tomar el primer candado. Vale solo para esa transacción y es por cada espera, no por todo el
 * trabajo. Menos que el plazo de la transacción: así falla por el candado, que dice qué pasó, y no por ella.
 */
export async function ponerPlazoDeCandado(tx: Transaccion): Promise<void> {
  await tx.$queryRaw`SET LOCAL lock_timeout = '2s'`;
}
