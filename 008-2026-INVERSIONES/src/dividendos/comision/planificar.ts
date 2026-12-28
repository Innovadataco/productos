/**
 * Qué hacer con cada fila del CSV del neto real frente a lo ya registrado de cada dividendo (INV-SPEC-28, F3). Puro.
 * - Casado por (fecha de pago, especie): sin dividendo, SIN_DIVIDENDO (se cuenta y se omite; este comando NUNCA crea un
 *   dividendo); dos o más candidatos, AMBIGUO (rechaza el archivo); la especie sin resolver, ESPECIE_DESCONOCIDA.
 * - Se exige 0 < neto ≤ montoNeto del dividendo (NETO_MAYOR_QUE_ARCHIVO / VALOR_NO_POSITIVO).
 * - Sobre los ajustes de la categoría COMISION_DIVIDENDO_TRII de ese dividendo: objetivo = neto − montoNeto (≤ 0);
 *   S_inf = suma de los INFERIDO (el estimado); S_otros = suma de los de cualquier otra fuente (EXTRACTO, sus
 *   compensaciones, MANUAL); delta = objetivo − (S_inf + S_otros). Se SUMA lo ya ajustado: lo que se inserta es la
 *   diferencia, nunca el objetivo (así la segunda corrida da 0).
 *     delta = 0                      → SIN_CAMBIOS (IGUAL_AL_ESTIMADO si S_otros = 0 y S_inf ≠ 0)
 *     delta ≠ 0, S_otros = 0, S_inf = 0 → NUEVO · S_inf ≠ 0 → CORRIGE_ESTIMADO (inserta delta)
 *     delta ≠ 0, S_otros ≠ 0         → REAL_DIVERGENTE: rechaza el archivo (el real ya cargado se corrige con --deshacer)
 * - HUERFANOS: ajustes de la categoría cuya referencia no tiene dividendo; se cuentan, no rechazan.
 */
