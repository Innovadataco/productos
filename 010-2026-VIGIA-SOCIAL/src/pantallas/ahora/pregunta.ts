/** Deja lista la pregunta escrita antes de entregarla. El servidor la vuelve a validar: esto es comodidad. */

export const LARGO_MAXIMO_PREGUNTA = 300;

/** Un corte puede dejar sola la primera mitad de un emoji. */
const MEDIO_CARACTER_AL_FINAL = /[\uD800-\uDBFF]$/;

/** Controles y separadores de línea o de párrafo. */
const SEPARAN = /[\p{Cc}\u2028\u2029]/gu;
/** Cambian el orden en que se lee el texto, o no se ven. Se quedan U+200C y U+200D, que unen letras y emojis, y U+FE0F, que da color al emoji. */
const SOBRAN =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0E\uFEFF\uFFA0\uFFF0-\uFFFB\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0100}-\u{E01EF}]/gu;
/** Las etiquetas no se ven y pueden esconder texto: solo se quedan las de una bandera regional completa. */
const ETIQUETAS = /(\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{3,6}\u{E007F})|[\u{E0000}-\u{E007F}]/gu;
/** Espacios y uniones que quedan sin nada que unir al final. */
const COLGANDO = /[\s\u200D]+$/;
/** Algo que se vea: ni espacio ni carácter invisible. Solo se pregunta; no quita el U+200D que une un emoji. */
const ALGO_VISIBLE = /[^\s\p{Cf}\p{Default_Ignorable_Code_Point}]/u;

/** Solo limpia caracteres, sin tope ni recorte. Vale para la pregunta y para el texto del agente. */
export function limpiarTexto(texto: string): string {
  return texto.toWellFormed().replace(SEPARAN, " ").replace(SOBRAN, "").replace(ETIQUETAS, "$1");
}

/** La pregunta: limpia, recortada y de 300 como mucho. Sin nada visible: `null`. */
export function normalizarPregunta(texto: string): string | null {
  const cortada = limpiarTexto(texto).trim().slice(0, LARGO_MAXIMO_PREGUNTA);
  const limpia = cortada.replace(MEDIO_CARACTER_AL_FINAL, "").replace(COLGANDO, "");
  return ALGO_VISIBLE.test(limpia) ? limpia : null;
}
