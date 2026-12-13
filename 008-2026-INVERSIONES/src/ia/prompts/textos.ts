/**
 * Los textos de los prompts, en español y de usted. Son constantes: no llevan ningún dato del paquete (el cotejo de
 * `armarPedido` es literal) ni dígitos fuera del id «H01» de la forma de ejemplo (así nunca chocan con un valor o una
 * presentación). Versión v2: el modelo da segmentos de texto y de referencia, nunca la cita dentro de la prosa. Versión v3:
 * el nombre de la especie sale del campo `especie` de la vista (ya resuelto), sin recorrer la cadena de `sujeto`, y la
 * regla de no recomendar no usa palabras de consejo (el candado de lenguaje de los prompts). Los límites van en palabras y son los de `LIMITES_SALIDA`. Cambiar un texto es otra versión del prompt.
 * DIARIO v4: el código escribe los obligatorios (`validador/obligatorias.ts`), así que el prompt no manda citarlos; el modelo
 * escribe de una a cuatro frases con los demás hechos, con ejemplos de etiquetas no obligatorias y los límites de su parte.
 * Los textos de REGLAS y ESCENARIOS (v3) no cambian: cada uno sigue siendo el mismo, byte a byte.
 * DIARIO v5: la viñeta de las especies trae un molde por dato (`moldes-diario.ts`), un dato de especie por frase, y prohíbe «misma» y «mismo».
 * DIARIO v6: sin nombrar lo que prohíbe (nombrarlo lo siembra), con la etiqueta sin referencia también rechazada, una o dos frases,
 * ejemplos y RESPUESTA con etiquetas no obligatorias, y sin la regla de movimiento («nunca después de es») que chocaba con los moldes.
 * DIARIO v7: la estructura exacta de la salida ideal (una frase de datos que no son de especie y, si la hay, otra con un solo dato de
 * especie y su molde), cada frase cerrada con el punto y nunca con coma, y la RESPUESTA con las dos frases; sin ordinales ni números nuevos.
 * Las viñetas comunes son constantes con nombre y cada tipo arma su lista con `Piezas`: REGLAS y ESCENARIOS no cambian un byte.
 */
import { ETIQUETA_RANGO } from "../../analisis/puntos/etiquetas";
import { textoDeMoldesDiario } from "./moldes-diario";

export const PRESENTACION = "Usted redacta, en español de Colombia y tratando al lector de usted, un resumen breve";

export const ENTRADA = "Recibe un JSON con el tipo de resumen y una lista de hechos. Cada hecho trae su id, su clave, su etiqueta, el id del "
  + "hecho del que depende (sujeto, si aplica), el id del nombre de la especie de la que es el dato (especie, si aplica), su dirección (SUBE, BAJA, IGUAL o NO_APLICA), su cercanía "
  + "a un umbral (CERCA, LEJOS o NO_APLICA), su frescura (HOY, RECIENTE o ATRASADO), su calidad y si es obligatorio. Los "
  + "hechos no traen cifras: las pone el sistema.";

const CITAR_OBLIGATORIOS =
"- Cite todos los hechos obligatorios, sin falta. Procedimiento: recorra la lista de hechos en su orden; cada vez que un hecho "
    + "tenga obligatorio verdadero, escriba la frase de ese hecho (una frase por hecho obligatorio, o dos unidos con «y»), en "
    + "ese mismo orden, sin saltarse ninguno. Termine ese recorrido antes de agregar nada más; solo si sobran frases (hasta "
    + "seis), agregue otros hechos. Los hechos obligatorios son pocos (no más de seis, con los nombres de especie incluidos), "
    + "así que caben. Cada frase cita al menos un hecho.";

const LARGO_DEL_RESUMEN =
"- Escriba entre una y seis frases. Con las cifras ya puestas, cada frase tiene hasta doscientos ochenta caracteres y el "
    + "resumen completo, hasta mil doscientos.";

