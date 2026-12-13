/**
 * Códigos, límites y versión del validador de la salida de un modelo (fase E). El validador cierra en fallo y devuelve
 * TODOS los códigos que encuentra, en este orden; el registro (`resumen_ia.motivos`) guarda esta misma lista cerrada.
 * v2: lee la salida `salida-v2` (segmentos; los hechos citados son las refs) y ya no revisa la lista `hechos`.
 * v3: en el DIARIO el código escribe los obligatorios que el modelo no cita (`obligatorias.ts`); el modelo trae al menos una frase.
 * v4: SIMULACION lee `salida-v3` (`{frases, revisar}`) y se le agregan RANGO_CONTRADICE, PARA_REVISAR y ATRIBUCION (la atribución del
 * cambio a una acción, condición C2 de PI), con sus propios límites; los tres tipos de hoy no cambian de conducta.
 * v3, CAUSA: el texto no atribuye causas (`patrones-causa.ts`; el vocabulario pierde ante, segun, tras, frente, como, desde, con
 * y por, que solo valen si salen de las etiquetas). EXCEPCIÓN ESCRITA: no hay versión nueva, porque v3 (y la pila que la
 * extiende) no salió a producción; «una versión se congela al salir» no se rompe. Las filas y mediciones v3 anteriores
 * a este arreglo se validaron sin CAUSA. Condición: ningún despliegue con v3 y sin CAUSA. La misma excepción cubre la
 * ampliación de CAUSA (CAUSA.SIN, «es que», «a falta de(l)», «falta de(l)», CAUSA.TRANSITIVO, «vigente desde» solo con cita, y el vocabulario sin «cuando», los verbos de
 * atribución y las preposiciones sin uso medido): tampoco salió a producción. Y el cierre del causativo: CAUSA.TRANSITIVO cubre
 * todos los verbos de marca del vocabulario (menos «superó» y «rebasó»), con adverbio y determinantes de la base, solo ante
 * una palabra («subió un {H}» no cuenta). «bajó» y «bajo» van en CAUSA.TRANSITIVO_BAJO, sobre minúsculas: con tilde es el verbo
 * siempre y «bajo» sin tilde se exime solo tras «escenario(s)» («escenario bajo el valor»); cada vocal del verbo, del adverbio y del determinante acepta una tilde de más
 * («bájo la», «bajó ésta», «bajó él»), como la iguala el vocabulario, que compara plegado; «bájo» rechaza también tras «escenario(s)», solo «bajo» exacto se exime; sin determinante no dispara aquí: «bajó a {H}» es marca (DIRECCION.BAJA_VERBO) y «bájo a {H}» queda abierto (N3, tildes en las marcas de dirección); ningún otro verbo pegado a «escenario» se exime
 * («del escenario subió el escenario alto» rechaza en ESCENARIOS). Abiertos documentados: `patrones-causa.ts`.
 * v4, CAUSA en SIMULACION: además de las listas comunes, `patrones-causa-simulacion.ts` (CAUSA.AL: «al» y «a», salvo «al riesgo», «al nivel» y
 * «a poca distancia de su nivel», que vienen de las etiquetas; CAUSA.NOMINAL: «efecto(s)» y «contribución(es)» hasta cuatro palabras antes
 * del plan o la regla) y ETIQUETA.SIN_HECHO, que reconoce cada palabra distintiva de una etiqueta con sus variantes (`conVariantes` del
 * vocabulario: plural y otro género); misma excepción de versión.
 * v5: coherencia entre la etiqueta y el dato (`coherencia.ts`), sin código nuevo: ETIQUETA_NO_COINCIDE (ETIQUETA.ESPECIE_NO_ES_NOMBRE,
 * ETIQUETA.NOMBRE_EN_VALOR) y FORMATO (NOMBRE_REPETIDO en todos los tipos, CITA_REPETIDA, FRASE_REPETIDA, COPULA_MARCA), en los cuatro tipos. No cambia ninguna
 * lista de patrones (las huellas de v5 son las de v4) ni afloja nada de lo anterior.
 * v6, solo REGLAS: el código escribe el sujeto de cada dato (`sujeto-reglas.ts`). El modelo cita solo el dato; el código antepone «De la especie X,»,
 * «Del portafolio,» o «De la regla N de la especie X,» (si la especie tiene varias reglas; en v8, por su nivel o plazo y no por N). «de la especie {nombre}» (v4) se acepta sin duplicar el
 * nombre; otra cita de un nombre se rechaza (ETIQUETA.NOMBRE_ESCRITO); una frase con datos de dos especies o dos reglas se rechaza
 * (ETIQUETA.ESPECIE_MEZCLADA, ETIQUETA.REGLA_MEZCLADA); SIN_SUJETO y SUJETO_AJENO no se disparan en REGLAS. La plantilla sin IA y las frases del código en
 * REGLAS salen sin el nombre y con el mismo sujeto. DIARIO, ESCENARIOS y SIMULACION no cambian de conducta (sin códigos ni listas nuevas: las huellas son las
 * de v4 y v5), solo de versión.
 * v7, solo REGLAS (revisión de REGLAS-SUJETO; sin códigos ni listas nuevas: las huellas son las de v4): «de la especie {nombre}» (v4) se acepta solo con el nombre de la
 * raíz del dato (otro nombre: ETIQUETA.SUJETO_AJENO); el modelo no agrega un segundo sujeto («especie», «portafolio» o «regla» fuera de una etiqueta del catálogo:
 * ETIQUETA.SUJETO_ESCRITO; un inciso antes de la primera cita: ETIQUETA.INCISO_INICIAL); un texto que no empieza por letra ni cita (FORMATO.INICIO) se rechaza y los
 * caracteres y espacios se revisan sobre el texto ORIGINAL del modelo; una frase cuyo único dato es el ancla se rechaza (ETIQUETA.ANCLA_COMO_DATO) y el ancla no cuenta
 * como aporte del modelo; las regex de «de la especie» y del cierre de coma son lineales. DIARIO, ESCENARIOS y SIMULACION no cambian de conducta, solo de versión.
 * v8, solo REGLAS (REGLAS-SUJETO H1; sin códigos ni listas nuevas: las huellas son las de v4): el código nombra una regla por su propio dato y no por su posición en el
 * paquete («De la regla del nivel $ 30.866 de la especie X,»; con el mismo nivel, además el plazo; sin nivel ni plazo que la distingan, «De una de las reglas de la especie X,»;
 * `nombre-regla.ts`), y el segundo sujeto se busca sin tildes y con los sinónimos «acción» y «plan» (ETIQUETA.SUJETO_ESCRITO).
 * v9, solo REGLAS (revisión de H1; sin códigos ni listas nuevas): el nivel y el plazo del nombre de la regla se escriben con la misma presentación del hecho que cita el modelo (una sola forma
 * de la cifra en la frase, no «$ 3.109,17» junto a «$ 3.109»), y la unicidad del nombre se mide sobre ese texto (9,5 y 10 se ven igual: se distinguen por el plazo o quedan en «una de las reglas»).
 * v10, solo REGLAS (decisión de Fábrica sobre H1; sin códigos ni listas nuevas): el nombre de la regla muestra el nivel como lo pinta /plan («$ 2.713,9», `precio`) cuando la frase NO cita el
 * REGLA_NIVEL de su regla; si lo cita, el prefijo no lleva cifra («De la regla de la especie X, el nivel de la regla es $ 2.714.»: una sola forma de la cifra) y, si esa cifra la tiene otra regla de la
 * especie, se agrega el plazo o queda «De una de las reglas…». La plantilla sin IA calcula el prefijo con todos los datos de la frase. Estable frente al orden del paquete.
 * Cambiar un control, una lista de patrones o un límite es otra versión del validador (`VERSION_VALIDADOR`).
 */
