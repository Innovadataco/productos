/**
 * INV-SPEC-18 · F3b · Todo lo que el recálculo de los esperados necesita leer, en una sola pasada y SOLO lectura (quien llama la corre dentro de una
 * foto REPEATABLE READ de solo lectura, enSoloLectura): los decretos (leer.ts), la tenencia de cada especie (movimientosDeEspecies: órdenes aprobadas
 * y lotes de escisión), los pagos reales de Trii agrupados con el cruce (de ahí sale la retención aprendida), la TRM oficial por fecha de pago, la
 * versión VIGENTE del parámetro y los esperados vigentes guardados. Nada de Yahoo.
 * - El cruce se hace con la cobertura real de las cargas de Trii (coberturaTrii): sin ella un grupo con pagos sale REVISAR y nunca RECIBIDO, y no
 *   habría retención aprendida. `ultimoPagoTrii` va nulo: solo decide entre NO_RECIBIDO y PENDIENTE de un grupo EN PESOS sin pagos, y de ahí no sale
 *   ningún monto. En USD no vale: un grupo sin pagos sale EN_USD con netoRecibido nulo (en pesos saldría PENDIENTE), así que la retención aprendida
 *   exige un pago real (netoRecibido), no solo el estado EN_USD.
 * - La TRM del día de pago es la vigente en esa fecha (valorVigenteEn); sin ella, la última que ya empezó a min(pago, hoy) y el monto es provisional.
 */
import { Prisma } from "@prisma/client";
import { cruzar, type DecretoCruce, type FilaCruce, type PagoTrii } from "../datos-oficiales/decretos/cruce";
import { coberturaTrii } from "../datos-oficiales/decretos/leer";
import { ultimoValor, valorVigenteEn } from "../datos-oficiales/series/leer";
import { movimientosDeEspecies } from "../plan/resultados-lote";
import { leerDecretosParaEsperados, leerEsperados, type DecretosParaEsperados, type LectorEsperados } from "./leer";
import type { EsperadoGuardado } from "./planificar";
import { diaIso, fechaDeLecturaTrm } from "./trm";
import type { MovimientoTenencia, TrmLeida } from "./tipos";

const SERIE_TRM = "TRM";

export interface ParametroVigente {
  readonly id: string;
  /** 7 = 7 %; null en la v1 (sin dato). */
  readonly retencionPorDefectoPct: Prisma.Decimal | null;
}

export interface ContextoRecalculo {
  readonly decretos: DecretosParaEsperados;
  readonly movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>;
  /** Las filas del cruce de los decretos con los pagos reales, de las especies leídas. */
  readonly grupos: readonly FilaCruce[];
  /** AAAA-MM-DD de la fecha de pago de un decreto en USD → la TRM que le toca (null si no hay ninguna). */
  readonly trmPorFechaDePago: ReadonlyMap<string, TrmLeida | null>;
  /** AAAA-MM-DD de la fecha de pago de un grupo EN_USD → la TRM oficial de ESE día (solo si existe). */
  readonly trmDePagosReales: ReadonlyMap<string, Prisma.Decimal>;
  readonly parametro: ParametroVigente | null;
  readonly guardados: readonly EsperadoGuardado[];
}

export interface PedidoDeLectura {
  readonly instrumentoIds?: readonly string[];
  /** Fecha de negocio en Colombia. */
  readonly hoy: Date;
}

const unicos = (ids: readonly string[]): string[] => [...new Set(ids)];

function aDecretoCruce(d: DecretosParaEsperados["vigentes"][number]): DecretoCruce {
  return { id: d.id, instrumentoId: d.instrumentoId, tipo: d.tipo, cuota: d.cuota, valorPorAccion: d.valorPorAccion, moneda: d.moneda, fechaEx: d.fechaEx, fechaPago: d.fechaPago };
}

