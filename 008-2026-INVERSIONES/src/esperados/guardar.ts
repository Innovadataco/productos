/**
 * INV-SPEC-18 · F3b · Escribe el plan de `planificar` en `movimiento_esperado`: el único escritor de esa tabla.
 * - UNA transacción para todo el plan: o entra todo o no entra nada. Si `db` ya es una transacción, escribe en ella.
 * - Primero lock_timeout de 10 s y después el candado consultivo (un escritor de esperados a la vez: dos corridas del mismo plan no se pisan): el
 *   tope vale también para esperar el candado y, con una tabla tomada por una migración, no se espera para siempre.
 * - Una escritura que retira una versión la marca (reemplazadoEn, que pone la base) y debe contar 1; después inserta la siguiente. El orden es el
 *   del índice único de la vigente, que no se puede diferir. Al final `SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE` fuerza aquí
 *   SOLO el disparador diferido de la base (un retiro sin su sucesora; ALL adelantaría cualquier otro): un rechazo sale como error y no al confirmar.
 * - Las escrituras van ordenadas por especie y clave: dos escritores toman las filas en el mismo orden (la migración fija el de las tablas).
 * - Un valor que no cabe en su columna es VALOR_FUERA_DE_RANGO (cabida.ts), sin repetirlo y sin tocar la base; un choque con otro escritor (índice
 *   único, retiro que no cuenta 1, serialización) es CONFLICTO_CONCURRENTE; una restricción violada, RESTRICCION_VIOLADA; una base que no responde,
 *   BASE_NO_DISPONIBLE; el lock_timeout del candado, BASE_OCUPADA (errores.ts; también los P2010 de las sentencias crudas, por su SQLSTATE). Cualquier otro error sube tal cual: quien llama lo traduce.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { CODIGO_SERIALIZACION, CODIGO_UNICIDAD, tieneCodigo } from "../lib/choques";
import { exigirCabidaDelPlan } from "./cabida";
import { ErrorEsperados, errorDeBase } from "./errores";
import type { Escritura, Plan } from "./planificar";
import { TIPO_ESPERADO } from "./tipos";

export interface ResultadoGuardarPlan {
  /** Versiones insertadas (nuevas, versiones siguientes y anuladas). */
  readonly escritas: number;
}

export interface OpcionesGuardarPlan {
  /** La versión VIGENTE del parámetro con la que se calculó: queda en las filas con retención POR_DEFECTO (trazabilidad). */
  readonly parametrosVersionId?: string | null;
}

type Tx = Prisma.TransactionClient;
type Escritor = PrismaClient | Tx;

const TRANSACCION = { timeout: 60_000, maxWait: 10_000 } as const;
const CANDADO_ESPERADOS = "inv008:esperados";
/** SQLSTATE 22003 (numeric_value_out_of_range): la base rechaza un desborde que la cabida no vio. */
const DESBORDE_DE_LA_BASE = /\b22003\b|numeric field overflow|out of range/i;

const compararTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const porEspecieYClave = (a: Escritura, b: Escritura): number =>
  compararTexto(a.esperado.instrumentoId, b.esperado.instrumentoId) || compararTexto(a.clave, b.clave);

/** La fila que se inserta. `calculadoEn` y `reemplazadoEn` los pone la base; `movimientoRealId` y `retencionDividendoId` quedan nulos (SPEC 20). */
function filaDe(e: Escritura, version: number, opciones: OpcionesGuardarPlan): Prisma.MovimientoEsperadoUncheckedCreateInput {
  const x = e.esperado;
  return {
    tipo: TIPO_ESPERADO, clave: e.clave, version,
    instrumentoId: x.instrumentoId, tipoDividendo: x.tipoDividendo, fechaAnuncio: x.fechaAnuncio, cuota: x.cuota,
    decretoId: x.decretoId, decretoVersion: x.decretoVersion, estado: x.estado, motivo: x.motivo,
    fechaDerecho: x.fechaDerecho, fechaPago: x.fechaPago, cantidad: x.cantidad, cantidadFija: x.cantidadFija,
    monedaDecreto: x.monedaDecreto, valorPorAccion: x.valorPorAccion,
    bruto: x.bruto, brutoCop: x.brutoCop, retencionCop: x.retencionCop, netoCop: x.netoCop,
    retencionOrigen: x.retencionOrigen, retencionTasa: x.retencionTasa,
    trmValor: x.trmValor, trmDesde: x.trmDesde, provisional: x.provisional,
    parametrosVersionId: x.retencionOrigen === "POR_DEFECTO" ? (opciones.parametrosVersionId ?? null) : null,
  };
}

