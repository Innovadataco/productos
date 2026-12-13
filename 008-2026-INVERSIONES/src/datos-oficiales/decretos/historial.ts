/**
 * El historial de versiones de los decretos para /edicion/decretos (D1): SOLO LECTURA, con `select` explícito (nunca la fila
 * cruda, que está cifrada, ni el correo de nadie). Cada versión sale con su especie y «Por»: quien la registró
 * (`registradoPorId`) o, en lo anterior al formulario (la columna es nula y la tabla no se rellena), quien cargó su fila
 * cruda; si tampoco se sabe, nulo. Las versiones de un decreto salen juntas y en orden.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import type { TipoDecreto } from "./filas";
import type { MonedaDecreto } from "./moneda";

export interface VersionLeida {
  readonly id: string;
  readonly instrumentoId: string;
  readonly nemotecnico: string;
  readonly tipo: TipoDecreto;
  readonly fechaAnuncio: Date;
  readonly cuota: number;
  readonly version: number;
  readonly valorPorAccion: Prisma.Decimal;
  /** DIV-USD: la moneda del valor; en USD no se convierte. */
  readonly moneda: MonedaDecreto;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
  readonly referenciaOficial: string;
  readonly nota: string | null;
  readonly anulada: boolean;
  readonly registradoEn: Date;
  readonly reemplazadoEn: Date | null;
  /** El rol de quien registró la versión; null si no se sabe. */
  readonly por: string | null;
}

/** Un tope generoso: es el libro de un solo dueño; evita leer sin límite. */
export const MAX_VERSIONES_HISTORIAL = 600;

const SELECCION = {
  id: true, instrumentoId: true, tipo: true, fechaAnuncio: true, cuota: true, version: true, valorPorAccion: true, moneda: true, fechaEx: true, fechaPago: true,
  referenciaOficial: true, nota: true, anulada: true, registradoEn: true, reemplazadoEn: true,
  instrumento: { select: { nemotecnico: true } },
  registradoPor: { select: { rol: true } },
  filaFuente: { select: { primeraCarga: { select: { cargadoPor: { select: { rol: true } } } } } },
} as const;

export async function leerHistorial(db: Pick<PrismaClient, "dividendoDecretado">): Promise<readonly VersionLeida[]> {
  const filas = await db.dividendoDecretado.findMany({
    select: SELECCION,
    orderBy: [{ fechaAnuncio: "desc" }, { instrumentoId: "asc" }, { tipo: "asc" }, { cuota: "asc" }, { version: "asc" }],
    take: MAX_VERSIONES_HISTORIAL,
  });
  return filas.map(({ instrumento, registradoPor, filaFuente, tipo, ...f }) => ({
    ...f,
    tipo: tipo as TipoDecreto,
    nemotecnico: instrumento.nemotecnico ?? "",
    por: registradoPor?.rol ?? filaFuente?.primeraCarga.cargadoPor.rol ?? null,
  }));
}
