/**
 * El texto del prompt `resumen-reglas-v6` (REGLAS). Es el v5 (`textos-reglas-v5.ts`, que no cambia ni un byte y queda recalculable en `PROMPTS_HISTORICOS_REGLAS`) con una sola
 * frase corregida: el v5 decía que el sistema escribe «el número de la regla cuando una especie tiene varias», y desde REGLAS-SUJETO H1 (validador-v8) el sistema nombra la regla por su
 * propio dato (su nivel o su plazo), no por un número: ahora dice que el sistema escribe de qué regla se trata. Sin dígitos fuera de los ids de ejemplo H01 a H04.
 */
import { TEXTO_PROMPT_REGLAS_V5 } from "./textos-reglas-v5";

const FRASE_V5 = "el número de la regla cuando una especie tiene varias";
const FRASE_V6 = "de qué regla se trata cuando una especie tiene varias";

function corregido(): string {
  if (!TEXTO_PROMPT_REGLAS_V5.includes(FRASE_V5)) throw new Error("El prompt REGLAS v5 ya no trae la frase que el v6 corrige.");
  return TEXTO_PROMPT_REGLAS_V5.replace(FRASE_V5, FRASE_V6);
}

export const TEXTO_PROMPT_REGLAS_V6: string = corregido();