/** Los pagos reales de Trii de esas especies hasta hoy, sin las fracciones de escisión (no son dividendos). */
function leerPagos(db: LectorEsperados, especies: readonly string[], hoy: Date): Promise<PagoTrii[]> {
  return db.dividendo.findMany({
    where: { instrumentoId: { in: [...especies] }, tipo: { not: "FRACCION_ESCISION" }, fechaPago: { lte: hoy } },
    select: { id: true, instrumentoId: true, fechaPago: true, montoNeto: true, tipo: true },
    orderBy: [{ fechaPago: "asc" }, { id: "asc" }],
  });
}

async function leerParametro(db: LectorEsperados): Promise<ParametroVigente | null> {
  return db.parametroEsperadosVersion.findFirst({ orderBy: { version: "desc" }, select: { id: true, retencionPorDefectoPct: true } });
}

const aTrmLeida = (c: { readonly valor: string; readonly desde: Date }, esDelDia: boolean): TrmLeida => ({ valor: new Prisma.Decimal(c.valor), desde: c.desde, esDelDia });

/** La TRM de un decreto en USD: la vigente el día de pago; si no la hay, la última que ya empezó a min(pago, hoy), provisional; si no hay ninguna, null. */
async function trmParaPago(db: LectorEsperados, fechaPago: Date, hoy: Date): Promise<TrmLeida | null> {
  const delDia = await valorVigenteEn(db, SERIE_TRM, fechaPago);
  if (delDia !== null) return aTrmLeida(delDia, true);
  const ultima = await ultimoValor(db, SERIE_TRM, fechaDeLecturaTrm(fechaPago, hoy));
  return ultima === null ? null : aTrmLeida(ultima, false);
}

/** Una lectura por cada fecha distinta, en orden: dentro de la transacción de lectura Prisma usa una sola conexión. */
async function porFechas<T>(fechas: readonly Date[], leer: (fecha: Date) => Promise<T>): Promise<ReadonlyMap<string, T>> {
  const dias = new Map(fechas.map((f) => [diaIso(f), f] as const));
  const resultado = new Map<string, T>();
  for (const [dia, fecha] of [...dias].sort(([a], [b]) => (a < b ? -1 : 1))) resultado.set(dia, await leer(fecha));
  return resultado;
}

async function trmDeLosPagosReales(db: LectorEsperados, grupos: readonly FilaCruce[]): Promise<ReadonlyMap<string, Prisma.Decimal>> {
  const enUsd = grupos.filter((g) => g.estado === "EN_USD").map((g) => g.fechaPago);
  const leidas = await porFechas(enUsd, async (f) => (await valorVigenteEn(db, SERIE_TRM, f))?.valor ?? null);
  return new Map([...leidas].flatMap(([dia, valor]) => (valor === null ? [] : [[dia, new Prisma.Decimal(valor)] as const])));
}

export async function leerContexto(db: LectorEsperados, pedido: PedidoDeLectura): Promise<ContextoRecalculo> {
  const decretos = await leerDecretosParaEsperados(db, pedido.instrumentoIds);
  const todos = [...decretos.vigentes, ...decretos.anulados];
  const especies = unicos(todos.map((d) => d.instrumentoId));
  const movimientos = await movimientosDeEspecies(db, especies, pedido.hoy);
  const pagos = especies.length === 0 ? [] : await leerPagos(db, especies, pedido.hoy);
  const cubiertoHasta = await coberturaTrii(db);
  const { filas: grupos } = cruzar({ decretos: decretos.vigentes.map(aDecretoCruce), pagos, movimientos, cubiertoHasta, ultimoPagoTrii: null, hoy: pedido.hoy });
  const fechasUsd = decretos.vigentes.filter((d) => d.moneda === "USD").map((d) => d.fechaPago);
  return {
    decretos, movimientos, grupos,
    trmPorFechaDePago: await porFechas(fechasUsd, (f) => trmParaPago(db, f, pedido.hoy)),
    trmDePagosReales: await trmDeLosPagosReales(db, grupos),
    parametro: await leerParametro(db),
    guardados: await leerEsperados(db, especies),
  };
}
