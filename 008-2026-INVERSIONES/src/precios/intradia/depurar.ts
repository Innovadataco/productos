/**
 * La retención de los precios intradía (el job de depuración del servicio de precios: una vez al día, antes del primer ciclo).
 * Borra lo de más de `retencionDias` días de precio_intradia, de correccion_precio_intradia y de precio_negocio. Es lo único que las borra (las tablas son de solo inserción: su
 * disparador, inv_precio_intradia_retiro, inv_correccion_precio_intradia_retiro o inv_precio_negocio_retiro, solo deja borrar filas de más de 60 días, así que la retención mínima es 60: eso son
 * siempre al menos 30 días hábiles de la BVC). El corte lleva una hora de margen por si el reloj del servicio y el de la base
 * no coinciden: nunca pide borrar algo que la base no deje. Candado: tests/unit/precios/intradia-camino-unico.test.ts.
 */
import type { PrismaClient } from "@prisma/client";

export const RETENCION_MINIMA_DIAS = 60;
const DIA_MS = 24 * 60 * 60 * 1000;
const MARGEN_RELOJ_MS = 60 * 60 * 1000;

/**
 * Borra las correcciones, las barras y los negocios de más de `retencionDias` días y devuelve cuántas filas en total. Con menos de 60 días se niega
 * antes de tocar la base. Una sola transacción y en este orden: la llave de las correcciones a su barra es RESTRICT, así que primero salen las
 * correcciones (su corte es el instante de la barra) y después las barras; si algo falla, no queda nada a medias.
 */
export async function depurarIntradia(db: Pick<PrismaClient, "$transaction">, ahora: Date, retencionDias: number): Promise<number> {
  if (!Number.isInteger(retencionDias) || retencionDias < RETENCION_MINIMA_DIAS) {
    throw new RangeError(`depurarIntradia: la retención mínima es de ${RETENCION_MINIMA_DIAS} días`);
  }
  const corte = new Date(ahora.getTime() - retencionDias * DIA_MS - MARGEN_RELOJ_MS);
  return db.$transaction(async (tx) => {
    const correcciones = await tx.correccionPrecioIntradia.deleteMany({ where: { instante: { lt: corte } } });
    const barras = await tx.precioIntradia.deleteMany({ where: { instante: { lt: corte } } });
    const negocios = await tx.precioNegocio.deleteMany({ where: { instante: { lt: corte } } });
    return correcciones.count + barras.count + negocios.count;
  });
}
