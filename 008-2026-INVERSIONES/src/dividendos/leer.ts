import "server-only";
/**
 * Lo que lee /dividendos: solo lectura, con `select` explícito (nunca la fila de origen cifrada ni el encargo). Arma la entrada de las funciones
 * puras de src/dividendos/:
 * - el COSTO es el del tablero: `costoVivo` de `posiciones()` (src/lotes/posiciones.ts: lo que queda de cada lote, sin comisiones); las especies
 *   con salidas que no cuadran quedan fuera y se informan (`sinCosto`);
 * - lo cobrado: los dividendos de Trii (sin la fracción de escisión, que no es dinero) y los decretos que cuentan (vigentes y no anulados:
 *   `DECRETOS_EN_PESOS`: los de USD no se convierten y no entran a ninguna cuenta en pesos; se leen aparte, `DECRETOS_EN_USD`, para mostrarlos);
 * - la tenencia de cada especie (órdenes aprobadas y lotes de escisión: `movimientosDeEspecies`), para las acciones de un día;
 * - el historial de Yahoo (dividendo_yahoo): cada lectura pide TOPE_FILAS + 1 y, si se pasa, corta y AVISA (`avisos`), nunca en silencio.
 * La app lo corre como inv_app: lee con el SELECT general (docker/migrador/privilegios.sql); no escribe nada.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { DECRETOS_EN_PESOS, DECRETOS_EN_USD } from "../datos-oficiales/decretos/vigentes";
import { posiciones } from "../lotes/posiciones";
import { movimientosDeEspecies } from "../plan/resultados-lote";
import type { MovimientoTenencia } from "../plan/tenencia";
import type { DecretoEntrada, DecretoEnUsdEntrada, FilaYahoo, PagoCobrado } from "./tipos";
import { acotar, avisoDeTope, TOPE_FILAS } from "./tope";
import { TIPO_FRACCION_ESCISION } from "./tipos";

export interface EntradaPanel {
  /** Id de la especie → nemotécnico. */
  readonly nemotecnicos: ReadonlyMap<string, string>;
  /** Id → costo vivo, de las especies con posición completa. */
  readonly costos: ReadonlyMap<string, Prisma.Decimal>;
  /** Nemotécnicos de las especies que el tablero deja fuera hasta resolverse (salidas sin asignar). */
  readonly sinCosto: readonly string[];
  readonly cobrados: readonly PagoCobrado[];
  readonly decretos: readonly DecretoEntrada[];
  /** Los decretos en USD (DIV-USD): aparte, en dólares, sin convertir; solo se muestran. */
  readonly decretosEnUsd: readonly DecretoEnUsdEntrada[];
  readonly movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>;
  readonly yahoo: readonly FilaYahoo[];
  /** Avisos de la lectura: se pasó un tope de filas. */
  readonly avisos: readonly string[];
}

export async function leerEntradaPanel(db: PrismaClient, hoy: Date): Promise<EntradaPanel> {
  const [pos, especies, pagos, decretos, decretosUsd, filasYahoo] = await Promise.all([
    posiciones(db),
    db.instrumento.findMany({ where: { tipo: "ACCION", OR: [{ lotes: { some: {} } }, { dividendos: { some: {} } }, { dividendosYahoo: { some: {} } }, { dividendosDecretados: { some: {} } }] }, select: { id: true, nemotecnico: true } }),
    db.dividendo.findMany({
      where: { tipo: { not: TIPO_FRACCION_ESCISION } },
      select: { instrumentoId: true, tipo: true, fechaPago: true, montoNeto: true },
      orderBy: [{ fechaPago: "asc" }, { id: "asc" }],
      take: TOPE_FILAS + 1,
    }),
    db.dividendoDecretado.findMany({
      where: { ...DECRETOS_EN_PESOS },
      select: { id: true, instrumentoId: true, cuota: true, valorPorAccion: true, fechaAnuncio: true, fechaEx: true, fechaPago: true },
      orderBy: [{ instrumentoId: "asc" }, { fechaPago: "asc" }, { cuota: "asc" }, { id: "asc" }],
      take: TOPE_FILAS + 1,
    }),
    db.dividendoDecretado.findMany({
      where: { ...DECRETOS_EN_USD },
      select: { id: true, instrumentoId: true, cuota: true, valorPorAccion: true, fechaAnuncio: true, fechaEx: true, fechaPago: true },
      orderBy: [{ instrumentoId: "asc" }, { fechaPago: "asc" }, { cuota: "asc" }, { id: "asc" }],
      take: TOPE_FILAS + 1,
    }),
    db.dividendoYahoo.findMany({
      select: { instrumentoId: true, instante: true, valor: true, traidoEn: true },
      orderBy: [{ instante: "desc" }, { traidoEn: "desc" }, { id: "desc" }],
      take: TOPE_FILAS + 1,
    }),
  ]);
  const nemotecnicos = new Map(especies.flatMap((e) => (e.nemotecnico === null ? [] : [[e.id, e.nemotecnico] as const])));
  const movimientos = await movimientosDeEspecies(db, [...nemotecnicos.keys()], hoy);
  const incompletas = new Set(pos.especiesIncompletas);
  const sinCosto = [...incompletas].flatMap((id) => nemotecnicos.get(id) ?? []).sort();
  const lecturas = [
    { nombre: "dividendos cobrados", ...acotar(pagos, TOPE_FILAS) },
    { nombre: "decretos", ...acotar(decretos, TOPE_FILAS) },
    { nombre: "dividendos de Yahoo", ...acotar(filasYahoo, TOPE_FILAS) },
    { nombre: "decretos en USD", ...acotar(decretosUsd, TOPE_FILAS) },
  ] as const;
  return {
    nemotecnicos,
    costos: new Map(pos.posiciones.map((p) => [p.instrumentoId, p.costoVivo] as const)),
    sinCosto,
    cobrados: lecturas[0].filas,
    decretos: lecturas[1].filas,
    // El valor sale de la base con el nombre de las columnas de pesos; aquí se renombra: en esta lista es dólares y no se suma con nada.
    decretosEnUsd: lecturas[3].filas.map(({ valorPorAccion, ...d }): DecretoEnUsdEntrada => ({ ...d, valorPorAccionUsd: valorPorAccion })),
    movimientos,
    yahoo: lecturas[2].filas,
    avisos: lecturas.filter((l) => l.pasoElTope).map((l) => avisoDeTope(l.nombre, TOPE_FILAS)),
  };
}
