/** Deja lista la pregunta escrita antes de entregarla. El servidor la vuelve a validar: esto es comodidad. */

export const LARGO_MAXIMO_PREGUNTA = 300;

/** Un corte puede dejar sola la primera mitad de un emoji. */
const MEDIO_CARACTER_AL_FINAL = /[\uD800-\uDBFF]$/;

const CONTROLES = /\p{Cc}/gu;
/** Cambian el orden en que se lee el texto. */
const BIDIRECCIONALES = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Algo que se vea: ni espacio ni carácter invisible. Solo se pregunta; no quita el U+200D que une un emoji. */
const ALGO_VISIBLE = /[^\s\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

/** Limpia, recorta y limita a 300. Sin nada visible: `null`. */
export function normalizarPregunta(texto: string): string | null {
  const sinControles = texto.replace(CONTROLES, " ").replace(BIDIRECCIONALES, "");
  const limpia = sinControles.trim().slice(0, LARGO_MAXIMO_PREGUNTA).replace(MEDIO_CARACTER_AL_FINAL, "").trimEnd();
  return ALGO_VISIBLE.test(limpia) ? limpia : null;
}
