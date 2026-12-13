/**
 * Riesgo de la acción en la hoja de vida (lo que mostraba /analisis, ya retirada, H4b): el peso, el rendimiento a 1, 3, 6 y 12
 * meses, la volatilidad, la caída máxima y la contribución al riesgo del portafolio de ESA especie. Puro.
 * No calcula nada: toma la fila de la especie del `Analisis` que ya entregó UN solo `analizar()` sobre el portafolio vivo
 * (el peso y la contribución dependen del portafolio entero) y la pasa por `filaDeRiesgo`, la misma que usaba /analisis.
 * Una especie cerrada no tiene peso ni contribución: se dice «la especie ya no está en el portafolio», nunca un 0.
 * Tipos locales: los del contrato de la hoja los define otra rebanada (tipos.ts).
 */
import type { Analisis } from "@/analisis/tipos";
import { filaDeRiesgo, ROTULO_VOLATILIDAD_PORTAFOLIO, type FilaRiesgo } from "./fila-riesgo";

export const ESPECIE_CERRADA = "la especie ya no está en el portafolio";
export const SIN_ANALISIS = "el análisis no trae esta especie";

export type RiesgoDeLaEspecie =
  /** `rotuloVolatilidad`: la de la fila es la de la ventana común del portafolio, no la de los rangos de la acción. */
  | ({ readonly estado: "EN_PORTAFOLIO"; readonly id: string; readonly rotuloVolatilidad: typeof ROTULO_VOLATILIDAD_PORTAFOLIO } & FilaRiesgo)
  | { readonly estado: "CERRADA"; readonly id: string; readonly texto: string }
  /** El análisis no la trae ni viva ni cerrada: no se afirma que esté cerrada. */
  | { readonly estado: "SIN_ANALISIS"; readonly id: string; readonly texto: string };

export function riesgoDeLaEspecie(analisis: Analisis, instrumentoId: string): RiesgoDeLaEspecie {
  const viva = analisis.especies.find((e) => e.instrumentoId === instrumentoId);
  if (viva !== undefined) return { estado: "EN_PORTAFOLIO", id: instrumentoId, rotuloVolatilidad: ROTULO_VOLATILIDAD_PORTAFOLIO, ...filaDeRiesgo(viva) };
  if (analisis.sinTenencia.some((s) => s.instrumentoId === instrumentoId)) return { estado: "CERRADA", id: instrumentoId, texto: ESPECIE_CERRADA };
  return { estado: "SIN_ANALISIS", id: instrumentoId, texto: SIN_ANALISIS };
}
