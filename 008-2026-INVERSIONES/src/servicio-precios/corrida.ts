/**
 * Una corrida del servicio de precios: precios (cierres de Yahoo), LUEGO fondo (valor de unidad de la SFC), LUEGO dividendos (el historial de
 * dividendos de Yahoo, una vez por día), LUEGO trm (la TRM de la SFC, los últimos 35 días y la de mañana) y LUEGO series (la frescura de las
 * series oficiales y su huella para el vigía), de a uno y cada uno con su plazo. Cada una corre aunque la anterior falle: son fuentes independientes,
 * y `series` siempre va después de `trm` (aunque `trm` falle) para decir hasta dónde quedó guardada la TRM.
 * Sin reintentos: si algo falla, la próxima es la del siguiente día hábil (los CLI de precios y fondo traen los últimos 10 días; dividendos, 5 años; trm, 35 días).
 * Resultado: el peor de las cinco. OK (todas 0) · AVISO (3 en alguna, que es «dato atrasado, sin fondos o especie sin
 * guardar», y ninguna peor) · FALLO (cualquier otro código, plazo vencido, señal o no arrancó; también un 7 o un 5 de dividendos).
 */
import { PLAZO_TAREA_MS, type Corredor, type ResultadoTarea, type Tarea } from "./tareas";

export type Resultado = "OK" | "AVISO" | "FALLO";

export interface ResultadoCorrida {
  readonly resultado: Resultado;
  readonly tareas: readonly ResultadoTarea[];
  /** Para --ahora: 0 bien · 3 aviso · 1 fallo (los mismos de los CLI). */
  readonly codigoSalida: 0 | 1 | 3;
}

const TAREAS: readonly Tarea[] = ["precios", "fondo", "dividendos", "trm", "series"];
/** Las tareas que reciben `--desde` (la carga histórica): dividendos pide siempre 5 años, trm 35 días y series no lee la fuente: no lo llevan. */
const CON_DESDE: ReadonlySet<Tarea> = new Set<Tarea>(["precios", "fondo"]);
const SALIDA_DE: Readonly<Record<Resultado, 0 | 1 | 3>> = { OK: 0, AVISO: 3, FALLO: 1 };

export function resultadoDe(tareas: readonly ResultadoTarea[]): Resultado {
  if (tareas.every((t) => t.codigo === "0")) return "OK";
  return tareas.every((t) => t.codigo === "0" || t.codigo === "3") ? "AVISO" : "FALLO";
}

export async function hacerCorrida(corredor: Corredor, desde: string | null, plazoMs: number = PLAZO_TAREA_MS): Promise<ResultadoCorrida> {
  const args = desde === null ? [] : ["--desde", desde];
  const tareas: ResultadoTarea[] = [];
  for (const tarea of TAREAS) tareas.push(await corredor.correr(tarea, CON_DESDE.has(tarea) ? args : [], plazoMs));
  const resultado = resultadoDe(tareas);
  return { resultado, tareas, codigoSalida: SALIDA_DE[resultado] };
}
