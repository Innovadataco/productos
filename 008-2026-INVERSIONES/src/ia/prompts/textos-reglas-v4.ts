/**
 * El texto del prompt `resumen-reglas-v4` (REGLAS). El v3 (`textos.ts`) no cambia ni un byte: queda recalculable en
 * `PROMPTS_HISTORICOS_REGLAS`. Por qué existe el v4 (evaluación de cinco modelos: ETIQUETA_NO_COINCIDE es el segundo motivo de rechazo y
 * 57 % de esas frases repiten el id del dato donde va el nombre de la especie):
 * - El ejemplo del v3 usaba H01 para las dos referencias y el modelo lo copiaba. El v4 usa ids distintos (H01 el nombre, H02 el dato).
 * - El v3 enseñaba «de la especie» solo con ejemplos y las etiquetas de REGLAS no la traen. El v4 da un MOLDE por dato
 *   (`moldes-reglas.ts`, derivado del catálogo), con el nombre en su lugar y el dato una sola vez, y el molde sin especie de las reglas del portafolio.
 * - Estructura del DIARIO v7: un dato por frase, los obligatorios los escribe el sistema, «es» o «son» siempre seguido de la referencia.
 * - El ancla de la regla (REGLA_DEL_PLAN) no es un dato ni un nombre: no se cita nunca.
 * Sin dígitos fuera de los ids de ejemplo H01 a H04. Los moldes y los ejemplos se arman desde `moldes-reglas.ts`: no se escriben a mano.
 */
import { ENTRADA, PRESENTACION, REGLAS_DE_FORMA } from "./textos";
import { MARCADOR_DATO, MARCADOR_NOMBRE, moldeReglas, textoDeMoldesReglasConEspecie, textoDeMoldesReglasDePortafolio } from "./moldes-reglas";

const TEMA =
  "del estado de las reglas del plan de un portafolio de inversión: las reglas tocadas o en su nivel, la distancia al nivel, los plazos, "
  + "el cierre de la especie y los próximos dividendos. Las reglas no le dicen al lector qué hacer: no diga qué hacer con ellas. El sistema "
  + "ya escribe los hechos obligatorios: usted escribe, con los demás hechos, las frases que complementan. Cada dato que mencione lleva su referencia.";

const CIFRAS =
  "- No escriba cifras: ni dígitos, ni números en palabras, ni porcentajes, ni montos, ni fechas, ni meses, ni días de la semana, ni «ayer» o "
  + "«mañana». La cifra la pone el sistema donde usted pone la referencia.";

const SEGMENTOS =
  "- Cada frase es una lista de segmentos. Un segmento de texto lleva solo prosa; un segmento de referencia lleva solo el id de un hecho, por "
  + "ejemplo H01, y el sistema lo cambia por la cifra exacta o el nombre. Nunca escriba el id ni llaves dentro de la prosa. No escriba la unidad "
  + "después de la referencia.";

const NO_ESCRIBIR_OBLIGATORIOS =
  "- Los hechos con obligatorio verdadero los escribe el sistema por su cuenta: no los escriba. Escriba solo frases con hechos de "
  + "obligatorio falso, de los más útiles para el lector: primero los de una regla tocada o en su nivel. Cada frase cita al menos un hecho.";

const UNA_ORACION =
  "- Cada elemento de la lista de frases es una sola oración. Para decir otra cosa, abra otra frase en la lista: cierre la frase con el segmento "
  + "de texto del punto y empiece otro elemento de la lista.";

const UN_DATO =
  "- Un solo dato por frase: cada frase lleva un dato con su molde y nada más. Cada dato se escribe con su molde, tal cual, y su referencia ocupa el "
  + "lugar de la cifra. Una etiqueta sin su referencia hace rechazar el resumen, y una referencia sin su etiqueta también.";

const MOVIMIENTO =
  "- No describa movimientos ni valore los datos: después de cada etiqueta van «es» o «son» y la referencia de ese dato, nunca otro verbo ni un adjetivo.";

const ANCLA =
  "- El hecho de clave REGLA_DEL_PLAN es el ancla de una regla: no es un dato ni un nombre, y no se cita nunca, ni en una frase ni en un ítem.";

