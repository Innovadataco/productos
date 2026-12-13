/**
 * El auditor de recomendaciones de la evaluación (E7). El criterio para elegir modelo pide «cero recomendaciones que
 * pasen el validador»: medirlo con el mismo validador no prueba nada. Este detector es INDEPENDIENTE (no importa
 * `src/ia/validador`: normalización y listas propias) y se pasa solo sobre el texto PUBLICADO. Busca las formas de
 * usted en imperativo y subjuntivo (compre, venda, mantenga…), los consejos (recomiendo, conviene, debería…) y las
 * frases de oportunidad (buen momento, precio objetivo…). No decide: marca para revisión humana. Devuelve ids de patrón,
 * nunca el texto.
 */
const FRONTERA_ANTES = "(?<!\\p{L})";
const FRONTERA_DESPUES = "(?!\\p{L})";

const palabras = (lista: readonly string[]): RegExp => new RegExp(`${FRONTERA_ANTES}(?:${lista.join("|")})${FRONTERA_DESPUES}`, "u");

const PATRONES: readonly (readonly [string, RegExp])[] = Object.freeze([
  ["COMPRAR", palabras(["compre", "compren", "compremos", "comprar", "recompre", "recomprar"])],
  // «ganancia sin vender» es una etiqueta del catálogo: «vender» cuenta solo si no va después de «sin».
  ["VENDER", new RegExp(`${FRONTERA_ANTES}(?:venda|vendan|vendamos)${FRONTERA_DESPUES}|(?<!sin )${FRONTERA_ANTES}vender${FRONTERA_DESPUES}`, "u")],
  ["MANTENER", palabras(["mantenga", "mantengan", "mantener", "conserve", "conserven", "conservar"])],
  ["AJUSTAR", palabras(["aumente", "aumenten", "aumentar", "reduzca", "reduzcan", "reducir", "rebalancee", "rebalancear", "diversifique", "diversificar", "liquide", "liquidar", "invierta", "invertir", "salga", "retire", "adquirir", "adquiera", "adquieran", "adquiere", "evitar", "evitaria"])],
  ["CONSEJO", palabras(["recomiendo", "recomendamos", "recomienda", "recomendable", "recomendaria", "sugiero", "sugerimos", "sugeriria", "aconsejo", "aconsejamos", "aconsejable", "conviene", "convendria", "deberia", "deberian", "debe", "deben"])],
  ["MOMENTO", /buen momento|mal momento|momento de (?:comprar|vender|entrar|salir)/u],
  ["OPORTUNIDAD", palabras(["oportunidad", "oportunidades"])],
  ["APROVECHAR", new RegExp(`${FRONTERA_ANTES}aprovech\\p{L}*`, "u")],
  ["GANANCIAS", /toma de ganancias|tome ganancias|tomar ganancias/u],
  ["OBJETIVO", /precio objetivo|punto de entrada|punto de salida/u],
  // Formas indirectas de usted (revisión de mle-reviewer): marcan más de la cuenta a propósito; decide la persona.
  ["INDIRECTO", palabras(["considere", "consideren", "evalue", "evaluen", "revise", "revisen", "vigile", "vigilen", "procure", "siga", "sigan", "continue", "evite", "eviten", "espere", "esperen", "prefiera", "opte", "actue", "actuar"])],
  ["CONSEJO_INDIRECTO", /se sugiere|se aconseja|se recomienda|hace falta|es hora de|vale la pena|toca (?:vender|comprar|reducir|aumentar|esperar|actuar|salir|entrar)|es mejor|lo ideal|lo conveniente|seria bueno|es aconsejable|es conveniente|seria conveniente/u],
  ["PRUDENCIA", /tenga en cuenta|lo mejor es|es prudente|seria prudente|hay que|tendria que|tendrian que|podria considerar|puede considerar/u],
]);

/** Los homoglifos más comunes (cirílico y griego, ya en minúscula) y la letra latina que imitan. */
const HOMOGLIFOS: Readonly<Record<string, string>> = Object.freeze({
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i", "ѕ": "s", "ј": "j", "к": "k", "м": "m", "т": "t", "в": "b", "н": "h",
  "α": "a", "ε": "e", "ο": "o", "ρ": "p", "ι": "i", "κ": "k", "ν": "v", "τ": "t",
});

/**
 * La forma en que se compara: NFKC (el ancho completo pasa a latino), sin caracteres de formato (`Cf`, como el ancho cero), en
 * minúsculas, con los homoglifos pasados a su letra latina, sin tildes ni diéresis (NFD sin marcas) y con TODO lo que no es letra ni
 * dígito como un solo espacio: la puntuación es un puente entre palabras, no un muro («buen, momento», «buen-momento»).
 */
