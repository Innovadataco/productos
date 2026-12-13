/**
 * El texto del prompt `resumen-simulacion-v3` (SIMULACION). Es el v2 con dos etiquetas que dicen lo que son: el efecto en el
 * portafolio es un ESCENARIO (la caída máxima histórica de la especie, con las demás quietas), no una caída ya ocurrida, y el
 * nivel de la regla se da como DISTANCIA (la cifra crece cuanto más lejos está), no como cercanía. Los moldes salen del catálogo.
 * El v2 (`textos-simulacion-v2.ts`) conserva sus etiquetas viejas y su hash; el v1 (`textos.ts`) no cambia.
 */
import { construirTextoSimulacion } from "./textos-simulacion-v2";
import { CATALOGO } from "../catalogo";
import { CLAVES_CON_MOLDE, type EtiquetasDeMolde } from "./moldes-simulacion";

const PRESENTACION_V3 =
  "Redacte, en español de Colombia, en tercera persona, sin dirigirse al lector, un resumen breve del estado actual de un portafolio "
  + "de inversiones: el peso de la especie, la concentración del portafolio, la contribución de la especie al riesgo, el efecto en "
  + "el portafolio de repetirse la caída máxima histórica de la especie, la probabilidad de quedar por debajo de lo aportado y la "
  + "distancia al nivel de la regla. Describa el estado actual de cada punto.";

const ETIQUETAS_DEL_CATALOGO = Object.fromEntries(CLAVES_CON_MOLDE.map((c) => [c, CATALOGO.SIMULACION[c].etiqueta])) as EtiquetasDeMolde;

export const TEXTO_PROMPT_SIMULACION_V3: string = construirTextoSimulacion(PRESENTACION_V3, ETIQUETAS_DEL_CATALOGO);
