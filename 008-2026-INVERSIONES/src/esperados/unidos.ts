/**
 * INV-SPEC-18 · F4 · Lo que la pantalla puede mostrar de los movimientos esperados: los esperados vigentes de esas especies, cada uno unido a SU decreto
 * vigente (unirConDecreto). SOLO lee: dos lecturas con las columnas mínimas (leerDecretosParaEsperados y leerEsperados), la TRM OFICIAL si algún esperado
 * trae `trmDesde` (UNA sola lectura, con las tres columnas que hacen falta) y la unión pura. Nunca de Yahoo.
 * Es el único camino de la pantalla a la tabla: lo que no coincide con su decreto no sale, y se informa solo con su código.
 */
import { leerDecretosParaEsperados, leerEsperados, type EsperadoLeido, type LectorEsperados } from "./leer";
import { unirConDecreto, type ResultadoUnion, type TrmOficial } from "./union";
import { diaIso } from "./trm";

export type { EsperadoLeido } from "./leer";
export type { EsperadoUnido, MotivoDescarte, ResultadoUnion } from "./union";

/** La serie de la TRM en valor_serie_oficial (catálogo de series oficiales). */
const SERIE_TRM = "TRM";

/**
 * Las vigencias OFICIALES de la TRM (vigentes, `reemplazadoEn` nulo) cuyo `desde` es alguno de los que dicen los esperados a unir, por su `desde`: UNA sola
 * lectura, nunca una por especie, fila ni fecha. Sin ningún `trmDesde` en un ESPERADO no hay nada que cruzar y no se lee nada. Un fallo se propaga. El mismo
 * cliente que recibe `db` (la transacción de solo lectura, si es lo que llegó).
 */
async function leerTrmOficial(db: LectorEsperados, esperados: readonly EsperadoLeido[]): Promise<TrmOficial> {
  const desdes = new Map<string, Date>();
  for (const e of esperados) if (e.estado === "ESPERADO" && e.trmDesde !== null) desdes.set(diaIso(e.trmDesde), e.trmDesde);
  if (desdes.size === 0) return new Map();
  const filas = await db.valorSerieOficial.findMany({
    where: { serie: SERIE_TRM, reemplazadoEn: null, desde: { in: [...desdes.values()] } },
    select: { desde: true, hasta: true, valor: true },
  });
  return new Map(filas.map((f) => [diaIso(f.desde), { valor: f.valor, hasta: f.hasta }] as const));
}

/** Sin especies no hay nada que leer ni que unir. `hoy` es el día de negocio de Colombia (medianoche UTC). */
export async function leerEsperadosUnidos(db: LectorEsperados, instrumentoIds: readonly string[], hoy: Date): Promise<ResultadoUnion<EsperadoLeido>> {
  if (instrumentoIds.length === 0) return { unidos: [], descartados: [], porRevisar: 0 };
  const esperados = await leerEsperados(db, instrumentoIds);
  const decretos = await leerDecretosParaEsperados(db, instrumentoIds);
  return unirConDecreto(esperados, decretos, hoy, await leerTrmOficial(db, esperados));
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
