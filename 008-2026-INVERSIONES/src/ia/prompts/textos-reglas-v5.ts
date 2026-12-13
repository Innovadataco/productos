/**
 * El texto del prompt `resumen-reglas-v5` (REGLAS). El v4 (`textos-reglas-v4.ts`) no cambia ni un byte: queda recalculable en
 * `PROMPTS_HISTORICOS_REGLAS`. Por qué existe el v5 (medición del frente B con qwen2.5:14b: 6 de 15 válidas; en 5 de los 9 rechazos el modelo
 * puso el nombre de la PRIMERA especie sobre datos de otra, y el ejemplo «El plazo de la regla es [dato]» del portafolio se copiaba sobre datos de una
 * especie, sin sujeto):
 * - El SISTEMA escribe el sujeto de cada dato («de la especie» y el nombre, «del portafolio», el número de la regla): el modelo cita solo el
 *   dato, con su molde, y no escribe ni cita el nombre de la especie (`validador/sujeto-reglas.ts`, validador-v6).
 * - Un solo molde por dato, sin «de la especie [nombre]» y sin molde aparte para el portafolio (`moldes-reglas-v5.ts`).
 * - Una frase habla de una sola regla y de una sola especie.
 * - Los ejemplos no traen el plazo ni dos referencias distintas: dos datos, uno por frase.
 * Sin dígitos fuera de los ids de ejemplo H01 a H04. Los moldes y los ejemplos se arman desde `moldes-reglas-v5.ts`: no se escriben a mano.
 */
import { ENTRADA, PRESENTACION, REGLAS_DE_FORMA } from "./textos";
import { MARCADOR_DATO } from "./moldes-reglas";
import { moldeReglasV5, textoDeMoldesReglasV5 } from "./moldes-reglas-v5";

const TEMA =
  "del estado de las reglas del plan de un portafolio de inversión: las reglas tocadas o en su nivel, la distancia al nivel, los plazos, "
  + "el cierre de la especie y los próximos dividendos. Las reglas no le dicen al lector qué hacer: no diga qué hacer con ellas. El sistema "
  + "ya escribe los hechos obligatorios: usted escribe, con los demás hechos, las frases que complementan. Cada dato que mencione lleva su referencia.";

const CIFRAS =
  "- No escriba cifras: ni dígitos, ni números en palabras, ni porcentajes, ni montos, ni fechas, ni meses, ni días de la semana, ni «ayer» o "
  + "«mañana». La cifra la pone el sistema donde usted pone la referencia.";

const SEGMENTOS =
  "- Cada frase es una lista de segmentos. Un segmento de texto lleva solo prosa; un segmento de referencia lleva solo el id de un hecho, por "
  + "ejemplo H01, y el sistema lo cambia por la cifra exacta. Nunca escriba el id ni llaves dentro de la prosa. No escriba la unidad "
  + "después de la referencia.";

const NO_ESCRIBIR_OBLIGATORIOS =
  "- Los hechos con obligatorio verdadero los escribe el sistema por su cuenta: no los escriba. Escriba solo frases con hechos de "
  + "obligatorio falso, de los más útiles para el lector: primero los de una regla tocada o en su nivel. Cada frase cita al menos un hecho.";

const UNA_ORACION =
  "- Cada elemento de la lista de frases es una sola oración. Para decir otra cosa, abra otra frase en la lista: cierre la frase con el segmento "
  + "de texto del punto y empiece otro elemento de la lista.";

const UN_DATO =
  "- Un solo dato por frase: cada frase lleva un dato con su molde y nada más. Cada dato se escribe con su molde, tal cual, y su referencia ocupa el "
  + `lugar de la cifra: ${textoDeMoldesReglasV5()} Una etiqueta sin su referencia hace rechazar el resumen, y una referencia sin su etiqueta también.`;

