/**
 * Única validación y normalización de un correo. La expresión se define solo aquí; el CHECK de la base la repite. Solo
 * admite ASCII imprimible, así que las letras que se ven iguales y los caracteres invisibles quedan fuera.
 */
import { ErrorMostrable } from "@/errores";
import { LARGO_MAXIMO_CORREO } from "./texto";

/** ASCII imprimible sin espacio, con exactamente una `@` y algo a cada lado. */
export const FUENTE_FORMA_CORREO = "^[!-?A-~]+@[!-?A-~]+$";

const FORMA_CORREO = new RegExp(FUENTE_FORMA_CORREO);
/** Solo el espacio ASCII: `trim()` quitaría también tabuladores, saltos de línea y espacios Unicode. */
const ESPACIOS_DE_LOS_EXTREMOS = /^ +|(?<! ) +$/g;

/** El correo no se repite en el mensaje: es un dato personal y viene de fuera. */
export function normalizarCorreo(texto: string): string {
  const limpio = texto.replace(ESPACIOS_DE_LOS_EXTREMOS, "");
  // La forma se exige ANTES de pasar a minúsculas: el signo Kelvin (U+212A) en minúscula es una «k» normal.
  if (limpio.length > LARGO_MAXIMO_CORREO || !FORMA_CORREO.test(limpio)) {
    throw new ErrorMostrable("El correo no tiene forma de correo.");
  }
  return limpio.toLowerCase();
}
