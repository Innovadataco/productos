/** Deja lista la pregunta escrita antes de entregarla. El servidor la vuelve a validar: esto es comodidad. */

export const LARGO_MAXIMO_PREGUNTA = 300;

/** Un corte puede dejar sola la primera mitad de un emoji. */
const MEDIO_CARACTER_AL_FINAL = /[\uD800-\uDBFF]$/;

/** Recorta y limita a 300. Vacía o solo espacios: `null`. */
export function normalizarPregunta(texto: string): string | null {
  const limpia = texto.trim().slice(0, LARGO_MAXIMO_PREGUNTA).replace(MEDIO_CARACTER_AL_FINAL, "").trimEnd();
  return limpia === "" ? null : limpia;
}
