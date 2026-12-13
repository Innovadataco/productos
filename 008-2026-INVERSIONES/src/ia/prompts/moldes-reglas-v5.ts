/**
 * Los moldes de frase de REGLAS para el prompt v5. Un molde por clave de dato (las mismas que en v4), derivado de la etiqueta del catálogo:
 * «La/El <etiqueta> es/son [dato].», SIN el nombre de la especie y sin «de la especie»: el sujeto de cada dato lo escribe el código
 * (`validador/sujeto-reglas.ts`: «De la especie X,», «Del portafolio,», «De la regla del nivel $ N de la especie X,»: v8, por su dato). La etiqueta que ya traía «de la especie» (el
 * cierre) la pierde, para que el sujeto no quede dicho dos veces. Un solo molde por clave, de una especie o del portafolio. Puro: las etiquetas
 * salen del catálogo; el artículo, de `moldes-reglas.ts` (el de v4, que no cambia). Sin datos ni dígitos.
 */
import { CATALOGO } from "../catalogo";
import { ARTICULOS, CLAVES_CON_MOLDE_REGLAS, MARCADOR_DATO, type ClaveMoldeReglas } from "./moldes-reglas";

const DE_LA_ESPECIE_AL_FINAL = / de la especie$/u;
const SEPARADOR_DE_MOLDES = " ";

/** El molde de la clave; una clave sin molde (el nombre, el ancla, una desconocida) lanza RangeError. */
export function moldeReglasV5(clave: ClaveMoldeReglas): string {
  if (!(CLAVES_CON_MOLDE_REGLAS as readonly string[]).includes(clave)) throw new RangeError("La clave no tiene molde en REGLAS.");
  const articulo = ARTICULOS[clave];
  return `${articulo} ${CATALOGO.REGLAS[clave].etiqueta.replace(DE_LA_ESPECIE_AL_FINAL, "")} ${articulo === "Los" ? "son" : "es"} ${MARCADOR_DATO}.`;
}

/** Los moldes de todos los datos, en una línea (para el prompt). */
export const textoDeMoldesReglasV5 = (): string => CLAVES_CON_MOLDE_REGLAS.map(moldeReglasV5).join(SEPARADOR_DE_MOLDES);