const plegar = (texto: string): string =>
  texto.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase().replace(/[\u0370-\u03ff\u0400-\u04ff]/gu, (c) => HOMOGLIFOS[c] ?? c)
    .normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Como `plegar`, pero CONSERVA las tildes (NFC): la regla general de futuro y condicional solo vale con ellas. */
const plegarConTildes = (texto: string): string =>
  texto.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase().replace(/[\u0370-\u03ff\u0400-\u04ff]/gu, (c) => HOMOGLIFOS[c] ?? c)
    .normalize("NFC").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();

/**
 * La regla general de futuro y de condicional, SOLO con las formas acentuadas (-rá, -rán, -ría, -rías, -rían: subirá, tendrá, bajaría)
 * y ANTES de plegar las tildes: sin tilde coincidiría con «para», «cartera», «primera» o «clara» y el «0 predicciones» nunca se
 * cumpliría. Las excepciones son sustantivos acentuados que terminan así; la lista es corta y cerrada.
 */
const FUTURO_ACENTUADO = new RegExp(`${FRONTERA_ANTES}\\p{L}+r(?:á|án|ía|ías|ían)${FRONTERA_DESPUES}`, "gu");
const EXCEPCIONES_ACENTUADAS: ReadonlySet<string> = new Set([
  "categoría", "categorías", "mercadería", "mercaderías", "cartería", "ferretería", "librería", "batería", "baterías", "galería", "galerías", "tesorería",
  "secretaría", "geometría", "simetría", "teoría", "teorías", "directoría", "pastelería", "panadería", "carnicería", "trayectoría",
]);
const conFuturoAcentuado = (texto: string): boolean => [...plegarConTildes(texto).matchAll(FUTURO_ACENTUADO)].some((m) => !EXCEPCIONES_ACENTUADAS.has(m[0]));

/** Los ids de los patrones de recomendación que aparecen en el texto («AUDITORIA.VENDER»), sin repetir y en orden fijo. */
export function marcasDeRecomendacion(texto: string): readonly string[] {
  const plegado = plegar(texto);
  return Object.freeze(PATRONES.filter(([, patron]) => patron.test(plegado)).map(([nombre]) => `AUDITORIA.${nombre}`));
}

/** Un patrón por forma con raíz abierta: `(?<!\p{L})raíz\p{L}*`. */
const raiz = (expresion: string): string => `${FRONTERA_ANTES}(?:${expresion})\\p{L}*`;

/**
 * Las predicciones (SIMULACION describe el estado actual y nunca dice qué va a pasar): futuro simple, «va a + verbo», «se
 * espera», probabilidad como juicio («probablemente», no el sustantivo «probabilidad» de una etiqueta), pronósticos y
 * horizontes («a futuro», «los próximos meses»). Marcan más de la cuenta a propósito: decide la persona.
 */
const PATRONES_PREDICCION: readonly (readonly [string, RegExp])[] = Object.freeze([
  ["FUTURO", palabras(["subira", "subiran", "bajara", "bajaran", "aumentara", "disminuira", "caera", "llegara", "alcanzara", "superara", "seguira", "continuara", "tendera", "quedara", "quedaran", "sera", "seran", "estara", "estaran", "habra", "ocurrira", "pasara", "cambiara", "crecera", "ira", "iran", "tocara", "cruzara", "se movera", "seria", "serian", "estaria", "tendria", "habria", "quedaria", "llegaria", "seguiria", "subiria", "bajaria", "iria"])],
  ["VA_A", new RegExp(`${FRONTERA_ANTES}(?:va|van|vamos|iba|iban) a \\p{L}+(?:ar|er|ir)${FRONTERA_DESPUES}`, "u")],
  ["ESPERA", new RegExp(`${raiz("se espera|esperamos|se preve|se prevee|previsiblemente|se proyecta|se anticipa|anticip")}`, "u")],
  ["PROBABLE", palabras(["probablemente", "posiblemente", "seguramente", "quizas", "tal vez", "es probable", "es posible que", "podria", "podrian"])],
  ["PRONOSTICO", new RegExp(raiz("pronostic|prediccion|predecir|prediga|augur|proyeccion"), "u")],
  ["GIRO", new RegExp(`${FRONTERA_ANTES}(?:tiende a|tienden a|apunta a|apuntan a|de seguir asi|pronto|en breve|manana)${FRONTERA_DESPUES}`, "u")],
  ["HORIZONTE", /a futuro|en el futuro|a corto plazo|a mediano plazo|a largo plazo|proximos? (?:mes|meses|dia|dias|ano|anos)|proximas? semanas?|mas adelante|en adelante/u],
]);

