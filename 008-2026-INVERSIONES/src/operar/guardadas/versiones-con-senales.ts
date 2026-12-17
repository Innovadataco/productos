/**
 * E2' (#10) · UNA lista, en guardadas, de las versiones del veredicto cuyas filas traen las señales (`versiones.senales` y `resultado.senales`). Módulo hoja: sin imports.
 * No es `VERSION_VEREDICTO`: si esa sube, las filas ya guardadas deben seguir reconociéndose; la nueva se SUMA aquí, no reemplaza. Un candado de pruebas exige que la versión vigente esté en la lista.
 * E3' T5a · el mapa dice con qué versión de las señales va cada veredicto: la lectura exige la que toca, no la vigente.
 * E3b (a) · `as const` (ALTO-2 del type-design): los literales llegan a los tipos del DTO. v5 con «senales-v1», v6 con «senales-v2» (solo lectura), v7 con «senales-v3» (la que se escribe).
 */
export const SENALES_DE_VEREDICTO = { "veredicto-v5": "senales-v1", "veredicto-v6": "senales-v2", "veredicto-v7": "senales-v3" } as const;
export type VeredictoConSenales = keyof typeof SENALES_DE_VEREDICTO;
export type VersionSenalesDeVeredicto = (typeof SENALES_DE_VEREDICTO)[VeredictoConSenales];
export const VEREDICTOS_CON_SENALES: readonly VeredictoConSenales[] = Object.keys(SENALES_DE_VEREDICTO) as VeredictoConSenales[];
/** Las versiones de las señales cuyas filas traen `umbrales` y las líneas con umbral (v6 y v7). Por pertenencia: una versión nueva se SUMA aquí, no se compara con un literal. */
const VERSIONES_CON_UMBRALES: readonly VersionSenalesDeVeredicto[] = ["senales-v2", "senales-v3"];
/** Las versiones de las señales cuyas entradas guardan lo de la banda de las puntas (`entradas.banda`): solo la v3 (la v7). */
const VERSIONES_CON_BANDA: readonly VersionSenalesDeVeredicto[] = ["senales-v3"];
export const traeSenales = (veredicto: unknown): boolean => typeof veredicto === "string" && (VEREDICTOS_CON_SENALES as readonly string[]).includes(veredicto);
/** La versión de las señales que le toca a ese veredicto; undefined si no trae señales. */
export const senalesDeVeredicto = (veredicto: unknown): VersionSenalesDeVeredicto | undefined =>
  typeof veredicto === "string" && Object.hasOwn(SENALES_DE_VEREDICTO, veredicto) ? SENALES_DE_VEREDICTO[veredicto as VeredictoConSenales] : undefined;
/** Las filas con umbrales son las de las líneas con umbral y `versiones.umbrales` (la v6 y la v7). */
export const traeUmbrales = (veredicto: unknown): boolean => {
  const version = senalesDeVeredicto(veredicto);
  return version !== undefined && VERSIONES_CON_UMBRALES.includes(version);
};
/** La fila trae `entradas.banda` (la v7): lo de la banda de las puntas (precio de trii con su marca, banda y tolerancia). La v5 y la v6 no. */
export const traeBanda = (veredicto: unknown): boolean => {
  const version = senalesDeVeredicto(veredicto);
  return version !== undefined && VERSIONES_CON_BANDA.includes(version);
};
