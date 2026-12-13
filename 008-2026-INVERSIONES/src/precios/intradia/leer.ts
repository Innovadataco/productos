/**
 * Lectores de los precios intradía, para la app y para las alertas (solo lectura: la app corre como inv_app, que no escribe
 * esta tabla). Cada precio trae su instante (la hora de la barra), su fuente y si Yahoo la marcó con retraso: nunca se
 * presenta como de ahora. Los días son los de Colombia (UTC−5). El precio es el VIGENTE de la barra: el de su última corrección registrada del
 * pedido final, o el suyo si no tiene (`vigente.ts`); la barra original no se toca.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { PRECIO_VIGENTE, UNION_VIGENTE } from "./vigente";

export interface PrecioIntradiaLeido {
  readonly instante: Date;
  readonly precio: Prisma.Decimal;
  readonly fuente: string;
  readonly conRetraso: boolean;
}

/**
 * La tabla es de solo inserción: las filas de Yahoo guardadas antes de la corrección dicen `conRetraso` falso aunque lo tenían.
 * Al leer, una fila de fuente `yahoo` cuenta siempre como con retraso; las demás fuentes, tal cual.
 */
export const conRetrasoLeido = (fuente: string, conRetraso: boolean): boolean => fuente === "yahoo" || conRetraso;
const corregida = (f: PrecioIntradiaLeido): PrecioIntradiaLeido => ({ ...f, conRetraso: conRetrasoLeido(f.fuente, f.conRetraso) });

const DIA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DESFASE_COT_MS = 5 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

/** La barra más reciente de la especie, o null si no hay ninguna. Se elige la barra y luego se une con su última corrección (una sola unión). */
export async function ultimoPrecioIntradia(db: Pick<PrismaClient, "$queryRaw">, instrumentoId: string): Promise<PrecioIntradiaLeido | null> {
  const filas = await db.$queryRaw<PrecioIntradiaLeido[]>(Prisma.sql`
    SELECT p."instante", ${PRECIO_VIGENTE} AS "precio", p."fuente", p."conRetraso"
    FROM (SELECT "id", "instante", "precio", "fuente", "conRetraso" FROM "precio_intradia" WHERE "instrumentoId" = ${instrumentoId} ORDER BY "instante" DESC LIMIT 1) p
    ${UNION_VIGENTE}`);
  const fila = filas[0];
  return fila === undefined ? null : corregida(fila);
}

/** Las barras de la especie en un día de Colombia (`AAAA-MM-DD`), de la más vieja a la más nueva. Un día mal escrito lanza RangeError. */
export async function preciosDelDia(db: Pick<PrismaClient, "$queryRaw">, instrumentoId: string, dia: string): Promise<PrecioIntradiaLeido[]> {
  const m = DIA_RE.exec(dia);
  const inicioUtc = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Number.NaN;
  if (Number.isNaN(inicioUtc) || new Date(inicioUtc).toISOString().slice(0, 10) !== dia) throw new RangeError("preciosDelDia: el día debe ser AAAA-MM-DD");
  const desde = new Date(inicioUtc + DESFASE_COT_MS);
  const hasta = new Date(desde.getTime() + DIA_MS);
  const filas = await db.$queryRaw<PrecioIntradiaLeido[]>(Prisma.sql`
    SELECT p."instante", ${PRECIO_VIGENTE} AS "precio", p."fuente", p."conRetraso"
    FROM "precio_intradia" p ${UNION_VIGENTE}
    WHERE p."instrumentoId" = ${instrumentoId} AND p."instante" >= ${desde} AND p."instante" < ${hasta}
    ORDER BY p."instante" ASC`);
  return filas.map(corregida);
}
