/**
 * El precio VIGENTE de una barra intradía: el de su última corrección registrada (la de mayor `secuencia`), o el de la barra si no tiene.
 * Las barras de `precio_intradia` son de solo inserción y no se tocan: el pedido final de las 17:10 COT registra aparte, en
 * `correccion_precio_intradia`, el precio que Yahoo publica después. Este es el ÚNICO sitio donde se escribe esa unión: `leer.ts` (la app),
 * `alertas/leer-entrada.ts` (el motor) y la lectura del propio pedido final la reutilizan. Es solo lectura; el candado
 * tests/unit/precios/intradia-vigente.test.ts vigila que nadie más repita el SQL.
 */
import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * La unión con la última corrección de cada barra; la barra va con el alias `p` y la corrección queda en `v` (precio y secuencia). LEFT JOIN
 * LATERAL con ORDER BY secuencia DESC LIMIT 1: usa el índice único (precioIntradiaId, secuencia) y no multiplica filas.
 */
export const UNION_VIGENTE = Prisma.sql`LEFT JOIN LATERAL (
    SELECT c."precio", c."secuencia" FROM "correccion_precio_intradia" c WHERE c."precioIntradiaId" = p."id" ORDER BY c."secuencia" DESC LIMIT 1
  ) v ON true`;

/** El precio vigente de la barra `p`: el de su última corrección (`v`) o el suyo. */
export const PRECIO_VIGENTE = Prisma.sql`COALESCE(v."precio", p."precio")`;

/** La secuencia de la última corrección de la barra `p`: 0 si no tiene. */
export const SECUENCIA_VIGENTE = Prisma.sql`COALESCE(v."secuencia", 0)`;

/** Una barra de hoy con su precio vigente y la secuencia de su última corrección (0 si no tiene). */
export interface BarraDelDia {
  readonly id: string;
  readonly instante: Date;
  readonly precio: Prisma.Decimal;
  readonly secuencia: number;
}

const DESFASE_COLOMBIA_MS = 5 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

/** Las barras de Yahoo de la especie en el día de Colombia `hoy` (medianoche UTC de su fecha), de la más vieja a la más nueva, con su precio vigente. */
export async function leerVigentesDelDia(db: Pick<PrismaClient, "$queryRaw">, instrumentoId: string, hoy: Date): Promise<BarraDelDia[]> {
  const desde = new Date(hoy.getTime() + DESFASE_COLOMBIA_MS);
  const hasta = new Date(desde.getTime() + DIA_MS);
  const filas = await db.$queryRaw<Array<{ id: string; instante: Date; precio: Prisma.Decimal; secuencia: number | bigint }>>(Prisma.sql`
    SELECT p."id", p."instante", ${PRECIO_VIGENTE} AS "precio", ${SECUENCIA_VIGENTE} AS "secuencia"
    FROM "precio_intradia" p ${UNION_VIGENTE}
    WHERE p."instrumentoId" = ${instrumentoId} AND p."fuente" = 'yahoo' AND p."instante" >= ${desde} AND p."instante" < ${hasta}
    ORDER BY p."instante"`);
  return filas.map((f) => ({ id: f.id, instante: f.instante, precio: f.precio, secuencia: Number(f.secuencia) }));
}

/** De dónde salió el punto de Yahoo: la barra de 1 minuto (`precio_intradia`) o el último negocio de la meta (`precio_negocio`). */
export type OrigenBarraYahoo = "BARRA" | "NEGOCIO";

/**
 * Un punto de Yahoo leído por su instante, con TODO de la base: el precio vigente y el original (el de la barra antes de sus correcciones),
 * la hora del punto, cuándo se trajo, si llegó con retraso y la secuencia de su última corrección (0 si no tiene o es un negocio).
 */
export interface BarraYahooLeida {
  readonly origenYahoo: OrigenBarraYahoo;
  readonly precioVigente: Prisma.Decimal;
  readonly precioOriginal: Prisma.Decimal;
  readonly instante: Date;
  readonly traidoEn: Date;
  readonly conRetraso: boolean;
  readonly secuencia: number;
}

const MINUTO_MS = 60_000;
/** La fuente de las barras y la del último negocio de la meta (la única que acepta la base en `precio_negocio`). */
const FUENTE_BARRA = "yahoo";
const FUENTE_NEGOCIO = "yahoo:negocio";

/**
 * El punto de Yahoo de una especie en un instante al minuto: primero la BARRA, por su llave única (especie, instante, yahoo), con el precio
 * vigente tras sus correcciones; si no hay barra, el NEGOCIO de ese minuto (su hora trae segundos: el último del minuto). Null si no está en
 * ninguna, o si el instante no es un minuto exacto (nada que buscar). Solo lectura, por la conexión que reciba (sirve dentro de una foto).
 */
export async function leerBarraYahoo(db: Pick<PrismaClient, "$queryRaw">, instrumentoId: string, instante: Date): Promise<BarraYahooLeida | null> {
  const ms = instante.getTime();
  if (Number.isNaN(ms) || ms % MINUTO_MS !== 0) return null;
  const barras = await db.$queryRaw<Array<{ precioVigente: Prisma.Decimal; precioOriginal: Prisma.Decimal; instante: Date; traidoEn: Date; conRetraso: boolean; secuencia: number | bigint }>>(Prisma.sql`
    SELECT ${PRECIO_VIGENTE} AS "precioVigente", p."precio" AS "precioOriginal", p."instante", p."traidoEn", p."conRetraso", ${SECUENCIA_VIGENTE} AS "secuencia"
    FROM "precio_intradia" p ${UNION_VIGENTE}
    WHERE p."instrumentoId" = ${instrumentoId} AND p."fuente" = ${FUENTE_BARRA} AND p."instante" = ${instante}`);
  const barra = barras[0];
  if (barra !== undefined) return { origenYahoo: "BARRA", ...barra, secuencia: Number(barra.secuencia) };
  const hasta = new Date(ms + MINUTO_MS);
  const negocios = await db.$queryRaw<Array<{ precio: Prisma.Decimal; instante: Date; traidoEn: Date }>>(Prisma.sql`
    SELECT n."precio", n."instante", n."traidoEn"
    FROM "precio_negocio" n
    WHERE n."instrumentoId" = ${instrumentoId} AND n."fuente" = ${FUENTE_NEGOCIO} AND n."instante" >= ${instante} AND n."instante" < ${hasta}
    ORDER BY n."instante" DESC LIMIT 1`);
  const negocio = negocios[0];
  // Todo lo de Yahoo trae retraso y el negocio no guarda la marca: se lee como verdadero (como dice el modelo).
  return negocio === undefined ? null : { origenYahoo: "NEGOCIO", precioVigente: negocio.precio, precioOriginal: negocio.precio, instante: negocio.instante, traidoEn: negocio.traidoEn, conRetraso: true, secuencia: 0 };
}
