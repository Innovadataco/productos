import "server-only";
/**
 * Lo que lee el tablero para «Riesgo y puntos para revisar» (BORRADO de /analisis). Solo lectura y sin recalcular nada:
 * - El análisis del portafolio es el mismo que arma la hoja de vida (`leerPortafolioDelTablero`), con el tablero que el
 *   tablero ya leyó (no se lee dos veces); el motor puro src/analisis/ calcula. Si no se pudo armar (error de lectura o de
 *   cálculo), devuelve null: la página lo dice y sigue.
 * - Las reglas de la versión del plan que rige hoy (`vigenteEn`, la de /plan) alimentan los puntos para revisar; al motor se le
 *   pasa de cada regla solo lo que mide (ni la acción, ni la cantidad, ni el texto libre).
 * - La composición (acciones, fondo y total) sale del mismo análisis; del fondo solo se agrega la procedencia de su valor de unidad.
 * - Los nombres salen del tablero (vivas y cerradas) y, los del fondo, de la historia ya leída.
 * - Con qué cierres se calculó (día, hora, fuente y días hábiles de atraso) sale del mismo tablero y del reloj y el calendario que recibe.
 * - Un fallo de la base al leer el plan se propaga (el del análisis no: `leerPortafolioDelTablero` lo atrapa, lo registra como «tablero-riesgo» y devuelve null).
 */
import type { PrismaClient } from "@prisma/client";
import { observaciones } from "@/analisis/observaciones";
import type { FondoParaAnalisis, ReglaParaAnalisis } from "@/analisis/tipos";
import { leerReglas, leerVersiones } from "@/plan/lectura";
import { diaIso } from "@/precios/horario";
import type { Tablero } from "@/tablero/calculo";
import { horaColombia } from "../../_comun/fecha-dato/hora";
import type { Procedencia } from "../../_comun/fecha-dato/tipos";
import { leerPortafolioDelTablero } from "../../operar/hoja/analisis";
import { vigenteEn } from "../../plan/vista";
import type { ContextoAtraso } from "../serializar";
import { procedenciasDeCierres } from "./procedencias";
import { aVistaRiesgo, type VistaRiesgo } from "./vista";

/** El nombre con que el tablero registra un fallo al armar el análisis. */
const ORIGEN = "tablero-riesgo";

/** De una regla, solo lo que el motor mide. */
const paraAnalisis = (r: ReglaParaAnalisis): ReglaParaAnalisis => ({ id: r.id, instrumentoId: r.instrumentoId, condicion: r.condicion, nivel: r.nivel, plazoHasta: r.plazoHasta });

const nombresDe = (t: Tablero, fondos: ReadonlyMap<string, string>): ReadonlyMap<string, string> =>
  new Map([...fondos, ...[...t.filas, ...t.cerradas].map((f) => [f.instrumentoId, f.nemotecnico] as const)]);

/**
 * La procedencia del valor de unidad de cada fondo (el del día con que se valoró): la fuente y cuándo la trajo 008. Es la única
 * consulta que la composición agrega: una por fondo con valor (ninguna si no hay fondos), en paralelo.
 */
async function procedenciasDeFondos(db: PrismaClient, fondos: readonly FondoParaAnalisis[]): Promise<ReadonlyMap<string, Procedencia>> {
  const filas = await Promise.all(
    fondos.map((f) =>
      db.valorUnidadFondo.findFirst({
        where: { fondoId: f.instrumentoId, fechaValor: f.dia, reemplazadoEn: null },
        select: { fuente: true, traidoEn: true },
        orderBy: [{ traidoEn: "desc" }, { id: "desc" }],
      }),
    ),
  );
  return new Map(fondos.map((f, k) => [f.instrumentoId, { dia: diaIso(f.dia), traidoEn: filas[k] ? horaColombia(filas[k]!.traidoEn) : null, fuente: filas[k]?.fuente ?? null }]));
}

/** `hoy`: el día de Colombia (medianoche UTC), el mismo con que se arma el análisis. `atraso`: el reloj y el calendario de la BVC con que se cuentan los días hábiles de atraso de los cierres. */
export async function datosDeRiesgo(db: PrismaClient, tablero: Tablero, hoy: Date, atraso: ContextoAtraso): Promise<VistaRiesgo | null> {
  const leido = await leerPortafolioDelTablero(db, hoy, tablero, ORIGEN);
  if (leido.tipo !== "OK") return null;
  const { analisis, fondos, fondosSinValor, nombresFondos } = leido.valor;
  const [procedencias, versiones] = await Promise.all([procedenciasDeFondos(db, fondos), leerVersiones(db)]);
  const vigente = vigenteEn(versiones, hoy);
  const reglas = vigente ? await leerReglas(db, vigente.id) : [];
  return aVistaRiesgo({
    analisis,
    observaciones: observaciones(analisis, { reglas: reglas.map(paraAnalisis) }, hoy),
    nombres: nombresDe(tablero, nombresFondos),
    cierres: procedenciasDeCierres(tablero, atraso),
    fondos: { sinValor: fondosSinValor, procedencias },
  });
}
