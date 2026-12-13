/**
 * El camino ÚNICO de escritura de precio_intradia, de precio_negocio y de correccion_precio_intradia (con `depurar.ts`, que solo borra la retención): guarda las barras de 1
 * minuto de una especie sin duplicar. `createMany` con `skipDuplicates` es un INSERT … ON CONFLICT DO NOTHING sobre el índice
 * único (especie, instante, fuente): traer la misma barra otra vez no escribe nada y la primera que llegó se queda. La hora
 * de traída y los topes los pone la base (disparador inv_precio_intradia_insercion). Candado:
 * tests/unit/precios/intradia-camino-unico.test.ts.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { esDeHoyCot } from "./dia-cot";
import type { BarraIntradia, NegocioIntradia } from "./yahoo";

/** Fuente de las barras: Yahoo. Es la única que acepta la base. */
export const FUENTE_INTRADIA = "yahoo";

const DIA_MS = 24 * 60 * 60 * 1000;
/** El disparador rechaza lo de más de un día y lo del futuro; el filtro deja un minuto de margen por si los relojes no coinciden. */
const MARGEN_RELOJ_MS = 60_000;

/**
 * Guarda las barras de una especie y devuelve cuántas eran nuevas. Antes del INSERT descarta las de más de un día (y las del
 * futuro): el disparador de la base rechazaría la fila y tumbaría el INSERT de TODA la especie.
 */
export async function guardarBarras(
  db: Pick<PrismaClient, "precioIntradia">,
  instrumentoId: string,
  barras: readonly BarraIntradia[],
  conRetraso: boolean,
  ahora: Date = new Date(),
): Promise<number> {
  const validas = barras.filter((b) => b.instante.getTime() >= ahora.getTime() - DIA_MS + MARGEN_RELOJ_MS && b.instante.getTime() <= ahora.getTime());
  if (validas.length === 0) return 0;
  const r = await db.precioIntradia.createMany({
    data: validas.map((b) => ({ instrumentoId, instante: b.instante, precio: new Prisma.Decimal(b.precio), fuente: FUENTE_INTRADIA, conRetraso })),
    skipDuplicates: true,
  });
  return r.count;
}

/** Fuente del último negocio de la meta de Yahoo. Es la única que acepta la base en precio_negocio. */
export const FUENTE_NEGOCIO = "yahoo:negocio";

/**
 * Guarda el último negocio de la meta de una especie y devuelve cuántos eran nuevos (0 o 1): el mismo instante otra vez no escribe
 * nada y el primero que llegó se queda. Antes del INSERT descarta el que no es de hoy en Colombia o es del futuro: el disparador de la
 * base rechazaría la fila (el filtro es `esDeHoyCot`).
 */
export async function guardarNegocio(db: Pick<PrismaClient, "precioNegocio">, instrumentoId: string, negocio: NegocioIntradia, ahora: Date = new Date()): Promise<number> {
  if (!esDeHoyCot(negocio.instante, ahora)) return 0;
  const r = await db.precioNegocio.createMany({
    data: [{ instrumentoId, instante: negocio.instante, precio: new Prisma.Decimal(negocio.precio), fuente: FUENTE_NEGOCIO }],
    skipDuplicates: true,
  });
  return r.count;
}

/** Una corrección registrada: el precio nuevo de una barra ya guardada, encadenado al vigente. */
export interface CorreccionAGuardar {
  readonly precioIntradiaId: string;
  readonly instante: Date;
  readonly secuencia: number;
  readonly precioAnterior: string;
  readonly precio: string;
}

/** La fuente de las correcciones: Yahoo. Es la única que acepta la base. */
export const FUENTE_CORRECCION = "yahoo";

/**
 * Guarda las correcciones de UNA especie y devuelve cuántas. Es una sola sentencia (un INSERT de varias filas): entra todo o no entra nada.
 * Sin ON CONFLICT: un duplicado o una cadena rota es un rechazo de la base (la secuencia es la siguiente de la barra y `precioAnterior` el
 * vigente, que la base verifica), no algo que se ignore. La hora de observación la pone la base. Si la base rechaza, el error sube y el
 * ciclo lo manda a `fallidas` (CORRECCION_RECHAZADA) sin tocar a las demás especies.
 */
export async function guardarCorrecciones(db: Pick<PrismaClient, "correccionPrecioIntradia">, correcciones: readonly CorreccionAGuardar[]): Promise<number> {
  if (correcciones.length === 0) return 0;
  const r = await db.correccionPrecioIntradia.createMany({
    data: correcciones.map((c) => ({
      precioIntradiaId: c.precioIntradiaId,
      instante: c.instante,
      secuencia: c.secuencia,
      precioAnterior: new Prisma.Decimal(c.precioAnterior),
      precio: new Prisma.Decimal(c.precio),
      fuente: FUENTE_CORRECCION,
    })),
  });
  return r.count;
}
