/**
 * INV-SPEC-18 · F3b · Lo que el recálculo de los esperados lee de los decretos y lo que ya está guardado. SOLO lectura, con las columnas mínimas
 * (`select` explícito: nunca la fila cruda cifrada) y NUNCA de Yahoo: los esperados salen de los decretos vigentes (candado sin-yahoo).
 * - Los decretos se leen con DOS consultas, una por moneda (DECRETOS_EN_PESOS y DECRETOS_EN_USD): una cifra en pesos nunca mezcla monedas
 *   (candado lecturas-esperados). La tercera lee los ANULADOS vigentes SIN moneda a propósito (su razón, en la lista corta del candado de
 *   decretos en USD): un anulado no afirma ningún monto, solo hace falta saber que la clave existe para retirar su esperado.
 * - `leerEsperados` entrega los VIGENTES de esas especies tal como los entiende `planificar` (EsperadoGuardado): montos y tasa como Decimal exacto,
 *   `cantidad` como bigint y las etiquetas reconstruidas desde `provisional`, `trmDesde` y `retencionOrigen` (no se guardan).
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { DECRETOS_EN_PESOS, DECRETOS_EN_USD } from "../datos-oficiales/decretos/vigentes";
import type { EsperadoGuardado } from "./planificar";
import { PROVISIONAL_SIN_TRM, RETENCION_POR_CONFIRMAR, etiquetaProvisional } from "./textos";
import { TIPO_ESPERADO, type DecretoDeEsperado, type MotivoRevisarEsperado, type OrigenRetencion } from "./tipos";

export type LectorEsperados = PrismaClient | Prisma.TransactionClient;

const SELECCION_DECRETO = {
  id: true, instrumentoId: true, tipo: true, cuota: true, fechaAnuncio: true, valorPorAccion: true, moneda: true,
  fechaEx: true, fechaPago: true, version: true, anulada: true, reemplazadoEn: true,
} as const satisfies Prisma.DividendoDecretadoSelect;

const ORDEN_DECRETO = [{ instrumentoId: "asc" }, { fechaAnuncio: "asc" }, { cuota: "asc" }, { id: "asc" }] as const satisfies Prisma.DividendoDecretadoOrderByWithRelationInput[];

export interface DecretosParaEsperados {
  /** Vigentes y no anulados, en pesos y en dólares (cada moneda por su consulta). */
  readonly vigentes: readonly DecretoDeEsperado[];
  /** Vigentes anulados, de cualquier moneda. */
  readonly anulados: readonly DecretoDeEsperado[];
}

/** Con `instrumentoIds`, solo esas especies; sin él, todas las que tienen decreto. La fracción de una escisión nunca es un esperado (CHECK de la tabla). */
export async function leerDecretosParaEsperados(db: LectorEsperados, instrumentoIds?: readonly string[]): Promise<DecretosParaEsperados> {
  const especies = instrumentoIds === undefined ? {} : { instrumentoId: { in: [...instrumentoIds] } };
  const enPesos = await db.dividendoDecretado.findMany({
    where: { ...especies, tipo: { not: "FRACCION_ESCISION" }, ...DECRETOS_EN_PESOS }, select: SELECCION_DECRETO, orderBy: [...ORDEN_DECRETO],
  });
  const enUsd = await db.dividendoDecretado.findMany({
    where: { ...especies, tipo: { not: "FRACCION_ESCISION" }, ...DECRETOS_EN_USD }, select: SELECCION_DECRETO, orderBy: [...ORDEN_DECRETO],
  });
  const anulados = await db.dividendoDecretado.findMany({
    where: { ...especies, tipo: { not: "FRACCION_ESCISION" }, reemplazadoEn: null, anulada: true }, select: SELECCION_DECRETO, orderBy: [...ORDEN_DECRETO],
  });
  return { vigentes: [...enPesos, ...enUsd], anulados };
}

// ───────────── Los esperados guardados ─────────────

const SELECCION_ESPERADO = {
  clave: true, version: true, estado: true, motivo: true, instrumentoId: true, tipoDividendo: true, fechaAnuncio: true, cuota: true,
  decretoId: true, decretoVersion: true, monedaDecreto: true, valorPorAccion: true, fechaDerecho: true, fechaPago: true, cantidad: true,
  cantidadFija: true, bruto: true, brutoCop: true, retencionCop: true, netoCop: true, retencionOrigen: true, retencionTasa: true,
  trmValor: true, trmDesde: true, provisional: true, calculadoEn: true,
} as const satisfies Prisma.MovimientoEsperadoSelect;

type FilaEsperado = Prisma.MovimientoEsperadoGetPayload<{ select: typeof SELECCION_ESPERADO }>;

/** Las etiquetas que `calcularEsperado` pone en un ESPERADO; fuera de ESPERADO no se afirma nada y no hay ninguna. */
function etiquetasDe(f: FilaEsperado): readonly string[] {
  if (f.estado !== "ESPERADO") return [];
  return [
    ...(f.provisional ? [f.trmDesde === null ? PROVISIONAL_SIN_TRM : etiquetaProvisional(f.trmDesde)] : []),
    ...(f.retencionOrigen === "SIN_DATO" ? [RETENCION_POR_CONFIRMAR] : []),
  ];
}

/** Un esperado guardado tal como se lee: además de lo que `planificar` entiende, cuándo se calculó (lo pone la base; la pantalla lo muestra). */
export type EsperadoLeido = EsperadoGuardado & { readonly calculadoEn: Date };

const aGuardado = (f: FilaEsperado): EsperadoLeido => ({
  ...f,
  motivo: f.motivo as MotivoRevisarEsperado | null,
  retencionOrigen: f.retencionOrigen as OrigenRetencion,
  etiquetas: etiquetasDe(f),
});

/** Los esperados VIGENTES (reemplazadoEn nulo) de esas especies; sin especies, ninguno. */
export async function leerEsperados(db: LectorEsperados, instrumentoIds: readonly string[]): Promise<readonly EsperadoLeido[]> {
  if (instrumentoIds.length === 0) return [];
  const filas = await db.movimientoEsperado.findMany({
    where: { tipo: { equals: TIPO_ESPERADO }, reemplazadoEn: null, instrumentoId: { in: [...instrumentoIds] } },
    select: SELECCION_ESPERADO,
    orderBy: [{ instrumentoId: "asc" }, { clave: "asc" }],
  });
  return filas.map(aGuardado);
}
