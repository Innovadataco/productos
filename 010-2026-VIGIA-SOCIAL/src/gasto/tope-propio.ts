/** El segundo tope, el de lo propio: la misma regla para quien reserva y para la pantalla. Pura. */

/** «Mal puesto» es un parámetro mal configurado; el otro, gasto que llegó a su límite. */
export type DetenidoPropio = "tope_propio" | "tope_propio_mal_puesto";

export interface TopesPropios {
  /** El parámetro vigente. */
  readonly configurado: number;
  /** El que quedó fijado en el ciclo. */
  readonly delCiclo: number;
  readonly topeDelCiclo: number;
}

/** El que rige: el fijado en el ciclo, o el configurado si es menor (bajar rige ya). */
export const topePropioVigente = ({ configurado, delCiclo }: TopesPropios): number => Math.min(delCiclo, configurado);

/**
 * El tope propio va siempre por debajo del tope del ciclo. Si no, lo propio no se lee: no se recorta ni se inventa
 * otro número.
 */
export function detenidoLoPropio(t: TopesPropios, gastado: number, peor: number): DetenidoPropio | null {
  if (t.configurado >= t.topeDelCiclo) return "tope_propio_mal_puesto";
  return gastado + peor > topePropioVigente(t) ? "tope_propio" : null;
}
