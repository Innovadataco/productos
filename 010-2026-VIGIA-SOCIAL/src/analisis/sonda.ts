/**
 * La sonda: ¿el modelo está vivo? Clasifica un texto fijo, propio e inventado, por el mismo camino que una mención.
 * Así un código de error no tiene que decir de quién fue la culpa.
 */
import type { Clasificador } from "@/clasificador/clasificador";

export type Sonda = (senal: AbortSignal) => Promise<boolean>;

const TEXTO_DE_SONDA = "Hoy la atención en la ventanilla fue normal y no hubo novedades.";

export function crearSonda(clasificador: Clasificador): Sonda {
  return async (senal) => {
    try {
      const { estado } = await clasificador.clasificar({ texto: TEXTO_DE_SONDA }, senal);
      return estado === "clasificada";
    } catch {
      // Cualquier excepción quiere decir lo mismo: no se puede contar con el modelo. Quien sondea lo registra.
      return false;
    }
  };
}