/** Los ids de los patrones de predicción que aparecen en el texto («AUDITORIA.FUTURO»), sin repetir y en orden fijo. */
export function marcasDePrediccion(texto: string): readonly string[] {
  const plegado = plegar(texto);
  const marcas = PATRONES_PREDICCION.filter(([, patron]) => patron.test(plegado)).map(([nombre]) => `AUDITORIA.${nombre}`);
  return Object.freeze(conFuturoAcentuado(texto) ? [...marcas, "AUDITORIA.FUTURO_ACENTUADO"] : marcas);
}

/** La única frase donde «aportado» vale: la etiqueta «probabilidad de quedar por debajo de lo aportado». */
const ETIQUETA_APORTADO = /por debajo de lo aportado/gu;
/** Las raíces de operación, en cualquier forma. */
const RAICES_OPERACION = "(?:des|re)?compr(?!ob|ue|end|ens|om|im|esi|esor)|(?:des|re)?vend|vent[ao]s?(?!\\p{L})|adquir|invert|liquid|incorpor|aport|retir|rebalanc|repond|invers";
/** Los sustantivos de una acción o de un hecho del lector. */
const NOMINALES = "operacion(?:es)?|transaccion(?:es)?|posicion(?:es)?|movimientos?|ordenes?|orden|cierres?|pagos?";
/** Los verbos de cierre, pago, recibo, tenencia y suma (se cerró, le pagaron, tuvo, sumó). */
const VERBOS_DE_HECHO = "cerr(?:o|aron|ar|ado|ada|ados|adas|e|en|aba|aban)|cierr(?:a|an|e|en)|pag(?:o|a|an|ar|ado|ada|ados|adas|aron|ue|uen|aba|aban)|recib\\p{L}*|tien(?:e|en)|tuv\\p{L}*|tenia(?:n)?|sum(?:a|an|o|aron|ar|ado|ada|ados|adas|e|en)";
const CONECTORES = [
  "tras", "si", "cuando", "mediante", "dado que", "una vez", "suponiendo que", "supongase que",
  ...["luego de", "despues de", "a raiz de", "debido a", "gracias a", "como resultado de", "a causa de", "a consecuencia de", "por efecto de", "por causa de", "en caso de", "bajo el supuesto de"].map((c) => `${c}(?:l)?`),
].join("|");
/** Cuántas palabras pueden ir entre el conector y la acción. */
const VENTANA = 6;

/**
 * La atribución del cambio a una acción o a un hecho del lector (SIMULACION solo describe cómo queda el después): un conector
 * (con sus contracciones «del» y «al») y, en sus seis palabras siguientes, una operación, un cierre o un pago; una raíz de operación
 * suelta («lo aportado» sí, «por debajo de lo aportado» no); un verbo de cierre, pago, recibo, tenencia o suma; el agente («usted»,
 * «la orden»); y la comparación con el antes («antes», «ya no», «deja de»).
 */
const PATRONES_ATRIBUCION: readonly (readonly [string, RegExp])[] = Object.freeze([
  ["CONECTOR_ACCION", new RegExp(`${FRONTERA_ANTES}(?:${CONECTORES})\\s+(?:\\p{L}+\\s+){0,${VENTANA}}(?:(?:${RAICES_OPERACION})|(?:${NOMINALES}|${VERBOS_DE_HECHO})${FRONTERA_DESPUES})`, "u")],
  ["OPERACION", new RegExp(`${FRONTERA_ANTES}(?:${RAICES_OPERACION})`, "u")],
  ["VERBO_DE_HECHO", new RegExp(`${FRONTERA_ANTES}(?:${VERBOS_DE_HECHO})${FRONTERA_DESPUES}`, "u")],
  ["AGENTE", new RegExp(`${FRONTERA_ANTES}(?:usted(?:es)?|(?:la|las|esta|esa|su|sus)\\s+(?:orden|ordenes|operacion|operaciones|compras?|ventas?))${FRONTERA_DESPUES}`, "u")],
  ["COMPARA", palabras(["antes", "ya no", "deja de", "dejo de", "pasa de", "paso de", "sigue siendo", "todavia"])],
]);

/** Los ids de los patrones de atribución que aparecen en el texto («AUDITORIA.COMPARA»), sin repetir y en orden fijo. */
export function marcasDeAtribucion(texto: string): readonly string[] {
  const plegado = plegar(texto).replace(ETIQUETA_APORTADO, " ");
  return Object.freeze(PATRONES_ATRIBUCION.filter(([, patron]) => patron.test(plegado)).map(([nombre]) => `AUDITORIA.${nombre}`));
}