export const VERSION_VALIDADOR = "validador-v10";
export type VersionValidador = typeof VERSION_VALIDADOR;

export const CODIGOS_VALIDADOR = Object.freeze([
  "SALIDA_INVALIDA", "LONGITUD", "CIFRA_SUELTA", "CIFRA_EN_PALABRAS", "HECHO_DESCONOCIDO", "HECHO_NO_CITADO",
  "ETIQUETA_NO_COINCIDE", "DIRECCION_CONTRADICE", "RECOMENDACION", "PREDICCION", "TRATO", "IDIOMA", "FORMATO", "RENDER_CIFRA",
  "CAUSA",
  // v4, solo SIMULACION. Van después de FORMATO (que trae la cita pegada): ATRIBUCION depende de que la cita pegada se rechace antes.
  "RANGO_CONTRADICE", "PARA_REVISAR", "ATRIBUCION",
] as const);
export type CodigoValidador = (typeof CODIGOS_VALIDADOR)[number];

/**
 * Límites de la salida, medidos sobre el texto ya renderizado (con las presentaciones del paquete) y en puntos de
 * código. No van en el esquema (`minLength` y `maxLength` rompen la gramática de Ollama): se validan al leer.
 */
export const LIMITES_SALIDA = Object.freeze({
  minFrases: 1,
  maxFrases: 6,
  maxLargoFrase: 280,
  maxLargoTotal: 1200,
  /** Una palabra más larga no es español: FORMATO (y acota el trabajo de los patrones por palabra). */
  maxLargoPalabra: 32,
} as const);

/** Los límites de SIMULACION (decisión 5 de la compuerta): hasta 4 frases y hasta 2 ítems de «Para revisar». */
export const LIMITES_SIMULACION = Object.freeze({ maxFrases: 4, maxRevisar: 2 } as const);

export const CODIGOS_ERROR_VALIDADOR = Object.freeze(["PAQUETE_NO_CONSTRUIDO"] as const);
export type CodigoErrorValidador = (typeof CODIGOS_ERROR_VALIDADOR)[number];

/** Un defecto del código (no de la salida del modelo): lanza, sin repetir datos. */
export class ErrorValidador extends Error {
  override readonly name = "ErrorValidador";
  constructor(readonly codigo: CodigoErrorValidador) {
    super(`Validador de la salida: ${codigo}.`);
  }
}
