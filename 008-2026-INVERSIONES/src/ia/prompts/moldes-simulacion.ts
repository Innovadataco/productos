/**
 * Los moldes del prompt de SIMULACION (`resumen-simulacion-v2`): la frase y el ítem de cada punto, derivados de la etiqueta del
 * catálogo (`CATALOGO.SIMULACION[clave].etiqueta`) y de la palabra de cada rango (`ETIQUETA_RANGO`), nunca escritos a mano. Así
 * el texto del prompt no se desvía de lo que el validador espera. Puro, sin datos del paquete ni dígitos.
 *
 * Un molde lleva dos marcadores: [nombre] (el id del nombre de la especie) y [punto] (el id del propio punto). El nombre va
 * justo después de «de la especie»; si la etiqueta no la trae (el nivel de la regla), se agrega «de la especie [nombre]» al final
 * de la etiqueta. El punto va una sola vez. El ítem no lleva verbos ni punto final y, si el nombre quedara pegado al punto, se
 * intercala «en» (dos referencias seguidas son CITA_PEGADA). Cada molde se confirma solo si `validarSalida` lo acepta
 * (`tests/unit/ia/simulacion/salida-ideal-v2.test.ts`): si no pasa, se ajusta el molde, nunca el validador.
 */
import { ETIQUETA_RANGO } from "../../analisis/puntos/etiquetas";
import type { ClavePunto } from "../../analisis/puntos/tipos";
import { CATALOGO, CLAVE_ANCLA_REGLA, CLAVE_NOMBRE_ESPECIE, type ClaveAnclaRegla, type ClaveNombreEspecie, type ClaveSimulacion } from "../catalogo";

export type ClaveMolde = Exclude<ClaveSimulacion, ClaveNombreEspecie | ClaveAnclaRegla>;

export const MARCADOR_NOMBRE = "[nombre]";
export const MARCADOR_PUNTO = "[punto]";
export const MARCADOR_PALABRA = "[palabra]";

/** Las claves con molde: las del catálogo de SIMULACION sin el nombre de la especie ni el ancla de la regla. */
export const CLAVES_CON_MOLDE: readonly ClaveMolde[] = Object.freeze(
  (Object.keys(CATALOGO.SIMULACION) as ClaveSimulacion[]).filter((c): c is ClaveMolde => c !== CLAVE_NOMBRE_ESPECIE && c !== CLAVE_ANCLA_REGLA),
);

/** El artículo de la frase: el género del sujeto (el peso, la concentración...). `satisfies` obliga a dar uno por clave nueva. */
export const ARTICULO = Object.freeze({
  PESO_ESPECIE: "El",
  PUNTO_CONCENTRACION: "La",
  PUNTO_CONTRIBUCION_RIESGO: "La",
  PUNTO_EFECTO_CAIDA: "El",
  PROBABILIDAD_BAJO_APORTADO: "La",
  PUNTO_NIVEL_REGLA: "La",
} as const satisfies Record<ClaveMolde, "El" | "La">);

/** Las claves del paso 1 (`ETIQUETA_RANGO`) que junta cada clave de SIMULACION: el nivel de la regla junta las tres de la regla. */
const CLAVES_DEL_PASO_1: Readonly<Record<ClaveMolde, readonly ClavePunto[]>> = Object.freeze({
  PESO_ESPECIE: ["PESO_ESPECIE"],
  PUNTO_CONCENTRACION: ["PUNTO_CONCENTRACION"],
  PUNTO_CONTRIBUCION_RIESGO: ["PUNTO_CONTRIBUCION_RIESGO"],
  PUNTO_EFECTO_CAIDA: ["PUNTO_EFECTO_CAIDA"],
  PROBABILIDAD_BAJO_APORTADO: ["PROBABILIDAD_BAJO_APORTADO"],
  PUNTO_NIVEL_REGLA: ["REGLA_TOCADA", "REGLA_EN_EL_NIVEL", "REGLA_DISTANCIA"],
});

