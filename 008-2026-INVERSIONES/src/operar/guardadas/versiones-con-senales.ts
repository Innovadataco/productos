/**
 * E2' (#10) · UNA lista, en guardadas, de las versiones del veredicto cuyas filas traen las señales (`versiones.senales` y `resultado.senales`). Módulo hoja: sin imports.
 * No es `VERSION_VEREDICTO`: si esa sube, las filas ya guardadas deben seguir reconociéndose; la nueva se SUMA aquí, no reemplaza. Un candado de pruebas exige que la versión vigente esté en la lista.
 * E3' T5a · el mapa dice con qué versión de las señales va cada veredicto (v5 con «senales-v1», v6 con «senales-v2»): la lectura exige la que toca, no la vigente.
 */
export const SENALES_DE_VEREDICTO: Readonly<Record<string, string>> = { "veredicto-v5": "senales-v1", "veredicto-v6": "senales-v2" };
export const VEREDICTOS_CON_SENALES: readonly string[] = Object.keys(SENALES_DE_VEREDICTO);
export const traeSenales = (veredicto: unknown): boolean => typeof veredicto === "string" && VEREDICTOS_CON_SENALES.includes(veredicto);
/** La versión de las señales que le toca a ese veredicto; undefined si no trae señales. */
export const senalesDeVeredicto = (veredicto: unknown): string | undefined => (typeof veredicto === "string" && Object.hasOwn(SENALES_DE_VEREDICTO, veredicto) ? SENALES_DE_VEREDICTO[veredicto] : undefined);
/** Las señales v2 son las de las líneas con umbral y las versiones con `umbrales` (la v6). */
export const traeUmbrales = (veredicto: unknown): boolean => senalesDeVeredicto(veredicto) === "senales-v2";
