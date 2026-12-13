/**
 * Patrones de CAUSA que solo se revisan en SIMULACION (`revisarDeSimulacion`); los comunes a todos los tipos están en
 * `patrones-causa.ts` y también corren aquí.
 * - CAUSA.AL: «al», salvo «al riesgo» y «al nivel», que vienen de las etiquetas del catálogo de SIMULACION («contribución de la
 *   especie … al riesgo», «distancia al nivel de la regla»), y también «a» (a la regla, a el plan, a los riesgos, a su regla), salvo
 *   la frase exacta «a poca distancia de su nivel» (la etiqueta del rango EN_RANGO): «a poca distancia del plan» sí se rechaza.
 *   «al plan», «al portafolio» o «al peso…» presentan el dato como efecto de algo. En los otros tres tipos «al» sí es un conector
 *   legítimo («distancia al nivel de la regla», «Faltan … al plazo»): por eso no está en `PATRONES_CAUSA`.
 * - CAUSA.NOMINAL: «efecto(s)» y «contribución(es)» seguidos, con hasta cuatro palabras o citas (`{H07}`) de por medio (de su, de los,
 *   es del, que es de la, en el…), del plan o de la regla (también en plural). Incluye las variantes basura que `conVariantes` genera
 *   y el vocabulario admite («efecta», «efectas», «efectoes», «contribucions», «reglo», «regloes»). La palabra de la etiqueta del propio hecho («…, mucho mayor que su
 *   peso, contribución del plan») no la ataja ETIQUETA.SIN_HECHO, porque va junto a su hecho.
 * ABIERTOS (BAJO, documentados, sin patrón): las subordinadas copulativas («que es el plan»), «al nivel del plan», el borde de cinco o más
 *   palabras entre «efecto» o «contribución» y el plan o la regla («efecto que tendría … de la especie del plan») y los genitivos «del plan»
 *   y «de la regla» tras otras palabras («caída del plan», «probabilidad del plan», «pesa en el plan», «al riesgo del plan»): `tests/unit/ia/
 *   simulacion/causa-simulacion.abiertos.test.ts` los vigila, y si una versión futura los ataja esa prueba hay que invertirla.
 *   También abierto: `conVariantes` aplicada a «a» y «al» genera «as», «aes», «als», «ales», «o» y «os».
 * Corren sobre el texto plegado (sin tildes). Lista negra: lo que no esté aquí lo ataja el vocabulario cerrado. Cambiar la lista
 * es otra versión del validador, con su huella nueva (misma excepción de versión que CAUSA: ver `codigos.ts`).
 */
import { patron, type Patron } from "./patron";

const FIN = "(?![\\p{L}\\p{N}])";

export const PATRONES_CAUSA_SIMULACION: readonly Patron[] = Object.freeze([
  patron("CAUSA.AL", "PLEGADO", [`al(?! (?:riesgo|nivel)${FIN})`, `a(?! poca distancia de su nivel${FIN})`]),
  patron("CAUSA.NOMINAL", "PLEGADO", [`(?:efect[oa](?:s|es)?|contribucion(?:es|s)?)(?: (?:\\p{L}+|\\{h[0-9]{2}\\})){0,4} (?:plan|regl[ao])(?:es|s)?${FIN}`]),
]);