const SUJETO =
  "- El sistema escribe de quién es cada dato, al principio de su frase: «de la especie» con el nombre de la especie, «del portafolio» si el dato es de "
  + "una regla del portafolio, y el número de la regla cuando una especie tiene varias. No escriba «de la especie» ni el nombre de la especie, y no cite el hecho "
  + "con el nombre de la especie (ESPECIE_NOMBRE) ni lo use como dato: cada frase cita solo el dato. El campo especie solo le dice de qué especie es el dato.";

const UNA_REGLA =
  "- Una frase habla de una sola regla y de una sola especie: los datos de una misma regla tienen el mismo sujeto (el id de su ancla). Para otra regla o para "
  + "otra especie, abra otra frase; no junte en una frase datos de reglas distintas.";

const MOVIMIENTO =
  "- No describa movimientos ni valore los datos: después de cada etiqueta van «es» o «son» y la referencia de ese dato, nunca otro verbo ni un adjetivo.";

const ANCLA =
  "- El hecho de clave REGLA_DEL_PLAN es el ancla de una regla: no es un dato ni un nombre, y no se cita nunca, ni en una frase ni en un ítem.";

const VOCABULARIO =
  "- Use solo las palabras de los moldes, palabras de enlace (el, la, los, las, de, en, y) y los verbos es y son. Una palabra distinta hace rechazar el resumen: no agregue comentarios.";

const LARGO =
  "- Escriba entre una y seis frases. Con las cifras ya puestas, cada frase tiene hasta doscientos ochenta caracteres y el resumen completo, hasta mil doscientos.";

const REGLAS_DE_CONTENIDO = [
  "Reglas de contenido:",
  CIFRAS,
  SEGMENTOS,
  NO_ESCRIBIR_OBLIGATORIOS,
  UNA_ORACION,
  UN_DATO,
  SUJETO,
  UNA_REGLA,
  ANCLA,
  MOVIMIENTO,
  "- No recomiende comprar, vender ni mantener, ni le diga al lector qué hacer.",
  "- No prediga ni diga qué va a pasar: describa solo lo que dicen los hechos.",
  VOCABULARIO,
].join("\n");

const segmento = (pieza: string, id: string): string => (pieza === MARCADOR_DATO ? `{"ref":"${id}"}` : `{"texto":"${pieza}"}`);

/** Un molde convertido en los segmentos de ejemplo: [dato] es la referencia con el id dado (solo por la forma). */
function segmentosDeEjemplo(molde: string, id: string): string {
  const piezas = molde.split(/(\[dato\])/u).map((p) => p.trim()).filter((p) => p !== "");
  return `{"segmentos":[${piezas.map((p) => segmento(p, id)).join(",")}]}`;
}

const FRASE_TOCADA = segmentosDeEjemplo(moldeReglasV5("REGLA_TOCADA"), "H01");
const FRASE_DISTANCIA = segmentosDeEjemplo(moldeReglasV5("REGLA_DISTANCIA"), "H02");

const EJEMPLOS = [
  "Ejemplos de frases correctas (solo la forma). H01 y H02 son los ids de datos distintos: cada frase cita su propio dato. Use los ids, los datos y las etiquetas de los "
    + "hechos que recibe; el sistema agrega de quién es cada dato.",
  FRASE_TOCADA,
  FRASE_DISTANCIA,
].join("\n");

const RESPUESTA =
  `Responda solo con un JSON de esta forma: {"frases":[${FRASE_TOCADA},${FRASE_DISTANCIA}]}. Cada segmento tiene una sola clave: «texto» o «ref». `
  + "La prosa va en los segmentos de texto y cada dato, en un segmento de referencia con su id. Los ejemplos solo muestran la forma.";

export const TEXTO_PROMPT_REGLAS_V5: string = [
  `${PRESENTACION} ${TEMA}`,
  ENTRADA,
  REGLAS_DE_CONTENIDO,
  [...REGLAS_DE_FORMA, LARGO].join("\n"),
  EJEMPLOS,
  RESPUESTA,
].join("\n\n");
