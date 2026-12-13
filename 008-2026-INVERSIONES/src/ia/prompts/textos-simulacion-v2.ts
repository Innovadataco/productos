/**
 * El texto del prompt `resumen-simulacion-v2` (SIMULACION). El v1 (`textos.ts`) no cambia ni un byte: queda recalculable en
 * `PROMPTS_HISTORICOS_SIMULACION`. Por qué existe el v2 (medición 1: uno de trece casos publicado):
 * - Las reglas del v1 se contradecían: el nombre iba «justo después de de la especie» y la etiqueta completa («peso de la
 *   especie») iba justo delante de la referencia del punto; el modelo cumplía las dos y escribía «de la especie» dos veces con el
 *   punto repetido. El v2 da un MOLDE por clave (`moldes-simulacion.ts`, derivado del catálogo), con el nombre primero y el
 *   punto una sola vez.
 * - El ejemplo del v1 usaba H01 para las dos referencias. El v2 usa dos ids distintos: H01 es el nombre y H02, el punto.
 * - Un ítem sin el nombre (SIN_SUJETO) y el ancla de la regla citada como si fuera el nombre (SIN_HECHO) no tenían ejemplo ni
 *   regla: el v2 trae un ejemplo de ítem de una especie y define el ancla como algo que no se cita nunca.
 * - Las palabras de rango iban en una lista sin clave: el v2 pone las de cada clave dentro de su molde.
 * Sin dígitos fuera de los ids de ejemplo H01 a H04 (el candado de dígitos de SIMULACION admite solo esos cuatro). Los moldes
 * y los ejemplos se arman desde `moldes-simulacion.ts`: no se escriben a mano, para que no haya deriva.
 */
import { CLAVES_CON_MOLDE, MARCADOR_NOMBRE, MARCADOR_PUNTO, moldeATexto, moldeDeFrase, moldeDeItem, type EtiquetasDeMolde } from "./moldes-simulacion";

const PRESENTACION_V2 =
  "Redacte, en español de Colombia, en tercera persona, sin dirigirse al lector, un resumen breve del estado actual de un portafolio "
  + "de inversiones: el peso de la especie, la concentración del portafolio, la contribución de la especie al riesgo, el efecto de la "
  + "caída de la especie en el portafolio, la probabilidad de quedar por debajo de lo aportado y la cercanía al nivel de la regla. "
  + "Describa el estado actual de cada punto.";

/**
 * Arma el texto de SIMULACION con la presentación y las etiquetas dadas. Las etiquetas del v2 quedan fijas aquí (no se leen del
 * catálogo) para que su hash no cambie cuando el catálogo cambia; el v3 usa las del catálogo (`textos-simulacion-v3.ts`).
 */