/** La viñeta de las especies de REGLAS y ESCENARIOS (v3): el DIARIO usa la suya, con moldes (`ESPECIE_DEL_DIARIO`). */
const ESPECIE_DE_SIEMPRE =
  "- Un hecho con el campo especie es un dato de una especie: cite el id de su campo especie en una referencia, en la misma "
    + "frase, justo después de «de la especie» y antes del verbo; luego cite el dato con su propio id. No use el campo sujeto "
    + "para hallar la especie: el campo especie ya trae el id del nombre, y nunca cite el nombre de otra especie en esa frase. "
    + "Las dos referencias son distintas: la primera es el id del nombre (el valor del campo especie) y la segunda, el id del "
    + "propio dato; nunca ponga el id del dato después de «de la especie», ni el id del nombre en el lugar del dato. En los "
    + "ejemplos, las dos referencias muestran el mismo id solo por la forma. El nombre de una especie nunca va solo en una frase («el nombre de "
    + "la especie es…» está mal): va dentro de la frase de un dato de esa especie. No escriba «especie» más de una vez seguida.";

const ETIQUETA_DE_SIEMPRE =
  "- Cada dato se escribe con su etiqueta completa, tal cual, justo antes de su referencia, y la referencia ocupa el lugar de "
    + "la cifra. La referencia nunca queda suelta al final ni sin su etiqueta. No use adjetivos para valorar (como baja, alta, bajista o lejos) salvo los permitidos.";

const MOVIMIENTO_DE_SIEMPRE =
  "- Hable de movimiento solo cuando el hecho tiene dirección: subió, solo si es SUBE; bajó, solo si es BAJA; se mantuvo, solo si "
    + "es IGUAL, y ese verbo va solo, nunca después de «es» (no «es sube»), en la misma parte de la frase y junto al dato cuya dirección es esa. Si es NO_APLICA, no use verbos "
    + "de movimiento. En duda, no los use.";

const CERCANIA_DE_SIEMPRE =
  "- Diga cerca solo junto a un dato con cercanía CERCA y lejos solo junto a uno con LEJOS; no use esas palabras en otro caso. "
    + "Diga hoy solo junto a un dato con frescura HOY. No use alto, bajo, caída ni justo si no están en la etiqueta del dato.";

const VOCABULARIO_DE_SIEMPRE =
  "- Use solo las palabras de las etiquetas de los hechos, palabras de enlace (el, la, de, en, y, pero, mientras, también, "
    + "además, según) y verbos neutros como es, son, fue, está, queda, quedó, tiene, suma, registra, alcanzó, llegó, faltan, "
    + "cerró, subió, bajó o se mantuvo. Una palabra distinta hace rechazar el resumen: no agregue adjetivos ni comentarios.";

/** Las viñetas que cambian de un tipo a otro; `cercania` va solo donde el tipo tiene datos con cercanía (null: se omite). */
interface Piezas {
  readonly obligatorios: string;
  readonly etiqueta: string;
  readonly especie: string;
  readonly movimiento: string;
  readonly cercania: string | null;
  readonly vocabulario: string;
  readonly largo: string;
}

/** Las reglas de REGLAS y ESCENARIOS (v3): byte a byte las de siempre. */
const PIEZAS_DE_SIEMPRE: Piezas = {
  obligatorios: CITAR_OBLIGATORIOS,
  etiqueta: ETIQUETA_DE_SIEMPRE,
  especie: ESPECIE_DE_SIEMPRE,
  movimiento: MOVIMIENTO_DE_SIEMPRE,
  cercania: CERCANIA_DE_SIEMPRE,
  vocabulario: VOCABULARIO_DE_SIEMPRE,
  largo: LARGO_DEL_RESUMEN,
};

