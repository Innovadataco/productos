/**
 * Los moldes de frase de REGLAS para el prompt v4. Cada clave de dato (todas menos el nombre de la especie y el ancla de la regla)
 * tiene un molde derivado de su etiqueta del catálogo: «La/El <etiqueta> de la especie [nombre] es/son [dato].». Si la etiqueta ya
 * trae «de la especie», el nombre va justo después de ella; si no, el molde la agrega al final de la etiqueta. Una regla del
 * portafolio (política de sujeto OPCIONAL) tiene además el molde sin «de la especie [nombre]». Puro: las etiquetas salen del
 * catálogo; solo el artículo está escrito aquí. Sin datos ni dígitos.
 *
 * Forma: «La regla tocada de la especie [nombre] es [dato].», donde [nombre] es la referencia del campo especie y [dato], la del
 * propio dato (dos ids distintos).
 */
import { CATALOGO, CLAVE_ANCLA_REGLA, CLAVE_NOMBRE_ESPECIE, type ClaveAnclaRegla, type ClaveNombreEspecie, type ClaveReglas } from "../catalogo";

export const MARCADOR_NOMBRE = "[nombre]";
export const MARCADOR_DATO = "[dato]";
const DE_LA_ESPECIE = "de la especie";
const SEPARADOR_DE_MOLDES = " ";

export type ClaveMoldeReglas = Exclude<ClaveReglas, ClaveNombreEspecie | ClaveAnclaRegla>;

type Articulo = "El" | "La" | "Los";

/** El artículo de la etiqueta de cada dato (el catálogo no lleva artículos): «Los» pide «son»; los demás, «es». `satisfies` obliga a dar uno por clave nueva. */
export const ARTICULOS = {
  CIERRE_ESPECIE: "El",
  FECHA_CIERRE_ESPECIE: "La",
  REGLA_NIVEL: "El",
  REGLA_TOCADA: "La",
  REGLA_EN_EL_NIVEL: "El",
  REGLA_DISTANCIA: "La",
  REGLA_SIN_CIERRE_AL_DIA: "La",
  REGLA_PLAZO: "El",
  REGLA_DIAS_AL_PLAZO: "Los",
  PROXIMO_EX_DIVIDENDO: "La",
  DIAS_A_EX_DIVIDENDO: "Los",
  DIVIDENDO_POR_ACCION: "El",
  DIVIDENDO_FECHA_PAGO: "La",
  DIVIDENDO_BRUTO_ESTIMADO: "El",
} as const satisfies Record<ClaveMoldeReglas, Articulo>;

/** Las claves con molde, en el orden del catálogo. */
export const CLAVES_CON_MOLDE_REGLAS: readonly ClaveMoldeReglas[] = Object.freeze(
  (Object.keys(CATALOGO.REGLAS) as ClaveReglas[]).filter((c): c is ClaveMoldeReglas => c !== CLAVE_NOMBRE_ESPECIE && c !== CLAVE_ANCLA_REGLA),
);

const esClaveConMolde = (clave: string): clave is ClaveMoldeReglas => (CLAVES_CON_MOLDE_REGLAS as readonly string[]).includes(clave);

/** La etiqueta con «de la especie [nombre]» (o sin ellas, en una regla del portafolio). */
function etiquetaConNombre(etiqueta: string, conEspecie: boolean): string {
  if (!conEspecie) return etiqueta;
  const [antes, despues] = etiqueta.split(DE_LA_ESPECIE).map((parte) => parte.trim());
  if (antes !== undefined && despues !== undefined) return [antes, DE_LA_ESPECIE, MARCADOR_NOMBRE, ...(despues === "" ? [] : [despues])].join(" ");
  return `${etiqueta} ${DE_LA_ESPECIE} ${MARCADOR_NOMBRE}`;
}

/**
 * El molde de la clave. Con especie lleva «de la especie [nombre]»; sin ella (solo las reglas del portafolio, política OPCIONAL) no.
 * Una clave sin molde (el nombre, el ancla, una desconocida) o un dato exigido de especie sin especie lanza RangeError.
 */
export function moldeReglas(clave: ClaveMoldeReglas, conEspecie: boolean): string {
  if (!esClaveConMolde(clave)) throw new RangeError("La clave no tiene molde en REGLAS.");
  const entrada = CATALOGO.REGLAS[clave];
  if (!conEspecie && entrada.politicaSujeto !== "OPCIONAL") throw new RangeError("El dato exige una especie: su molde lleva el nombre.");
  const articulo = ARTICULOS[clave];
  return `${articulo} ${etiquetaConNombre(entrada.etiqueta, conEspecie)} ${articulo === "Los" ? "son" : "es"} ${MARCADOR_DATO}.`;
}

/** Los moldes con especie de todos los datos, en una línea (para el prompt). */
export const textoDeMoldesReglasConEspecie = (): string => CLAVES_CON_MOLDE_REGLAS.map((c) => moldeReglas(c, true)).join(SEPARADOR_DE_MOLDES);

/** Los moldes sin especie de las reglas del portafolio, en una línea (para el prompt). */
export const textoDeMoldesReglasDePortafolio = (): string =>
  CLAVES_CON_MOLDE_REGLAS.filter((c) => CATALOGO.REGLAS[c].politicaSujeto === "OPCIONAL").map((c) => moldeReglas(c, false)).join(SEPARADOR_DE_MOLDES);
