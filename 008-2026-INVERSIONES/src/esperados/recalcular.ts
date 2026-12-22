/**
 * INV-SPEC-18 · F3b · El recálculo completo: lee los decretos vigentes (en pesos y en USD) y los anulados, la tenencia, la retención aprendida y la TRM
 * (contexto.ts, en una foto de solo lectura); calcula cada esperado (objetivos.ts), lo planifica contra lo guardado (planificar) y, con `aplicar`, lo
 * escribe (guardarPlan). Lo usan el guardado del decreto (origen «decreto», DESPUÉS del COMMIT) y scripts/recalcular-esperados.ts (origen «cli»). No hay
 * ciclo diario: un esperado puede quedar viejo (p. ej. con una TRM nueva) hasta el siguiente guardado de un decreto o la corrida del CLI.
 * - `instrumentoIds` acota el recálculo a esas especies (las que tocó el decreto); sin él, todas las que tienen decreto.
 * - Sin `aplicar` (ensayo) no escribe NADA: dice qué haría (los conteos del plan) y valida que todo cabe en las columnas (exigirCabidaDelPlan, una vez;
 *   al aplicar la valida guardarPlan, una vez). Idempotente: contenido igual no escribe.
 * - La lectura y la escritura van en transacciones distintas: si otro recálculo de la misma especie se adelanta, guardarPlan falla cerrado con
 *   CONFLICTO_CONCURRENTE. Se reintenta UNA vez, releyendo todo (contexto y plan nuevos); un segundo conflicto se reporta.
 * - La huella es la de huella.ts: solo conteos y código; sin valores, nemotécnicos ni ids.
 * - `db` es el cliente, no una transacción (abre las suyas): si no lo es, CLIENTE_INVALIDO.
 * - Un fallo sube como `ErrorEsperados` con su código (A-Z, 0-9, _); cualquier otro error, como ERROR_INTERNO, sin su mensaje (errores.ts).
 */
import type { PrismaClient } from "@prisma/client";
import { enSoloLectura } from "../conciliacion/leer";
import { esFechaDeNegocio } from "../plan/fechas";
import { fechaEnBogota } from "../precios/horario";
import { exigirCabidaDelPlan } from "./cabida";
import { leerContexto } from "./contexto";
import { ErrorEsperados, comoErrorEsperados } from "./errores";
import { guardarPlan } from "./guardar";
import { huellaDeRecalculo, type OrigenRecalculo } from "./huella";
import { calcularObjetivos } from "./objetivos";
import { planificar, type ConteosPlan } from "./planificar";

export { ErrorEsperados };

export interface OpcionesRecalculo {
  readonly origen: OrigenRecalculo;
  /** Sin él, ensayo: no escribe. */
  readonly aplicar: boolean;
  readonly instrumentoIds?: readonly string[];
  /** Fecha de negocio en Colombia (pruebas); por omisión, hoy. */
  readonly hoy?: Date;
}

export interface ResultadoRecalculo {
  readonly conteos: ConteosPlan;
  /** Versiones escritas: 0 en el ensayo y en una corrida sin cambios. */
  readonly escritas: number;
  /** `[esperados] origen=… codigo=OK`. */
  readonly huella: string;
}

/** El recálculo abre sus propias transacciones (una de lectura y otra de escritura): necesita el CLIENTE, no una transacción ni otra cosa. */
function exigirCliente(db: unknown): asserts db is PrismaClient {
  if (typeof (db as { readonly $connect?: unknown } | null)?.$connect !== "function") throw new ErrorEsperados("CLIENTE_INVALIDO");
}

function fechaDeHoy(opciones: OpcionesRecalculo): Date {
  const hoy = opciones.hoy ?? fechaEnBogota(new Date());
  if (!esFechaDeNegocio(hoy)) throw new ErrorEsperados("HOY_INVALIDO");
  return hoy;
}

/** Un intento completo: lee, calcula, planifica y (con `aplicar`) escribe. El ensayo valida la cabida aquí; al aplicar la valida guardarPlan. */
async function intentar(db: PrismaClient, opciones: OpcionesRecalculo, hoy: Date): Promise<ResultadoRecalculo> {
  const pedido = { hoy, ...(opciones.instrumentoIds === undefined ? {} : { instrumentoIds: opciones.instrumentoIds }) };
  const contexto = await enSoloLectura(db, (tx) => leerContexto(tx, pedido));
  const plan = planificar(calcularObjetivos(contexto, hoy), contexto.guardados);
  if (!opciones.aplicar) {
    exigirCabidaDelPlan(plan);
    return { conteos: plan.conteos, escritas: 0, huella: huellaDeRecalculo(opciones.origen, plan.conteos, "OK") };
  }
  const { escritas } = await guardarPlan(db, plan, { parametrosVersionId: contexto.parametro?.id ?? null });
  return { conteos: plan.conteos, escritas, huella: huellaDeRecalculo(opciones.origen, plan.conteos, "OK") };
}

const esConflicto = (error: unknown): boolean => error instanceof ErrorEsperados && error.codigo === "CONFLICTO_CONCURRENTE";

async function recalcular(db: PrismaClient, opciones: OpcionesRecalculo): Promise<ResultadoRecalculo> {
  exigirCliente(db);
  const hoy = fechaDeHoy(opciones);
  try {
    return await intentar(db, opciones, hoy);
  } catch (error) {
    if (!opciones.aplicar || !esConflicto(error)) throw error;
    return await intentar(db, opciones, hoy);
  }
}

export async function recalcularEsperados(db: PrismaClient, opciones: OpcionesRecalculo): Promise<ResultadoRecalculo> {
  try {
    return await recalcular(db, opciones);
  } catch (error) {
    throw comoErrorEsperados(error);
  }
}