const reglasDeContenido = (piezas: Piezas): readonly string[] => [
  "Reglas de contenido:",
  "- No escriba cifras: ni dígitos, ni números en palabras, ni porcentajes, ni montos, ni fechas, ni meses, ni días de la "
    + "semana, ni «ayer» o «mañana». La cifra la pone el sistema donde usted pone la referencia.",
  "- Cada frase es una lista de segmentos. Un segmento de texto lleva solo prosa; un segmento de referencia lleva solo el id de "
    + "un hecho, por ejemplo H01, y el sistema lo cambia por la cifra exacta. Nunca escriba el id ni llaves dentro de la prosa. "
    + "No escriba la unidad después de la referencia.",
  piezas.obligatorios,
  "- Cada elemento de la lista de frases es una sola oración. Para decir otra cosa, abra otra frase en la lista: cierre la "
    + "frase con el segmento de texto del punto y empiece otro elemento de la lista. Incorrecto: un elemento con segmentos "
    + "texto, referencia, texto de punto y luego más segmentos de otra oración. Correcto: un elemento por oración.",
  piezas.etiqueta,
  "- Un solo dato por parte de la frase: si cita dos, sepárelos con «y» o «pero» y repita la etiqueta del segundo. Nunca ponga "
    + "dos referencias seguidas sin palabras en medio.",
  piezas.especie,
  piezas.movimiento,
  ...(piezas.cercania === null ? [] : [piezas.cercania]),
  "- No recomiende comprar, vender ni mantener, ni le diga al lector qué hacer.",
  "- No prediga ni diga qué va a pasar: describa solo lo que dicen los hechos.",
  piezas.vocabulario,
];

export const REGLAS_DE_FORMA: readonly string[] = [
  "Reglas de forma:",
  "- Cada frase es una sola oración, con un solo punto, al final, escrito como el último segmento de texto («.»). No ponga "
    + "otro punto dentro de la frase: para seguir, use «y», «pero» o coma.",
  "- Empiece cada frase con mayúscula y no use otra mayúscula, salvo las siglas de las etiquetas.",
  "- Un solo espacio entre palabras, ninguno al inicio ni al final de la frase. Ponga el espacio al empezar el segmento de texto "
    + "que sigue a una referencia (por ejemplo «, y la ganancia total es»), y el signo de puntuación pegado a la referencia.",
  "- Escriba solo texto plano: sin viñetas, sin markdown, sin comillas, sin guiones, sin signos de interrogación o de "
    + "exclamación, sin saltos de línea, sin enlaces y sin emojis.",
];

/** Las reglas de redacción: las comunes y, de `piezas`, las viñetas propias del tipo. */
const reglasDeRedaccion = (piezas: Piezas): string => [...reglasDeContenido(piezas), ...REGLAS_DE_FORMA, piezas.largo].join("\n");

const REGLAS_DE_REDACCION = reglasDeRedaccion(PIEZAS_DE_SIEMPRE);

/** El DIARIO: el sistema escribe los obligatorios; el modelo, una o dos frases con los demás (y hasta seiscientos caracteres). */
const NO_ESCRIBIR_OBLIGATORIOS =
  "- Los hechos con obligatorio verdadero los escribe el sistema por su cuenta: no los escriba. Escriba solo frases con hechos de "
    + "obligatorio falso, de los más útiles para el lector. Cada frase cita al menos un hecho.";

const LARGO_DEL_DIARIO =
  "- Escriba una o dos frases. Una frase lleva datos que no son de especie y otra, si la hay, lleva un solo dato de especie y su "
    + "molde; nunca escriba más de un dato de especie en el resumen. Cada frase termina en el segmento de texto «.» y nunca en una "
    + "coma, y cada elemento de la lista es una sola oración. Cada frase tiene hasta doscientos ochenta caracteres, cifras "
    + "incluidas, y las dos juntas, hasta seiscientos.";

/**
 * El DIARIO v6: la etiqueta sin su referencia también hace rechazar el resumen; después de cada etiqueta van «es» o «son» y la
 * referencia; y el texto no nombra las palabras que prohíbe (nombrarlas las siembra en la salida).
 */
const ETIQUETA_DEL_DIARIO =
  "- Cada dato se escribe con su etiqueta completa, tal cual, y su referencia ocupa el lugar de la cifra; un dato de especie, con "
    + "su molde. Una etiqueta sin su referencia hace rechazar el resumen, y una referencia sin su etiqueta también.";

const MOVIMIENTO_DEL_DIARIO =
  "- No describa movimientos ni valore los datos: después de cada etiqueta van «es» o «son» y la referencia de ese dato, nunca "
    + "otro verbo ni un adjetivo, también después de la «y».";

const VOCABULARIO_DEL_DIARIO =
  "- Use solo las palabras de las etiquetas de los hechos, palabras de enlace (el, la, los, las, de, en, y, pero, también, "
    + "además) y los verbos es y son. Una palabra distinta hace rechazar el resumen: no agregue comentarios.";

