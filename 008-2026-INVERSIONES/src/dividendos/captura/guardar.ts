/**
 * El camino ÚNICO de escritura de dividendo_yahoo: guarda el historial de dividendos de una especie sin duplicar y SIN sobrescribir.
 * `createMany` con `skipDuplicates` es un INSERT … ON CONFLICT DO NOTHING sobre el índice único (especie, instante, valor, fuente): traer el
 * mismo evento otra vez no escribe nada. Como el valor entra en el índice, si Yahoo corrige un evento (mismo instante, otro valor) entra una
 * fila NUEVA y la vieja no se toca; la lectura decide cuál muestra. Lo que Yahoo deje de publicar NO se borra (la base lo prohíbe): solo se
 * cuenta. La hora de traída y los topes los pone la base (disparador inv_dividendo_yahoo_insercion).
 * - Antes del INSERT se descarta lo que la base rechazaría (del futuro o de más de 6 años): un solo evento así tumbaría el INSERT de toda la especie.
 * - Si aun así la base rechaza un dato, el lote se reintenta de a uno: los demás eventos de la especie sí entran y el rechazado se cuenta.
 * - La lectura de lo ya guardado tiene tope (`TOPE_FILAS_POR_ESPECIE`, el mismo del disparador): si se pasa, `truncada` avisa y se trabaja con las más recientes.
 * - Un valor «vigente» (el de la traída más reciente) que difiere del que Yahoo publica hoy se cuenta (Yahoo volvió a un valor ya guardado).
 * Candado: tests/unit/dividendos/camino-unico.test.ts.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { esRechazoDeDato } from "./rechazo";
import type { DividendoYahoo } from "./yahoo-div";

/** Fuente de los dividendos: Yahoo. Es la única que acepta la base. */
export const FUENTE_DIVIDENDOS = "yahoo:div";
/** Tope de filas guardadas por especie (el del disparador de la base). */
export const TOPE_FILAS_POR_ESPECIE = 2000;

/** El pedido es de 5 años: lo guardado más viejo que esto (con un margen de una semana) ya no lo pide Yahoo y no cuenta como «ya no publicado». */
const VENTANA_PEDIDO_ANIOS = 5;
/** La base rechaza lo de más de 6 años y lo del futuro (con un minuto de tolerancia de reloj). */
const ANTIGUEDAD_MAXIMA_ANIOS = 6;
const MARGEN_VENTANA_DIAS = 7;
const MARGEN_FUTURO_MS = 60_000;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

export interface ResultadoGuardado {
  /** Filas que entraron (incluye las correcciones). */
  readonly nuevos: number;
  /** De las nuevas, las que son un valor distinto para un instante que ya estaba guardado (Yahoo corrigió). */
  readonly corregidos: number;
  /** Instantes guardados, dentro de la ventana del pedido, que la respuesta ya no trae. No se borran. */
  readonly yaNoPublicados: number;
  /** Eventos que ni se intentaron: de más de 6 años o del futuro (la base los rechazaría). */
  readonly fueraDeVentana: number;
  /** Eventos que la base rechazó uno por uno (los demás de la especie sí entraron) por una causa NO clasificada (DATO_RECHAZADO_BASE). */
  readonly rechazados: number;
  /** STUB (fase roja): valores que NO se enviaron (o que la base rechazó por la carrera) porque su evento ya tenía 5 valores distintos (tope del disparador). */
  readonly omitidosPorTope: number;
  /** STUB (fase roja): valores que la base rechazó por el tope de 2.000 filas de la especie (código TOPE_FILAS_ESPECIE). */
  readonly rechazadosPorTopeFilas: number;
  /** Eventos cuyo valor vigente (el de la traída más reciente) no es el que Yahoo publica hoy. */
  readonly vigentesDistintos: number;
  /** Había más filas guardadas de la especie que el tope de la lectura: ya no publicados y vigentes pueden estar incompletos. */
  readonly truncada: boolean;
}

type Guardado = { readonly instante: Date; readonly valor: Prisma.Decimal; readonly traidoEn: Date };
type Db = Pick<PrismaClient, "dividendoYahoo">;

const haceAnios = (ahora: Date, anios: number): Date => {
  const desde = new Date(ahora.getTime());
  desde.setUTCFullYear(desde.getUTCFullYear() - anios);
  return desde;
};

const inicioDeLaVentana = (ahora: Date): Date => new Date(haceAnios(ahora, VENTANA_PEDIDO_ANIOS).getTime() + MARGEN_VENTANA_DIAS * MS_POR_DIA);

