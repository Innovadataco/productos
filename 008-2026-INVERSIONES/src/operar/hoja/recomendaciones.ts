/**
 * El plegable «Recomendaciones de la IA» de la hoja de vida (HOJA-PI), puro: el tipo listo para R-MEM (las últimas recomendaciones
 * que la IA dio sobre la acción y su resultado) y, hoy, el estado vacío: todavía no se guardan, así que la sección dice «Sin
 * recomendaciones todavía» y no inventa ninguna fila. Cuando exista la memoria (R-MEM), quien lea la base entrega las
 * `RecomendacionPasada` y `armarRecomendaciones` las ordena y las acota; esta parte no lee la base ni toca src/ia. Lo que la IA
 * dijo se muestra tal cual quedó escrito; esta sección no aconseja nada por su cuenta. Serializable (números y textos).
 */
import type { Seccion } from "./tipos";

export const TEXTO_SIN_RECOMENDACIONES = "Sin recomendaciones todavía";
/** Cuántas se pintan; las demás se cuentan en `omitidas`. */
export const MAX_RECOMENDACIONES_HOJA = 5;

/**
 * Lo que la IA puede haber dicho: un tipo CERRADO (HOJA-SEC M4), los mismos códigos del veredicto de /operar sin «sin veredicto». El
 * texto que se pinta es el nuestro (`TEXTO_VEREDICTO`), nunca el que venga escrito: una fila con otro valor (un consejo, un texto
 * libre, un nombre heredado del objeto) no entra y no se pinta.
 */
export const VEREDICTOS_IA = ["SI", "NO", "ESPERAR"] as const;
export type VeredictoIa = (typeof VEREDICTOS_IA)[number];
export const TEXTO_VEREDICTO: Readonly<Record<VeredictoIa, string>> = { SI: "Sí", NO: "No", ESPERAR: "Esperar" };
export const esVeredictoIa = (x: unknown): x is VeredictoIa => typeof x === "string" && (VEREDICTOS_IA as readonly string[]).includes(x);

/** Cómo le fue a lo que dijo la IA: aún sin medir, o medido contra un precio posterior. */
export type ResultadoRecomendacion =
  | { readonly tipo: "PENDIENTE" }
  | {
      readonly tipo: "MEDIDO";
      /** «AAAA-MM-DD» del precio con el que se midió. */
      readonly fechaMedicion: string;
      readonly precioMedido: number;
      /** Variación del precio medido contra el de referencia de la recomendación, en puntos porcentuales (10 = +10 %). */
      readonly variacionPct: number;
    };

export interface RecomendacionPasada {
  readonly id: string;
  /** «AAAA-MM-DD» en que se dio. */
  readonly fecha: string;
  /** Lo que dijo la IA: uno de los tres veredictos cerrados. */
  readonly recomendacion: VeredictoIa;
  /** El precio con el que se midió; null si no quedó guardado. */
  readonly precioReferencia: number | null;
  readonly resultado: ResultadoRecomendacion;
}

export interface RecomendacionesHoja {
  /** Las más recientes arriba, hasta `MAX_RECOMENDACIONES_HOJA`. */
  readonly filas: readonly RecomendacionPasada[];
  /** Las que hay y no se pintan. */
  readonly omitidas: number;
}

export const RECOMENDACIONES_HOJA_VACIAS: RecomendacionesHoja = { filas: [], omitidas: 0 };

const porRecienteLuegoId = (a: RecomendacionPasada, b: RecomendacionPasada): number =>
  a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Sin argumentos (hoy: R-MEM no existe) es el estado vacío; con ellas, las últimas ordenadas, sin tocar la entrada. Las filas cuyo
 * veredicto no es uno de los tres se descartan (no cuentan como omitidas ni ocupan lugar).
 */
export function armarRecomendaciones(recomendaciones: readonly RecomendacionPasada[] = []): Seccion<RecomendacionesHoja> {
  const orden = recomendaciones.filter((r) => esVeredictoIa(r.recomendacion)).sort(porRecienteLuegoId);
  return { tipo: "OK", valor: { filas: orden.slice(0, MAX_RECOMENDACIONES_HOJA), omitidas: Math.max(0, orden.length - MAX_RECOMENDACIONES_HOJA) } };
}
