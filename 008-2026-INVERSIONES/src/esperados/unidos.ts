/**
 * INV-SPEC-18 · F4 · Lo que la pantalla puede mostrar de los movimientos esperados: los esperados vigentes de esas especies, cada uno unido a SU decreto
 * vigente (unirConDecreto). SOLO lee: dos lecturas con las columnas mínimas (leerDecretosParaEsperados y leerEsperados) y la unión pura. Nunca de Yahoo.
 * Es el único camino de la pantalla a la tabla: lo que no coincide con su decreto no sale, y se informa solo con su código.
 */
import { leerDecretosParaEsperados, leerEsperados, type EsperadoLeido, type LectorEsperados } from "./leer";
import { unirConDecreto, type ResultadoUnion } from "./union";

export type { EsperadoLeido } from "./leer";
export type { EsperadoUnido, MotivoDescarte, ResultadoUnion } from "./union";

/** Sin especies no hay nada que leer ni que unir. `hoy` es el día de negocio de Colombia (medianoche UTC). */
export async function leerEsperadosUnidos(db: LectorEsperados, instrumentoIds: readonly string[], hoy: Date): Promise<ResultadoUnion<EsperadoLeido>> {
  if (instrumentoIds.length === 0) return { unidos: [], descartados: [], porRevisar: 0 };
  const esperados = await leerEsperados(db, instrumentoIds);
  const decretos = await leerDecretosParaEsperados(db, instrumentoIds);
  return unirConDecreto(esperados, decretos, hoy);
}

/** Las especies con algún esperado vigente: de ahí sale lo que la pantalla puede mostrar. Una lectura de solo lectura, con la única columna que hace falta. */
async function especiesConEsperados(db: LectorEsperados): Promise<readonly string[]> {
  const filas = await db.movimientoEsperado.findMany({ where: { reemplazadoEn: null }, distinct: ["instrumentoId"], select: { instrumentoId: true } });
  return [...new Set(filas.map((f) => f.instrumentoId))];
}

/** Lo mismo para TODAS las especies que tienen esperados vigentes. Una lectura que falla se propaga: quien llama decide qué mostrar. */
export async function leerTodosLosEsperadosUnidos(db: LectorEsperados, hoy: Date): Promise<ResultadoUnion<EsperadoLeido>> {
  return leerEsperadosUnidos(db, await especiesConEsperados(db), hoy);
}
