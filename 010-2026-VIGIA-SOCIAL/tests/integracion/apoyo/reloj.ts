/**
 * Los intentos se cuentan por hora del reloj de la base. Lo que tiene que caer en una sola fila espera, si la hora está
 * por cambiar, a que cambie: así la prueba no depende de cuándo se corra y exige lo mismo.
 */
import type { PrismaClient } from "@prisma/client";

const MS_POR_SEGUNDO = 1_000;
/** Pasado el cambio, un poco más: el temporizador puede despertar antes que el reloj de la base. */
const HOLGURA_MS = 500;

export const esperaParaNoPartirLaHora = (faltanSeg: number, margenSeg: number): number =>
  faltanSeg >= margenSeg ? 0 : Math.ceil(faltanSeg * MS_POR_SEGUNDO) + HOLGURA_MS;

/** Al volver, a la hora en curso le quedan al menos `margenSeg` segundos. */
export async function conHoraPorDelante(db: PrismaClient, margenSeg: number): Promise<void> {
  const [fila] = await db.$queryRaw<Array<{ faltan: number }>>`
    SELECT extract(epoch FROM date_trunc('hour', clock_timestamp()) + interval '1 hour' - clock_timestamp())::float8 AS faltan`;
  const espera = esperaParaNoPartirLaHora(fila!.faltan, margenSeg);
  if (espera > 0) await new Promise((seguir) => setTimeout(seguir, espera));
}