const DE_LA_ESPECIE = "de la especie";
const mayuscula = (texto: string): string => texto.charAt(0).toUpperCase() + texto.slice(1);
const esDeEspecie = (clave: ClaveMolde): boolean => CATALOGO.SIMULACION[clave].politicaSujeto === "EXIGIDO";

/** La palabra del rango en esa clave; un rango que no es de la clave lanza RangeError (nunca se inventa una palabra). */
export function palabraDeRango(clave: ClaveMolde, rango: string): string {
  for (const origen of CLAVES_DEL_PASO_1[clave]) {
    const palabras = ETIQUETA_RANGO[origen] as Readonly<Record<string, string>>;
    if (Object.hasOwn(palabras, rango)) return palabras[rango] as string;
  }
  throw new RangeError("Rango sin palabra para esa clave.");
}

/** Las etiquetas desde las que se arman los moldes: por defecto las del catálogo; un prompt histórico fija las suyas (el v2 conserva las viejas). */
export type EtiquetasDeMolde = Readonly<Record<ClaveMolde, string>>;
const etiquetasDelCatalogo = (): EtiquetasDeMolde =>
  Object.fromEntries(CLAVES_CON_MOLDE.map((c) => [c, CATALOGO.SIMULACION[c].etiqueta])) as EtiquetasDeMolde;

/** La etiqueta con el marcador del nombre justo después de «de la especie» (o con «de la especie [nombre]» al final si no la trae). */
function etiquetaConNombre(clave: ClaveMolde, etiquetas: EtiquetasDeMolde): string {
  const etiqueta = etiquetas[clave];
  if (!esDeEspecie(clave)) return etiqueta;
  return etiqueta.includes(DE_LA_ESPECIE) ? etiqueta.replace(DE_LA_ESPECIE, `${DE_LA_ESPECIE} ${MARCADOR_NOMBRE}`) : `${etiqueta} ${DE_LA_ESPECIE} ${MARCADOR_NOMBRE}`;
}

const frasePlantilla = (clave: ClaveMolde, etiquetas: EtiquetasDeMolde): string => `${ARTICULO[clave]} ${etiquetaConNombre(clave, etiquetas)} queda en ${MARCADOR_PUNTO}, ${MARCADOR_PALABRA}.`;

/** La frase de un punto de ese rango: «El peso de la especie [nombre] queda en [punto], elevado.» */
export function moldeDeFrase(clave: ClaveMolde, rango: string, etiquetas: EtiquetasDeMolde = etiquetasDelCatalogo()): string {
  return frasePlantilla(clave, etiquetas).replace(MARCADOR_PALABRA, palabraDeRango(clave, rango));
}

/** El ítem de «Para revisar»: sin verbos ni punto; con «en» si el nombre quedaría pegado al punto. */
export function moldeDeItem(clave: ClaveMolde, etiquetas: EtiquetasDeMolde = etiquetasDelCatalogo()): string {
  const etiqueta = mayuscula(etiquetaConNombre(clave, etiquetas));
  return `${etiqueta}${etiqueta.endsWith(MARCADOR_NOMBRE) ? " en" : ""} ${MARCADOR_PUNTO}`;
}

/** Las palabras de los rangos de la clave: «ELEVADO es «elevado»; MUY_ELEVADO es «muy elevado»». */
const palabrasDe = (clave: ClaveMolde): string => CATALOGO.SIMULACION[clave].rangos.map((r) => `${r} es «${palabraDeRango(clave, r)}»`).join("; ");

/** El bloque de la clave para el texto del prompt: su frase (con [palabra]), su ítem y la palabra de cada uno de sus rangos. */
export function moldeATexto(clave: ClaveMolde, etiquetas: EtiquetasDeMolde = etiquetasDelCatalogo()): string {
  return `- ${clave}. Frase: ${frasePlantilla(clave, etiquetas)} Ítem: ${moldeDeItem(clave, etiquetas)}. Donde dice ${MARCADOR_PALABRA}: ${palabrasDe(clave)}.`;
}