const dentroDeLoQueAceptaLaBase = (d: DividendoYahoo, ahora: Date): boolean =>
  d.instante.getTime() <= ahora.getTime() + MARGEN_FUTURO_MS && d.instante.getTime() >= haceAnios(ahora, ANTIGUEDAD_MAXIMA_ANIOS).getTime();

function porInstante(guardados: readonly Guardado[]): Map<number, Guardado[]> {
  return guardados.reduce((m, g) => m.set(g.instante.getTime(), [...(m.get(g.instante.getTime()) ?? []), g]), new Map<number, Guardado[]>());
}

/** Lo que se intentó insertar con éxito: el conteo de filas nuevas, los rechazos de a uno y los eventos que sí entraron o ya estaban. */
interface Insercion {
  readonly nuevos: number;
  readonly rechazados: number;
  readonly insertados: readonly DividendoYahoo[];
}

const insertarLote = async (db: Db, instrumentoId: string, lote: readonly DividendoYahoo[]): Promise<number> =>
  (await db.dividendoYahoo.createMany({
    data: lote.map((d) => ({ instrumentoId, instante: d.instante, valor: new Prisma.Decimal(d.valor), fuente: FUENTE_DIVIDENDOS })),
    skipDuplicates: true,
  })).count;

/** Reintenta de a uno: entran los que la base acepta y se cuentan los que rechaza; cualquier otro error se propaga. */
function insertarDeAUno(db: Db, instrumentoId: string, lote: readonly DividendoYahoo[]): Promise<Insercion> {
  return lote.reduce(
    async (previo, d) => {
      const acc = await previo;
      try {
        const nuevos = await insertarLote(db, instrumentoId, [d]);
        return { ...acc, nuevos: acc.nuevos + nuevos, insertados: [...acc.insertados, d] };
      } catch (error) {
        if (!esRechazoDeDato(error)) throw error;
        return { ...acc, rechazados: acc.rechazados + 1 };
      }
    },
    Promise.resolve<Insercion>({ nuevos: 0, rechazados: 0, insertados: [] }),
  );
}

async function insertar(db: Db, instrumentoId: string, lote: readonly DividendoYahoo[]): Promise<Insercion> {
  if (lote.length === 0) return { nuevos: 0, rechazados: 0, insertados: [] };
  try {
    return { nuevos: await insertarLote(db, instrumentoId, lote), rechazados: 0, insertados: lote };
  } catch (error) {
    if (!esRechazoDeDato(error)) throw error;
    return insertarDeAUno(db, instrumentoId, lote);
  }
}

const vigenteDe = (previos: readonly Guardado[]): Guardado =>
  [...previos].sort((a, b) => a.traidoEn.getTime() - b.traidoEn.getTime()).slice(-1)[0] as Guardado;

/** Guarda los dividendos de una especie. Sin eventos válidos, no escribe. */
export async function guardarDividendos(db: Db, instrumentoId: string, dividendos: readonly DividendoYahoo[], ahora: Date = new Date()): Promise<ResultadoGuardado> {
  const leidos = await db.dividendoYahoo.findMany({
    where: { instrumentoId, instante: { gte: inicioDeLaVentana(ahora) } },
    select: { instante: true, valor: true, traidoEn: true },
    orderBy: { instante: "desc" },
    take: TOPE_FILAS_POR_ESPECIE + 1,
  });
  const guardados = leidos.slice(0, TOPE_FILAS_POR_ESPECIE);
  const previos = porInstante(guardados);
  const validos = dividendos.filter((d) => dentroDeLoQueAceptaLaBase(d, ahora));
  const traidos = new Set(dividendos.map((d) => d.instante.getTime()));
  const resultado = await insertar(db, instrumentoId, validos);
  const conPrevios = (eventos: readonly DividendoYahoo[]) =>
    eventos.flatMap((d) => {
      const lista = previos.get(d.instante.getTime());
      return lista === undefined ? [] : [{ d, lista }];
    });
  return {
    nuevos: resultado.nuevos,
    rechazados: resultado.rechazados,
    omitidosPorTope: 0, // STUB (fase roja)
    rechazadosPorTopeFilas: 0, // STUB (fase roja)
    fueraDeVentana: dividendos.length - validos.length,
    yaNoPublicados: [...previos.keys()].filter((t) => !traidos.has(t)).length,
    corregidos: conPrevios(resultado.insertados).filter(({ d, lista }) => !lista.some((g) => g.valor.equals(d.valor))).length,
    vigentesDistintos: conPrevios(validos).filter(({ d, lista }) => lista.some((g) => g.valor.equals(d.valor)) && !vigenteDe(lista).valor.equals(d.valor)).length,
    truncada: leidos.length > TOPE_FILAS_POR_ESPECIE,
  };
}
