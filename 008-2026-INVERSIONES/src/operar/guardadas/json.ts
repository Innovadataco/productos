/**
 * D-038 · lo que entra a un jsonb de la simulación guardada. Puro.
 * - `aJsonGuardable`: copia por JSON (sin `undefined`, sin Date ni bigint) y los números con decimales pasan a TEXTO: el JSON canónico de la huella solo
 *   admite enteros seguros (src/ia/hash.ts). Así la pestaña guardada es la misma que va a la pantalla, con los decimales como texto.
 * - `sinControles`: el texto sin caracteres de control, de formato ni U+0000 (los mismos que rechaza `armarFila`).
 */
import type { JsonValor } from "./tipos";

/**
 * Controles C0 y C1, TODOS los de formato Unicode (`\p{Cf}`: guion blando, marcas de dirección, cero ancho, BOM, etiquetas, controles de formato musical…), los separadores de línea y de párrafo,
 * y los rellenos invisibles que no son `Cf` (U+034F, U+115F, U+1160, U+3164, U+180E). La MISMA lista que `CONTROL` de fila.ts (security B-2): una prueba las compara.
 */
export const PATRON_CONTROLES = "[\\u0000-\\u001F\\u007F-\\u009F\\p{Cf}\\u034F\\u115F\\u1160\\u3164\\u180E\\u2028\\u2029]";
const CONTROLES = new RegExp(PATRON_CONTROLES, "gu");

export const sinControles = (texto: string): string => texto.replace(CONTROLES, "");

function deNumeros(valor: unknown): JsonValor {
  if (typeof valor === "number") return Number.isSafeInteger(valor) && !Object.is(valor, -0) ? valor : String(valor);
  if (Array.isArray(valor)) return valor.map(deNumeros);
  if (valor !== null && typeof valor === "object") return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, deNumeros(v)]));
  return valor as JsonValor;
}

export function aJsonGuardable(valor: unknown): JsonValor {
  const copia = JSON.parse(JSON.stringify(valor)) as unknown;
  return deNumeros(copia);
}