import { Prisma } from "@prisma/client";
import type { FuenteAjuste } from "@prisma/client";
import type { Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { diaIso } from "../../precios/horario";
import type { FilaComision } from "./csv";

export const PREFIJO_REFERENCIA = "dividendo:";
export const referenciaDe = (dividendoId: string): string => `${PREFIJO_REFERENCIA}${dividendoId}`;

export interface DividendoCandidato {
  readonly id: string;
  readonly montoNeto: Prisma.Decimal;
}

export interface SumasAjuste {
  /** Suma de los ajustes de fuente INFERIDO (el estimado). */
  readonly inferido: Prisma.Decimal;
  /** Suma de los de cualquier otra fuente (EXTRACTO, compensaciones, MANUAL…). */
  readonly otros: Prisma.Decimal;
}

export interface ContextoPlan {
  /** Especie escrita en el CSV (en mayúsculas) → id del instrumento; la que no esté es ESPECIE_DESCONOCIDA. */
  readonly especies: ReadonlyMap<string, string>;
  /** `AAAA-MM-DD|<instrumentoId>` → los dividendos de ese día y especie. */
  readonly dividendos: ReadonlyMap<string, readonly DividendoCandidato[]>;
  /** Id del dividendo → sus sumas de ajuste (ausente = sin ajustes). */
  readonly ajustes: ReadonlyMap<string, SumasAjuste>;
}

export type Accion = "NUEVO" | "CORRIGE_ESTIMADO" | "SIN_CAMBIOS";

export interface Planificado {
  readonly fila: FilaComision;
  readonly dividendoId: string;
  readonly accion: Accion;
  /** Lo que se inserta (0 si SIN_CAMBIOS). */
  readonly delta: Prisma.Decimal;
  /** SIN_CAMBIOS porque el real es igual al estimado (no queda marca: ver el límite en el plan). */
  readonly igualAlEstimado: boolean;
}

export interface ConteosComision {
  readonly filas: number;
  readonly nuevos: number;
  readonly corrigeEstimado: number;
  readonly sinCambios: number;
  /** De los sinCambios, los que son «real igual al estimado». */
  readonly igualAlEstimado: number;
  readonly sinDividendo: number;
  readonly huerfanos: number;
}

const CERO = new Prisma.Decimal(0);
const SIN_SUMAS: SumasAjuste = { inferido: CERO, otros: CERO };
const hallazgo = (fila: FilaComision, columna: string | null, codigo: string): Hallazgo => ({ linea: fila.linea, columna, codigo });

type Decision = { readonly plan: Planificado } | { readonly hallazgo: Hallazgo } | "SIN_DIVIDENDO";

function decidir(fila: FilaComision, ctx: ContextoPlan, vistos: Set<string>): Decision {
  const instrumentoId = ctx.especies.get(fila.nemotecnico);
  if (instrumentoId === undefined) return { hallazgo: hallazgo(fila, "nemotecnico", "ESPECIE_DESCONOCIDA") };
  const clave = `${diaIso(fila.fecha)}|${instrumentoId}`;
  if (vistos.has(clave)) return { hallazgo: hallazgo(fila, null, "FILA_REPETIDA") };
  vistos.add(clave);
  const candidatos = ctx.dividendos.get(clave) ?? [];
  if (candidatos.length === 0) return "SIN_DIVIDENDO";
  const [dividendo] = candidatos;
  if (candidatos.length > 1 || dividendo === undefined) return { hallazgo: hallazgo(fila, null, "AMBIGUO") };
  const neto = new Prisma.Decimal(fila.neto);
  if (neto.lte(0)) return { hallazgo: hallazgo(fila, "neto", "VALOR_NO_POSITIVO") };
  if (neto.gt(dividendo.montoNeto)) return { hallazgo: hallazgo(fila, "neto", "NETO_MAYOR_QUE_ARCHIVO") };
  const sumas = ctx.ajustes.get(dividendo.id) ?? SIN_SUMAS;
  const objetivo = neto.sub(dividendo.montoNeto);
  const delta = objetivo.sub(sumas.inferido.add(sumas.otros));
  const base = { fila, dividendoId: dividendo.id, delta };
  if (delta.isZero()) return { plan: { ...base, accion: "SIN_CAMBIOS", igualAlEstimado: sumas.otros.isZero() && !sumas.inferido.isZero() } };
  if (!sumas.otros.isZero()) return { hallazgo: hallazgo(fila, "neto", "REAL_DIVERGENTE") };
  return { plan: { ...base, accion: sumas.inferido.isZero() ? "NUEVO" : "CORRIGE_ESTIMADO", igualAlEstimado: false } };
}

/** Las filas planificadas, cuántas no tenían dividendo y los hallazgos (cualquiera rechaza el archivo entero). */
export function planificarComision(
  filas: readonly FilaComision[], ctx: ContextoPlan,
): { readonly planes: readonly Planificado[]; readonly sinDividendo: number; readonly hallazgos: readonly Hallazgo[] } {
  const planes: Planificado[] = [];
  const hallazgos: Hallazgo[] = [];
  const vistos = new Set<string>();
  let sinDividendo = 0;
  for (const fila of filas) {
    const d = decidir(fila, ctx, vistos);
    if (d === "SIN_DIVIDENDO") sinDividendo += 1;
    else if ("hallazgo" in d) hallazgos.push(d.hallazgo);
    else planes.push(d.plan);
  }
  return { planes, sinDividendo, hallazgos };
}

export function contarComision(planes: readonly Planificado[], sinDividendo: number, huerfanos: number): ConteosComision {
  const de = (accion: Accion) => planes.filter((p) => p.accion === accion).length;
  return {
    filas: planes.length, nuevos: de("NUEVO"), corrigeEstimado: de("CORRIGE_ESTIMADO"), sinCambios: de("SIN_CAMBIOS"),
    igualAlEstimado: planes.filter((p) => p.igualAlEstimado).length, sinDividendo, huerfanos,
  };
}

export const hayCambios = (c: ConteosComision): boolean => c.nuevos + c.corrigeEstimado > 0;

export interface GrupoAjuste {
  readonly referenciaEvidencia: string | null;
  readonly fuente: FuenteAjuste;
  readonly suma: Prisma.Decimal;
}

/**
 * Los ajustes de la categoría agrupados por referencia y fuente → las sumas por dividendo (INFERIDO aparte de todo lo
 * demás) y cuántas referencias no tienen dividendo (HUERFANOS; una referencia ausente o con otra forma también lo es).
 */
export function agruparAjustes(
  grupos: readonly GrupoAjuste[], dividendosExistentes: ReadonlySet<string>,
): { readonly porDividendo: ReadonlyMap<string, SumasAjuste>; readonly huerfanos: number } {
  const porDividendo = new Map<string, SumasAjuste>();
  const huerfanas = new Set<string | null>();
  for (const g of grupos) {
    const ref = g.referenciaEvidencia;
    const id = ref !== null && ref.startsWith(PREFIJO_REFERENCIA) ? ref.slice(PREFIJO_REFERENCIA.length) : null;
    if (id === null || !dividendosExistentes.has(id)) {
      huerfanas.add(ref);
      continue;
    }
    const previa = porDividendo.get(id) ?? SIN_SUMAS;
    porDividendo.set(id, g.fuente === "INFERIDO" ? { ...previa, inferido: previa.inferido.add(g.suma) } : { ...previa, otros: previa.otros.add(g.suma) });
  }
  return { porDividendo, huerfanos: huerfanas.size };
}
