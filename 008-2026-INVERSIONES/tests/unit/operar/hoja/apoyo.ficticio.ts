// Apoyo INVENTADO de las pruebas de la hoja de vida (rangos y riesgo): ids FICTICIA-*, días de 2026 y 2027, números raros.
// Nada sale de una base. No es una prueba.
import type { Historia, EntradasProyeccion, PosicionEntrada } from "@/proyecciones/tipos";
import { dia, diasHabiles, iso, sumar } from "../../proyecciones/ficticio";

export { accion, dia, diasHabiles, iso, sumar } from "../../proyecciones/ficticio";
export { retornosRepetidos, serieDePrecios, serieDeRetornos } from "../../analisis/fixtures/portafolio.ficticio";

/** Un festivo inventado por año, para que 2026 y 2027 cuenten como sembrados. */
export const FESTIVOS = ["2026-06-17", "2027-06-16"].map(dia);

/** 300 ruedas desde el 2 de marzo de 2026: terminan en 2027. */
export const DIAS_300 = diasHabiles("2026-03-02", 300, FESTIVOS);

export function entradasDe(posiciones: readonly PosicionEntrada[], extra: Partial<EntradasProyeccion> = {}): EntradasProyeccion {
  const ultimos = posiciones.flatMap((p) => (p.tipo === "ACCION" ? p.cierres.map((c) => c.dia.getTime()) : []));
  return {
    hoy: sumar(new Date(Math.max(...ultimos)), 3), posiciones, escisiones: [], cierresDestino: {}, noHabiles: FESTIVOS, incompletas: [], ...extra,
  };
}

/** Una historia de una columna armada a mano: factores diarios dados, sin dividendos. */
export function historiaDe(dias: readonly string[], factores: readonly number[], ruedasPorMes = 21): Historia {
  if (factores.length !== dias.length - 1) throw new Error("un factor por retorno");
  return { dias, T: factores.length, K: 1, factores: Float64Array.from(factores), rendimientos: new Float64Array(factores.length), ruedasPorMes };
}

export const diasIso = (ds: readonly Date[]): string[] => ds.map(iso);