const ESPECIE_DEL_DIARIO =
  "- Un hecho con el campo especie es un dato de una especie: escríbalo en una frase propia, sin otros datos, con el molde de su "
    + `etiqueta: ${textoDeMoldesDiario()} En [nombre], cite el id de su campo especie (no use el campo sujeto); en [dato], el `
    + "id del propio dato. Las dos referencias son distintas: lo que sigue a «de la especie» es siempre [nombre], nunca el id "
    + "del dato. La etiqueta ya trae «de la especie»: no la repita. Para otro dato de esa especie, escriba otra frase con su "
    + "molde. El nombre de una especie nunca va solo en una frase, y nunca cite el nombre de otra especie en ella.";

const REGLAS_DE_REDACCION_DIARIO = reglasDeRedaccion({
  obligatorios: NO_ESCRIBIR_OBLIGATORIOS,
  etiqueta: ETIQUETA_DEL_DIARIO,
  especie: ESPECIE_DEL_DIARIO,
  movimiento: MOVIMIENTO_DEL_DIARIO,
  cercania: null,
  vocabulario: VOCABULARIO_DEL_DIARIO,
  largo: LARGO_DEL_DIARIO,
});

/** La forma de la respuesta; `frases` son las frases de ejemplo (en el DIARIO, dos, con etiquetas no obligatorias). */
const respuestaCon = (frases: string): string => `Responda solo con un JSON de esta forma: {"frases":[${frases}]}`
  + '. Cada segmento tiene una sola clave: «texto» o «ref». La prosa va en los segmentos de '
  + "texto y cada dato, en un segmento de referencia con su id. Los ejemplos solo muestran la forma: el id H01 es de ejemplo; "
  + "use los ids, los datos y las etiquetas de los hechos que recibe.";

const frasesDeEjemplo = (...textos: string[]): string => textos.map((t) => `{"segmentos":[{"texto":"${t}"},{"ref":"H01"},{"texto":"."}]}`).join(",");

const RESPUESTA = respuestaCon(frasesDeEjemplo("El valor de las acciones es"));
const RESPUESTA_DEL_DIARIO = respuestaCon(
  '{"segmentos":[{"texto":"La ganancia sin vender es"},{"ref":"H01"},{"texto":", y la ganancia por ventas es"},{"ref":"H01"},'
    + '{"texto":"."}]},{"segmentos":[{"texto":"El precio de cierre de la especie"},{"ref":"H01"},{"texto":"es"},{"ref":"H01"},{"texto":"."}]}',
);

/** Una frase de ejemplo: las piezas son texto o, si son `null`, una referencia (el id H01 es solo de forma). */
const frase = (...piezas: (string | null)[]): string =>
  `{"segmentos":[${piezas.map((p) => (p === null ? '{"ref":"H01"}' : `{"texto":"${p}"}`)).join(",")}]}`;
const ejemplos = (...frases: string[]): string => frases.join("\n");

const armar = (tema: string, ejemplos: string, reglas: string = REGLAS_DE_REDACCION, respuesta: string = RESPUESTA): string =>
  [`${PRESENTACION} ${tema}`, ENTRADA, reglas, `Ejemplos de frases correctas (solo la forma):\n${ejemplos}`, respuesta].join("\n\n");

export const TEXTO_PROMPT_DIARIO = armar(
  "del día de un portafolio de inversiones: las ganancias sin vender, los dividendos y las comisiones, los cierres atrasados, "
    + "las especies, las tasas y el fondo. El sistema ya escribe los hechos obligatorios: usted escribe, con los demás hechos, "
    + "las frases que complementan el día. Cada dato que mencione lleva su referencia.",
  ejemplos(
    frase("La ganancia sin vender es", null, ", y la ganancia por ventas es", null, "."),
    frase("Los dividendos recibidos son", null, ", y las comisiones pagadas son", null, "."),
    frase("Las especies sin precio son", null, ", y las especies con cierre atrasado son", null, "."),
    frase("El valor de la unidad del fondo es", null, ", y el valor del fondo es", null, "."),
    frase("El precio de cierre de la especie", null, "es", null, "."),
    frase("La variación del día de la especie", null, "es", null, "."),
  ),
  REGLAS_DE_REDACCION_DIARIO,
  RESPUESTA_DEL_DIARIO,
);

