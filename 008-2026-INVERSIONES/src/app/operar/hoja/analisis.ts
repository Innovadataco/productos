import "server-only";
/**
 * El análisis del portafolio que necesita la fila de riesgo de la hoja de vida (H10): el peso y el aporte al riesgo de una acción dependen del
 * portafolio ENTERO, así que se arma con lo mismo que usaba /analisis, ya retirada (el tablero, la historia de /proyecciones, el diario y los fondos) y con el
 * motor `analizar`; aquí no se calcula nada a mano. Solo lectura. Es opcional para la hoja: si no se puede leer, devuelve el error y la hoja sale
 * con «No se pudo calcular el riesgo del portafolio»; al registro va solo el código (el mensaje de Prisma puede traer la URL de la base).
 */
import type { PrismaClient } from "@prisma/client";
import { analizar } from "@/analisis/analizar";
import { fondosDeHistoria } from "@/analisis/fondo";
import type { Analisis, FondoParaAnalisis } from "@/analisis/tipos";
import type { Seccion } from "@/operar/hoja/tipos";
import type { Tablero } from "@/tablero/calculo";
import { leerDiario } from "@/plan/lectura";
import { leerEntradas } from "@/proyecciones/leer";
import { obtenerResumen } from "@/tablero/datos";
import { registrarFalloDeBase } from "../../_comun/sin-base";

/** El origen del registro de un fallo, por omisión el de la hoja de vida; el tablero pasa el suyo. */
const ORIGEN_POR_OMISION = "operar-hoja-analisis";

/** Lo que arma el análisis y lo que la historia ya trae del fondo (sin leer nada más). */
export interface PortafolioLeido {
  readonly analisis: Analisis;
  /** Los fondos con valor (con el día del valor de unidad con que se valoraron). */
  readonly fondos: readonly FondoParaAnalisis[];
  /** Fondos vivos sin valor de unidad hasta hoy: por id. */
  readonly fondosSinValor: readonly string[];
  /** id → nombre de cada fondo de la historia. */
  readonly nombresFondos: ReadonlyMap<string, string>;
}

/**
 * `tablero`: el que /operar ya leyó para su informe (se pasa para no leerlo dos veces: es el cálculo más caro); sin él, se lee aquí. La historia, el diario y (si
 * falta) el tablero no dependen unos de otros: se leen a la vez. `origen`: con qué nombre se registra un fallo (la hoja de vida y el tablero lo leen).
 */
export async function leerPortafolioDelTablero(db: PrismaClient, hoy: Date, tablero?: Tablero, origen: string = ORIGEN_POR_OMISION): Promise<Seccion<PortafolioLeido>> {
  try {
    const [tableroLeido, historia, diario] = await Promise.all([
      tablero ?? obtenerResumen(db).then((r) => r.tablero),
      leerEntradas(db, hoy),
      leerDiario(db, hoy, null),
    ]);
    const fondos = fondosDeHistoria(historia);
    const analisis = analizar({ hoy, historia, tablero: tableroLeido, decisiones: [...diario.resultados.values()], fondos: fondos.fondos });
    const nombresFondos = new Map(historia.posiciones.flatMap((p) => (p.tipo === "FONDO" ? [[p.instrumentoId, p.nombre] as const] : [])));
    return { tipo: "OK", valor: { analisis, fondos: fondos.fondos, fondosSinValor: fondos.sinValor, nombresFondos } };
  } catch (error) {
    registrarFalloDeBase(origen, error);
    return { tipo: "ERROR", codigo: "LECTURA_FALLIDA" };
  }
}

/** Solo el análisis (la fila de riesgo de la hoja de vida). */
export async function leerAnalisisDelPortafolio(db: PrismaClient, hoy: Date, tablero?: Tablero): Promise<Seccion<Analisis>> {
  const r = await leerPortafolioDelTablero(db, hoy, tablero);
  return r.tipo === "OK" ? { tipo: "OK", valor: r.valor.analisis } : r;
}