/** Retira la versión vigente que esta escritura reemplaza. Si no cuenta 1, otro escritor se adelantó: nada se escribe. */
async function retirar(tx: Tx, e: Escritura): Promise<void> {
  const { count } = await tx.movimientoEsperado.updateMany({
    where: { tipo: TIPO_ESPERADO, clave: e.clave, version: e.retira!, reemplazadoEn: null },
    data: { reemplazadoEn: new Date() },
  });
  if (count !== 1) throw new ErrorEsperados("CONFLICTO_CONCURRENTE");
}

/**
 * La versión que se inserta. Una escritura NUEVA es la 1, salvo que la clave ya tenga historia sin ninguna vigente (alguien retiró la última a mano,
 * sin sucesora): entonces sigue a la más alta y la cadena queda sana, en vez de chocar con el índice único de la versión y frenar todo el plan. Una
 * clave con una vigente no cambia nada: la versión siguiente choca con el índice de la vigente y es CONFLICTO_CONCURRENTE, como corresponde.
 */
async function versionesAInsertar(tx: Tx, escrituras: readonly Escritura[]): Promise<ReadonlyMap<string, number>> {
  const nuevas = escrituras.filter((e) => e.retira === null).map((e) => e.clave);
  const previas = nuevas.length === 0 ? [] : await tx.movimientoEsperado.groupBy({ by: ["clave"], where: { tipo: TIPO_ESPERADO, clave: { in: nuevas } }, _max: { version: true } });
  const maximas = new Map(previas.map((p) => [p.clave, p._max.version ?? 0] as const));
  return new Map(escrituras.map((e) => [e.clave, e.retira === null ? Math.max(e.version, (maximas.get(e.clave) ?? 0) + 1) : e.version] as const));
}

async function escribirTodo(tx: Tx, plan: Plan, opciones: OpcionesGuardarPlan): Promise<ResultadoGuardarPlan> {
  await tx.$executeRaw`SET LOCAL lock_timeout = '10s'`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${CANDADO_ESPERADOS}))`;
  const versiones = await versionesAInsertar(tx, plan.escrituras);
  for (const e of [...plan.escrituras].sort(porEspecieYClave)) {
    if (e.retira !== null) await retirar(tx, e);
    await tx.movimientoEsperado.create({ data: filaDe(e, versiones.get(e.clave)!, opciones), select: { id: true } });
  }
  await tx.$executeRaw`SET CONSTRAINTS movimiento_esperado_retiro_sucesor IMMEDIATE`;
  return { escritas: plan.escrituras.length };
}

/** Un error de la base que es un choque con otro escritor, un desborde, una restricción violada o una base que no responde se vuelve un código; el resto sube sin tocar. */
function aErrorEsperados(error: unknown): unknown {
  if (error instanceof ErrorEsperados) return error;
  if (tieneCodigo(error, CODIGO_UNICIDAD, CODIGO_SERIALIZACION)) return new ErrorEsperados("CONFLICTO_CONCURRENTE");
  if (error instanceof Error && error.name.startsWith("PrismaClient") && DESBORDE_DE_LA_BASE.test(error.message)) return new ErrorEsperados("VALOR_FUERA_DE_RANGO");
  return errorDeBase(error) ?? error;
}

export async function guardarPlan(db: Escritor, plan: Plan, opciones: OpcionesGuardarPlan = {}): Promise<ResultadoGuardarPlan> {
  if (plan.escrituras.length === 0) return { escritas: 0 };
  exigirCabidaDelPlan(plan);
  try {
    return "$transaction" in db ? await db.$transaction((tx) => escribirTodo(tx, plan, opciones), TRANSACCION) : await escribirTodo(db, plan, opciones);
  } catch (error) {
    throw aErrorEsperados(error);
  }
}