export function construirTextoSimulacion(PRESENTACION: string, etiquetas: EtiquetasDeMolde): string {
  const ENTRADA =
    "Recibe un JSON con el tipo de resumen y una lista de hechos. Cada hecho trae su id, su clave, su etiqueta, el id del hecho del que "
    + "depende (sujeto, si aplica), el id del nombre de la especie de la que es el dato (especie, si aplica), su rango (un código como "
    + "MUY_ELEVADO), su importancia (ALTA, MEDIA o BAJA), su dirección, su cercanía, su frescura, su calidad y si es obligatorio. Los hechos "
    + "no traen cifras ni nombres: las pone el sistema.";

  const DEFINICIONES = [
    "Tres definiciones, que no se mezclan:",
    "- Un punto es un hecho con rango (un código como MUY_ELEVADO). Cada punto se escribe con el molde de su clave.",
    "- El nombre es el hecho de clave ESPECIE_NOMBRE. Nunca es un punto. Cada punto de una especie trae en su campo especie el id de su "
      + "nombre: se toma de ahí.",
    "- El ancla es el hecho de clave REGLA_DEL_PLAN. No es un punto ni un nombre: no se cita nunca, ni en una frase ni en un ítem.",
  ].join("\n");

  const PROCEDIMIENTO = [
    "Procedimiento para cada punto:",
    `- Primero, el id del punto: es el que va en ${MARCADOR_PUNTO}.`,
    `- Segundo, si el punto tiene campo especie, el id que trae ese campo: es el que va en ${MARCADOR_NOMBRE}. Si no lo tiene, el molde no lleva nombre.`,
    `- Tercero, el molde de su clave, tal cual: el nombre primero, en su lugar, y el punto una sola vez. ${MARCADOR_NOMBRE} y ${MARCADOR_PUNTO} `
      + "son dos ids distintos. Cada marcador se escribe como un segmento de referencia con su id, nunca como texto.",
    "- Cuarto, al final de la frase, la palabra del rango de ESE hecho en ESA clave, tal como está en su molde. Nunca la palabra de otro "
      + "rango ni una forma que no esté en el molde.",
  ].join("\n");

  const TABLA_DE_MOLDES = ["Moldes, uno por clave:", ...CLAVES_CON_MOLDE.map(((c) => moldeATexto(c, etiquetas)))].join("\n");

  const REPARTO = [
    "Reparto de los puntos:",
    "- Los puntos de importancia ALTA son obligatorios: todos se citan, en las frases o en revisar.",
    "- En las frases va un punto por frase, de mayor a menor importancia (ALTA primero), hasta cuatro frases.",
    "- En revisar van, hasta dos ítems, los puntos que no cupieron en las frases. Si todos caben en las frases, en revisar van los dos "
      + "de mayor importancia (o el único, si es uno solo).",
    "- Nunca un punto MEDIA o BAJA en revisar mientras quede un punto ALTA sin citar.",
    "- Un ítem es el molde de ítem de su clave: sin verbos y sin punto final. Va de mayor a menor importancia y no repite un punto de otro ítem.",
  ].join("\n");

  const REGLAS = [
    "Reglas de contenido:",
    "- No escriba cifras: ni dígitos, ni números en palabras, ni porcentajes, ni montos, ni fechas. La cifra la pone el sistema donde "
      + "se pone la referencia.",
    "- Cada frase es una lista de segmentos. Un segmento de texto lleva solo prosa; un segmento de referencia lleva solo el id de un "
      + "hecho, y el sistema lo reemplaza por la cifra o el nombre exactos. Nunca escriba el id ni llaves dentro de la prosa. No escriba "
      + "la unidad después de la referencia.",
    "- Cada elemento de la lista de frases es una sola oración, con un solo punto, al final, escrito como el último segmento de texto.",
    "- No dé consejos ni indique al lector qué hacer.",
    "- No prediga ni diga qué va a pasar: describa solo lo que dicen los hechos.",
    "- Use solo las palabras de los moldes y de las palabras de rango, con los verbos queda o quedan. Una palabra distinta hace rechazar el resumen.",
    "Reglas de forma:",
    "- Empiece cada frase con mayúscula y no use otra mayúscula. Un solo espacio entre palabras, y el signo de puntuación pegado a la referencia.",
    "- Escriba solo texto plano: sin viñetas, sin markdown, sin comillas, sin guiones, sin signos de interrogación o de exclamación, "
      + "sin saltos de línea, sin enlaces y sin emojis.",
  ].join("\n");

  /** Un molde convertido en los segmentos de ejemplo: [nombre] es la referencia H01 y [punto], la H02 (distintas, solo por la forma). */
  function segmentosDeEjemplo(molde: string): string {
    const piezas = molde.split(/(\[nombre\]|\[punto\])/u).map((p) => p.trim()).filter((p) => p !== "");
    const segmentos = piezas.map((p) => (p === MARCADOR_NOMBRE ? '{"ref":"H01"}' : p === MARCADOR_PUNTO ? '{"ref":"H02"}' : `{"texto":"${p}"}`));
    return `{"segmentos":[${segmentos.join(",")}]}`;
  }

  const FRASE_ESPECIE = segmentosDeEjemplo(moldeDeFrase("PESO_ESPECIE", "MUY_ELEVADO", etiquetas));
  const FRASE_PORTAFOLIO = segmentosDeEjemplo(moldeDeFrase("PUNTO_CONCENTRACION", "ELEVADA", etiquetas));
  const ITEM_ESPECIE = segmentosDeEjemplo(moldeDeItem("PESO_ESPECIE", etiquetas));
  const ITEM_PORTAFOLIO = segmentosDeEjemplo(moldeDeItem("PUNTO_CONCENTRACION", etiquetas));

  const EJEMPLOS = [
    "Ejemplos completos (solo la forma). En los de una especie, H01 es el id del nombre y H02, el id del punto: son distintos. En los del "
      + "portafolio no hay nombre y H02 es el id del punto. Use los ids, los datos y las etiquetas de los hechos que recibe.",
    `Frase de una especie: ${FRASE_ESPECIE}`,
    `Frase del portafolio: ${FRASE_PORTAFOLIO}`,
    `Ítem de una especie: ${ITEM_ESPECIE}`,
    `Ítem del portafolio: ${ITEM_PORTAFOLIO}`,
  ].join("\n");

  const ERROR_FRECUENTE =
    "Error frecuente: no repita la referencia del punto ni escriba otra vez «de la especie». El nombre va una sola vez y el punto una sola vez "
    + "en cada frase y en cada ítem; el nombre nunca es el ancla.";

  const RESPUESTA =
    `Responda solo con un JSON de esta forma: {"frases":[${FRASE_ESPECIE}],"revisar":[${ITEM_ESPECIE}]}. Cada segmento tiene una sola clave: `
    + "«texto» o «ref».";

  return [PRESENTACION, ENTRADA, DEFINICIONES, PROCEDIMIENTO, TABLA_DE_MOLDES, REPARTO, REGLAS, EJEMPLOS, ERROR_FRECUENTE, RESPUESTA].join("\n\n");
}

/** Las etiquetas del catálogo cuando se publicó el v2: congeladas, para que el v2 siga recalculable byte a byte. */
export const ETIQUETAS_DEL_V2: EtiquetasDeMolde = Object.freeze({
  PESO_ESPECIE: "peso de la especie",
  PUNTO_CONCENTRACION: "concentración del portafolio",
  PUNTO_CONTRIBUCION_RIESGO: "contribución de la especie al riesgo",
  PUNTO_EFECTO_CAIDA: "efecto de la caída de la especie en el portafolio",
  PROBABILIDAD_BAJO_APORTADO: "probabilidad de quedar por debajo de lo aportado",
  PUNTO_NIVEL_REGLA: "cercanía al nivel de la regla",
});

export const TEXTO_PROMPT_SIMULACION_V2: string = construirTextoSimulacion(PRESENTACION_V2, ETIQUETAS_DEL_V2);