export const TEXTO_PROMPT_REGLAS = armar(
  "del estado de las reglas del plan de un portafolio de inversión: qué regla está cerca de su nivel, cuál se tocó, los "
    + "plazos y los próximos dividendos. Las reglas no le dicen al lector qué hacer: no diga qué hacer con ellas. Cada regla tocada o cercana que sea obligatoria lleva su frase, con el nombre de su especie.",
  ejemplos(
    frase("La regla tocada de la especie", null, "es", null, "."),
    frase("La distancia al nivel de la regla de la especie", null, "es", null, "."),
    frase("La distancia al nivel de la regla de la especie", null, ", cerca del nivel, es", null, "."),
    frase("Los días que faltan para el plazo de la regla de la especie", null, "son", null, "."),
  ),
);

export const TEXTO_PROMPT_ESCENARIOS = armar(
  "de los escenarios de la proyección de un portafolio de inversiones: el bajo, el central y el alto en cada horizonte, lo "
    + "aportado, la probabilidad de terminar por debajo de lo aportado, la caída máxima y la volatilidad. Son escenarios "
    + "ilustrativos, no pronósticos: use el condicional (por ejemplo, «en el escenario central a corto plazo, el valor "
    + "quedaría en» y, enseguida, la referencia del dato) y nunca el futuro. Casi siempre son obligatorios el escenario central de los tres horizontes (corto, medio y largo) y la "
    + "probabilidad de terminar por debajo de lo aportado: escriba al menos cuatro frases: una por cada uno.",
  ejemplos(
    frase("El escenario central a corto plazo quedaría en", null, "."),
    frase("El escenario central a medio plazo quedaría en", null, "."),
    frase("El escenario central a largo plazo quedaría en", null, "."),
    frase("La probabilidad de terminar por debajo de lo aportado es", null, "."),
    frase("La caída máxima mediana sería", null, ", y la volatilidad anual histórica sería", null, "."),
  ),
);

/**
 * SIMULACION (`resumen-simulacion-v1`): el modelo describe el estado actual de cada punto del portafolio, en tercera persona y
 * sin dirigirse al lector (el vocabulario de SIMULACION no tiene «usted»). No menciona el cambio ni el antes, y no nombra la compra
 * ni la venta. La salida es `salida-v3`: hasta cuatro frases y, en `revisar`, hasta dos ítems nominales. Las palabras de cada rango
 * son las de `ETIQUETA_RANGO` (el paso 1), para que el modelo use la de su rango (RANGO_CONTRADICE). Cada punto de una especie
 * cita el id del nombre (campo especie): el código pone el nombre. Sin dígitos fuera de «H01». Este es el v1 corregido antes de
 * cualquier uso (nunca salió de su rama): desde que se use, una versión nunca cambia de texto.
 */
const PRESENTACION_SIMULACION = "Redacte, en español de Colombia, en tercera persona, sin dirigirse al lector, un resumen breve";

const PALABRAS_DE_RANGO = Object.values(ETIQUETA_RANGO)
  .flatMap((porRango) => Object.entries(porRango as Record<string, string>).map(([rango, palabra]) => `${rango} es «${palabra}»`))
  .join("; ");

const ENTRADA_SIMULACION = "Recibe un JSON con el tipo de resumen y una lista de hechos. Cada hecho trae su id, su clave, su etiqueta, el id del hecho del que "
  + "depende (sujeto, si aplica), el id del nombre de la especie de la que es el dato (especie, si aplica), su rango (un código como "
  + "MUY_ELEVADO), su importancia (ALTA, MEDIA o BAJA), su dirección, su cercanía, su frescura, su calidad y si es obligatorio. Los hechos "
  + "no traen cifras ni nombres: las pone el sistema.";

