/**
 * La sonda: ¿el modelo está vivo? Clasifica un texto fijo, propio e inventado, por el mismo camino que una mención.
 * Así un código de error no tiene que decir de quién fue la culpa.
 */
import type { Clasificador, Resultado } from "@/clasificador/clasificador";
import { motivoMostrable } from "@/errores";

/** Nulo si pasó; si no, por qué, en palabras que se pueden registrar. */
export type Sonda = (senal: AbortSignal) => Promise<string | null>;

const TEXTO_DE_SONDA = "Hoy la atención en la ventanilla fue normal y no hubo novedades.";

function fallaDe(r: Resultado): string | null {
  if (r.estado === "clasificada") return null;
  return r.estado === "sin_saldo" ? r.estado : `${r.estado}: ${r.motivo}`;
}

export function crearSonda(clasificador: Clasificador): Sonda {
  return async (senal) => {
    try {
      return fallaDe(await clasificador.clasificar({ texto: TEXTO_DE_SONDA }, senal));
    } catch (error) {
      // Cualquier excepción quiere decir lo mismo: no se puede contar con el modelo.
      return motivoMostrable(error);
    }
  };
}
