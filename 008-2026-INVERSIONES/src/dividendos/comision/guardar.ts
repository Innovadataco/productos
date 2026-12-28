/**
 * Camino ÚNICO de escritura de los ajustes COMISION_DIVIDENDO_TRII que dicta el dueño con su CSV (INV-SPEC-28, F3). El
 * ajuste ESTIMADO (fuente INFERIDO) lo crea el importador de Trii junto con el dividendo (src/importacion/trii/); este
 * camino solo escribe el neto real (fuente EXTRACTO) y, al deshacer, sus compensaciones (src/dividendos/comision/deshacer.ts).
 * - Una sola transacción para todo el archivo: el candado consultivo del tipo de fuente, y después se relee lo ya
 *   registrado y se vuelve a planificar. Si algo falla, no queda nada (tampoco la carga). Sin filas por escribir, no se
 *   escribe nada (ni la carga).
 * - Por cada fila aplicada (NUEVO o CORRIGE_ESTIMADO; SIN_CAMBIOS no guarda fila): su fila cruda cifrada y atada a su
 *   llave natural [tipoFuente, cargaId, dividendoId, neto] (con la carga en la llave, aplicar → deshacer → aplicar el
 *   mismo archivo no choca con el índice único de fila_fuente) y su ajuste: la DIFERENCIA con lo ya ajustado, fuente
 *   EXTRACTO, el dueño como autor y el motivo fijo (que cita la carga: así la encuentra el deshacer).
 * - El nombre del archivo del dueño no se guarda: la carga dice NOMBRE_ARCHIVO; la identifica su sha256.
 */
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { Llavero } from "../../cifrado/llavero";
import { crearCarga, guardarFilaCruda, tomarCandado } from "../../datos-oficiales/registro/carga";
import { enTodoElArchivo, type Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { CODIGO_UNICIDAD, esErrorPrisma } from "../../lib/choques";
import { diaIso } from "../../precios/horario";
import type { FilaComision } from "./csv";
import {
  PREFIJO_REFERENCIA, agruparAjustes, contarComision, hayCambios, planificarComision, referenciaDe, type ConteosComision, type ContextoPlan, type DividendoCandidato, type Planificado,
} from "./planificar";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const TIPO_FUENTE = "REGISTRO_COMISION_DIVIDENDOS" as const;
export const CATEGORIA = "COMISION_DIVIDENDO_TRII" as const;
export const NOMBRE_ARCHIVO = "comision-dividendos.csv";
export const TRANSACCION = { timeout: 60_000, maxWait: 10_000 } as const;

/** Motivo fijo del ajuste real: nunca texto libre; cita la carga (el deshacer lo busca por él, exacto). */
export const motivoAjuste = (cargaId: string): string => `Comisión de dividendo de Trii · fuente APP_TRII · carga ${cargaId}`;

/** La llave natural de la fila cruda: el tipo de fuente, la carga, el dividendo y el neto (canónico). */
export function claveNaturalComision(cargaId: string, dividendoId: string, neto: string): string {
  return createHash("sha256").update(JSON.stringify([TIPO_FUENTE, cargaId, dividendoId, neto])).digest("hex");
}

/** El contexto del plan, leído de la base, y cuántos ajustes de la categoría son huérfanos. */
export async function leerContextoPlan(db: Db, filas: readonly FilaComision[]): Promise<{ readonly ctx: ContextoPlan; readonly huerfanos: number }> {
  const nombres = [...new Set(filas.map((f) => f.nemotecnico))];
  const instrumentos = await db.instrumento.findMany({
    where: { OR: [{ simboloTrii: { in: nombres } }, { nemotecnico: { in: nombres } }] },
    select: { id: true, nemotecnico: true, simboloTrii: true },
  });
  // Como el importador de Trii: la especie por su símbolo de Trii o, si no, por su nemotécnico.
  const especies = new Map<string, string>();
  for (const i of instrumentos) if (i.simboloTrii !== null && nombres.includes(i.simboloTrii)) especies.set(i.simboloTrii, i.id);
  for (const i of instrumentos) if (i.nemotecnico !== null && nombres.includes(i.nemotecnico) && !especies.has(i.nemotecnico)) especies.set(i.nemotecnico, i.id);
  const dividendos = await leerDividendos(db, filas, new Set(especies.values()));
  const { porDividendo, huerfanos } = await leerAjustes(db);
  return { ctx: { especies, dividendos, ajustes: porDividendo }, huerfanos };
}

async function leerDividendos(db: Db, filas: readonly FilaComision[], instrumentos: ReadonlySet<string>): Promise<Map<string, DividendoCandidato[]>> {
  const fechas = [...new Map(filas.map((f) => [diaIso(f.fecha), f.fecha])).values()];
  const filasDividendo = await db.dividendo.findMany({
    where: { instrumentoId: { in: [...instrumentos] }, fechaPago: { in: fechas } },
    select: { id: true, instrumentoId: true, fechaPago: true, montoNeto: true },
    orderBy: { id: "asc" },
  });
  const mapa = new Map<string, DividendoCandidato[]>();
  for (const d of filasDividendo) {
    const clave = `${diaIso(d.fechaPago)}|${d.instrumentoId}`;
    mapa.set(clave, [...(mapa.get(clave) ?? []), { id: d.id, montoNeto: d.montoNeto }]);
  }
  return mapa;
}

const idDeReferencia = (ref: string | null): string | null => (ref !== null && ref.startsWith(PREFIJO_REFERENCIA) ? ref.slice(PREFIJO_REFERENCIA.length) : null);

async function leerAjustes(db: Db) {
  const grupos = await db.ajusteCaja.groupBy({ by: ["referenciaEvidencia", "fuente"], where: { categoria: CATEGORIA }, _sum: { monto: true } });
  const ids = [...new Set(grupos.flatMap((g) => idDeReferencia(g.referenciaEvidencia) ?? []))];
  const existentes = new Set((await db.dividendo.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((d) => d.id));
  return agruparAjustes(grupos.map((g) => ({ referenciaEvidencia: g.referenciaEvidencia, fuente: g.fuente, suma: g._sum.monto ?? new Prisma.Decimal(0) })), existentes);
}

/** El plan contra la base: lo que planificarComision decide y los conteos del ensayo (con los huérfanos). */
export type PlanContraBase = ReturnType<typeof planificarComision> & { readonly conteos: ConteosComision };

/** Lo que el ensayo y el aplicar comparten: leer y planificar. */
export async function planificarContraBase(db: Db, filas: readonly FilaComision[]): Promise<PlanContraBase> {
  const { ctx, huerfanos } = await leerContextoPlan(db, filas);
  const { planes, sinDividendo, hallazgos } = planificarComision(filas, ctx);
  return { planes, sinDividendo, hallazgos, conteos: contarComision(planes, sinDividendo, huerfanos) };
}

async function escribir(tx: Tx, cargaId: string, usuarioId: string, p: Planificado, llavero: Llavero): Promise<void> {
  if (p.accion === "SIN_CAMBIOS") return;
  const claveNatural = claveNaturalComision(cargaId, p.dividendoId, p.fila.neto);
  await guardarFilaCruda(tx, { cargaId, tipoFuente: TIPO_FUENTE, claveNatural, filaNo: p.fila.linea, crudo: p.fila.crudo }, llavero);
  await tx.ajusteCaja.create({
    // La fecha del ajuste es la de pago del dividendo (el casado es por esa fecha): la caja lo cuenta en el corte que toca.
    data: {
      fecha: p.fila.fecha, monto: p.delta, categoria: CATEGORIA, fuente: "EXTRACTO", motivo: motivoAjuste(cargaId),
      referenciaEvidencia: referenciaDe(p.dividendoId), creadoPorId: usuarioId,
    },
    select: { id: true },
  });
}

export interface EntradaGuardar {
  readonly usuarioId: string;
  readonly sha256: string;
  readonly filas: readonly FilaComision[];
  readonly llavero: Llavero;
}

export type ResultadoGuardar =
  | { readonly estado: "APLICADO"; readonly cargaId: string; readonly conteos: ConteosComision }
  | { readonly estado: "SIN_CAMBIOS"; readonly conteos: ConteosComision }
  | { readonly estado: "RECHAZADO"; readonly hallazgos: readonly Hallazgo[] };

async function enTransaccion(tx: Tx, e: EntradaGuardar): Promise<ResultadoGuardar> {
  // Primero el candado consultivo, sin lock_timeout (que también lo cortaría): la espera de otra carga del mismo tipo la
  // acota el timeout de la transacción. Después, lo más que se espera por un candado de tabla (una migración) son 10 s.
  await tomarCandado(tx, TIPO_FUENTE);
  await tx.$executeRaw`SET LOCAL lock_timeout = '10s'`;
  const { planes, hallazgos, conteos } = await planificarContraBase(tx, e.filas);
  if (hallazgos.length > 0) return { estado: "RECHAZADO", hallazgos };
  if (!hayCambios(conteos)) return { estado: "SIN_CAMBIOS", conteos };
  const cargaId = await crearCarga(tx, {
    tipoFuente: TIPO_FUENTE, nombreArchivo: NOMBRE_ARCHIVO, sha256: e.sha256, usuarioId: e.usuarioId,
    filasTotal: e.filas.length, filasNuevas: conteos.nuevos + conteos.corrigeEstimado, filasRepetidas: conteos.sinCambios,
  });
  for (const p of planes) await escribir(tx, cargaId, e.usuarioId, p, e.llavero);
  return { estado: "APLICADO", cargaId, conteos };
}

/**
 * Aplica las filas ya leídas. Con el candado tomado, un P2002 (la fila cruda ya existe) solo puede venir de un escritor
 * fuera de este camino: CONFLICTO_CONCURRENTE, sin haber escrito nada. Los rechazos vuelven como RECHAZADO; cualquier
 * otro error sube (puede haber ocurrido al confirmar).
 */
export async function guardarComision(db: PrismaClient, e: EntradaGuardar): Promise<ResultadoGuardar> {
  try {
    return await db.$transaction((tx) => enTransaccion(tx, e), TRANSACCION);
  } catch (error) {
    if (esErrorPrisma(error, CODIGO_UNICIDAD)) return { estado: "RECHAZADO", hallazgos: [enTodoElArchivo("CONFLICTO_CONCURRENTE")] };
    throw error;
  }
}