const REGLAS_SIMULACION = [
  "Reglas de contenido:",
  "- Describa el estado actual de cada punto: cómo está en este momento, y nada más.",
  "- No escriba cifras: ni dígitos, ni números en palabras, ni porcentajes, ni montos, ni fechas. La cifra la pone el sistema donde "
    + "se pone la referencia.",
  "- Cada frase es una lista de segmentos. Un segmento de texto lleva solo prosa; un segmento de referencia lleva solo el id de un "
    + "hecho, por ejemplo H01, y el sistema lo reemplaza por la cifra exacta. Nunca escriba el id ni llaves dentro de la prosa. No escriba "
    + "la unidad después de la referencia.",
  "- Un hecho con el campo especie es un dato de una especie: cite el id de su campo especie en una referencia, en la misma frase, "
    + "justo después de «de la especie» y delante del verbo; luego cite el dato con su propio id. Las dos referencias son distintas: la "
    + "primera es el id del nombre (el valor del campo especie) y la segunda, el id del propio dato. El nombre de la especie nunca va "
    + "solo en una frase: va dentro de la frase de un dato de esa especie. Los datos del portafolio no llevan especie.",
  "- Cada punto se escribe con su etiqueta completa, tal cual, justo delante de su referencia, y después se dice su rango con la palabra "
    + `que corresponde según el código del rango del hecho: ${PALABRAS_DE_RANGO}. Use solo la palabra del rango de ese hecho, nunca la de otro.`,
  "- Cada elemento de la lista de frases es una sola oración, con un solo punto, al final, escrito como el último segmento de texto. "
    + "Un solo dato por parte de la frase; nunca dos referencias seguidas sin palabras en medio.",
  "- Los puntos de importancia ALTA son obligatorios: cítelos todos y primero, de mayor a menor importancia.",
  "- Escriba hasta cuatro frases y, en revisar, hasta dos ítems. Un ítem es el nombre de un punto con su referencia (y, si es de una "
    + "especie, la referencia de su nombre), sin verbos y sin punto final; va de mayor a menor importancia y no repite un punto.",
  "- No dé consejos ni indique al lector qué hacer.",
  "- No prediga ni diga qué va a pasar: describa solo lo que dicen los hechos.",
  "- Use solo las palabras de las etiquetas de los hechos, las palabras de los rangos y palabras de enlace muy simples (el, la, los, "
    + "las, de, del, en, y, su, sus) con los verbos es, son, está, están, queda o quedan. Una palabra distinta hace rechazar el resumen.",
  "Reglas de forma:",
  "- Empiece cada frase con mayúscula y no use otra mayúscula. Un solo espacio entre palabras, y el signo de puntuación pegado a la referencia.",
  "- Escriba solo texto plano: sin viñetas, sin markdown, sin comillas, sin guiones, sin signos de interrogación o de exclamación, "
    + "sin saltos de línea, sin enlaces y sin emojis.",
].join("\n");

const RESPUESTA_SIMULACION = 'Responda solo con un JSON de esta forma: {"frases":[{"segmentos":[{"texto":"El peso de la especie"},{"ref":"H01"},'
  + '{"texto":"queda en"},{"ref":"H01"},{"texto":", muy elevado."}]}],"revisar":[{"segmentos":[{"texto":"Concentración del portafolio"},'
  + '{"ref":"H01"}]}]}. Cada segmento tiene una sola clave: «texto» o «ref». Los ejemplos solo muestran la forma: el id H01 es de ejemplo '
  + "(en la frase de la especie, la primera referencia es el id del nombre y la segunda, el del dato); use los ids, los datos y las "
  + "etiquetas de los hechos que recibe.";

export const TEXTO_PROMPT_SIMULACION = [
  `${PRESENTACION_SIMULACION} del estado actual de un portafolio de inversiones: el peso de la especie, la concentración del portafolio, `
    + "la contribución de la especie al riesgo, el efecto de la caída de la especie en el portafolio, la probabilidad de quedar por debajo de "
    + "lo aportado y la cercanía al nivel de la regla. Describa el estado actual de cada punto.",
  ENTRADA_SIMULACION,
  REGLAS_SIMULACION,
  `Ejemplos de frases correctas (solo la forma):\n${[
    frase("El peso de la especie", null, "queda en", null, ", muy elevado."),
    frase("La concentración del portafolio queda en", null, ", elevada."),
    frase("La probabilidad de quedar por debajo de lo aportado queda en", null, ", elevada."),
  ].join("\n")}`,
  RESPUESTA_SIMULACION,
].join("\n\n");