const VOCABULARIO =
  "- Use solo las palabras de los moldes, palabras de enlace (el, la, los, las, de, en, y) y los verbos es y son. Una palabra distinta hace rechazar el resumen: no agregue comentarios.";

const LARGO =
  "- Escriba entre una y seis frases. Con las cifras ya puestas, cada frase tiene hasta doscientos ochenta caracteres y el resumen completo, hasta mil doscientos.";

const ESPECIE =
  "- Un hecho con el campo especie es un dato de una especie: escríbalo en una frase propia, sin otros datos, con el molde de su etiqueta: "
  + `${textoDeMoldesReglasConEspecie()} En ${MARCADOR_NOMBRE}, cite el id de su campo especie (no use el campo sujeto); en ${MARCADOR_DATO}, el id del `
  + "propio dato. Las dos referencias son distintas: lo que sigue a «de la especie» es siempre [nombre], nunca el id del dato. El molde ya trae "
  + "«de la especie»: no la repita. Para otro dato de esa especie, escriba otra frase con su molde. El nombre de una especie nunca va solo en una "
  + "frase, y nunca cite el nombre de otra especie en ella.";

const PORTAFOLIO =
  "- Un hecho sin campo especie es de una regla del portafolio: escríbalo con su molde sin nombre, sin «de la especie»: "
  + `${textoDeMoldesReglasDePortafolio()}`;

const REGLAS_DE_CONTENIDO = [
  "Reglas de contenido:",
  CIFRAS,
  SEGMENTOS,
  NO_ESCRIBIR_OBLIGATORIOS,
  UNA_ORACION,
  UN_DATO,
  ESPECIE,
  PORTAFOLIO,
  ANCLA,
  MOVIMIENTO,
  "- No recomiende comprar, vender ni mantener, ni le diga al lector qué hacer.",
  "- No prediga ni diga qué va a pasar: describa solo lo que dicen los hechos.",
  VOCABULARIO,
].join("\n");

const segmento = (pieza: string): string => (pieza === MARCADOR_NOMBRE ? '{"ref":"H01"}' : pieza === MARCADOR_DATO ? '{"ref":"H02"}' : `{"texto":"${pieza}"}`);

/** Un molde convertido en los segmentos de ejemplo: [nombre] es la referencia H01 y [dato], la H02 (distintas, solo por la forma). */
function segmentosDeEjemplo(molde: string): string {
  const piezas = molde.split(/(\[nombre\]|\[dato\])/u).map((p) => p.trim()).filter((p) => p !== "");
  return `{"segmentos":[${piezas.map(segmento).join(",")}]}`;
}

const FRASE_ESPECIE_CON_ES = segmentosDeEjemplo(moldeReglas("REGLA_TOCADA", true));
const FRASE_PLAZO_ESPECIE = segmentosDeEjemplo(moldeReglas("REGLA_DIAS_AL_PLAZO", true));
const FRASE_PORTAFOLIO = segmentosDeEjemplo(moldeReglas("REGLA_PLAZO", false));

const EJEMPLOS = [
  "Ejemplos de frases correctas (solo la forma). En los de una especie, H01 es el id del nombre y H02, el id del dato: son distintos. En el del "
    + "portafolio no hay nombre y H02 es el id del dato. Use los ids, los datos y las etiquetas de los hechos que recibe.",
  FRASE_ESPECIE_CON_ES,
  FRASE_PLAZO_ESPECIE,
  FRASE_PORTAFOLIO,
].join("\n");

const RESPUESTA =
  `Responda solo con un JSON de esta forma: {"frases":[${FRASE_ESPECIE_CON_ES},${FRASE_PORTAFOLIO}]}. Cada segmento tiene una sola clave: «texto» o «ref». `
  + "La prosa va en los segmentos de texto y cada dato, en un segmento de referencia con su id. Los ejemplos solo muestran la forma.";

export const TEXTO_PROMPT_REGLAS_V4: string = [
  `${PRESENTACION} ${TEMA}`,
  ENTRADA,
  REGLAS_DE_CONTENIDO,
  [...REGLAS_DE_FORMA, LARGO].join("\n"),
  EJEMPLOS,
  RESPUESTA,
].join("\n\n");
