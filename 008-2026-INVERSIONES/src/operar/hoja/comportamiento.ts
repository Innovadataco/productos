/**
 * La sección plegable «Comportamiento y riesgo» de la hoja de vida (diseño v1.2): el comportamiento del rango elegido y el
 * riesgo de la acción, juntos. Puro: solo une `comportamientoDeRangos` (rangos.ts) y `riesgoDeLaEspecie` (riesgo.ts) sobre
 * el `Analisis` de un solo `analizar()` y las entradas de la historia que ya se leyeron. Los cinco rangos salen de una vez:
 * el selector de la hoja cambia el rango sin volver a calcular.
 */
import type { Analisis } from "@/analisis/tipos";
import type { AccionEntrada, EntradasProyeccion } from "@/proyecciones/tipos";
import { comportamientoDeRangos, type ComportamientoRango, type Rango } from "./rangos";
import { riesgoDeLaEspecie, type RiesgoDeLaEspecie } from "./riesgo";

export const RANGO_POR_OMISION: Rango = "1A";

export interface EntradaComportamiento {
  /** De UN `analizar()` sobre el portafolio vivo. */
  readonly analisis: Analisis;
  /** Las entradas de la historia con que se armó ese análisis. */
  readonly historia: EntradasProyeccion;
  readonly instrumentoId: string;
  readonly rango?: Rango;
}

export interface ComportamientoYRiesgo {
  readonly rangos: Readonly<Record<Rango, ComportamientoRango>>;
  readonly elegido: ComportamientoRango;
  readonly riesgo: RiesgoDeLaEspecie;
}

export function comportamientoYRiesgo(e: EntradaComportamiento): ComportamientoYRiesgo {
  const accion = e.historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === e.instrumentoId);
  const rangos = comportamientoDeRangos(e.historia, accion);
  return { rangos, elegido: rangos[e.rango ?? RANGO_POR_OMISION], riesgo: riesgoDeLaEspecie(e.analisis, e.instrumentoId) };
}
