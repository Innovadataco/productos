/**
 * D-039 fase 2 (E1) · lo que la fila guardada y la respuesta del DUEÑO ya NO traen: el portafolio, la caja, el análisis y la vista práctica. Jelk decidió (07-12) que el simulador es un
 * ejercicio por acción, «independientemente del portafolio».
 *
 * LA PRIMERA CAPA es imposible por construcción: la respuesta y la fila del dueño se arman desde un DTO cerrado (lista blanca campo por campo, en el código que las arma, que también
 * exporta su esquema de claves profundas). ESTE módulo es la SEGUNDA capa, simple y sin juicio propio sobre la forma del dueño. Hace tres cosas:
 * 1. `clavesSobrantes(valor, esquema, obligatorias?)`: comparador genérico de claves profundas contra un ESQUEMA dado (un árbol de claves: `true` es una hoja; un nodo es un objeto de
 *    esquemas; un arreglo lleva el esquema de su elemento, `[esquema]`). Devuelve las rutas que sobran. `null` y `undefined` valen en una clave permitida por el esquema (una clave que sobra se marca aunque valga null). Lo que no es de la forma del
 *    esquema (un objeto donde va una hoja, un arreglo donde va un nodo, un Map, una clase, una fecha, una función, un bigint) sobra con su ruta. Las claves se buscan con `Object.hasOwn`.
 * 2. `palabrasProhibidasEn(valor)`: el barrido de `PALABRAS_DE_CAJA` (con NFC) sobre TODAS las hojas de texto, incluidas notas y errores. Marca también los valores que no son
 *    JSON plano. NO hay excepciones de texto: lo que hoy cita «portafolio» o «posición» (ESPECIE_DESCONOCIDA y ORDEN_FUERA_DE_RANGO de la familia) se marca; el dueño tiene textos neutros.
 * 3. `clavesDelDueno(x, { esquema })`: el envoltorio para la respuesta y la fila del DUEÑO, con el `esquema` OBLIGATORIO (sin él no compila y lanza TypeError). `clavesDelPortafolioEn(x, versionesAparte?, opciones?)`: el control positivo. Acepta la respuesta HTTP (`{ ok, vista, … }` o `{ ok: false, errores }`), la fila (`{ resultado, versiones,
 *    entradas, … }`, con esas tres claves obligatorias) o el `resultado` suelto, y devuelve los 16 nombres de `CLAVES_DEL_PORTAFOLIO` (por presencia de clave), el saldo (`entradas.saldo`,
 *    `entradas.recibidas.saldoComisionista`, `saldo`), y, si `opciones.esquema` viene, «clave nueva: <ruta>» por cada ruta que sobra, más el barrido de palabras. [] = limpio.
 *    Una forma desconocida, o una fila sin `entradas`, `versiones` o `resultado`, LANZA TypeError, nunca da [].
 * Límite de esta capa (a propósito): una CIFRA de caja sin ninguna palabra de caja y bajo una clave que el esquema permite NO se detecta aquí; eso lo impide el DTO cerrado de la primera capa.
 * Límites a propósito: los caracteres invisibles dentro de una palabra (U+00AD, U+200B) no se ven, y «disponible» y «balance» pueden dar falsos positivos en un aviso legítimo (A debe esperar ese ruido).
 * toJSON: un valor con `toJSON` (propio, enumerable o no, o heredado) se marca; en la raíz lanza TypeError (se serializaría distinto de lo que se revisó). Los accesores propios nunca se invocan.
 * Topes: ningún arreglo ni objeto pasa de `MAX_ELEMENTOS`, se visitan como mucho `MAX_NODOS` nodos y `MAX_PROFUNDIDAD` niveles (sobre eso lanza RangeError; un arreglo disperso enorme no se recorre).
 */
import { MAX_ELEMENTOS, MAX_NODOS, MAX_PROFUNDIDAD, clavesSobrantes, elementosDe, esEscalar, esPlano, exigirPlano, junta, tieneAccesorPropio, tieneToJSON, tocarNodo, topeDeArreglo, type Esquema } from "./esquema-claves";
import { NOTA_VALORACION_CON_PRECIO } from "@/app/operar/serializar-simulacion";
import { NOTA_CAJA_SIN_COMISION, NOTA_VALORACION } from "@/operar/simulador/textos";

export const CLAVES_DEL_PORTAFOLIO = [
  "practica",
  "tecnica.analisis",
  "tecnica.cajaAntes",
  "tecnica.cajaDespues",
  "tecnica.cajaFuente",
  "tecnica.valorAccionesAntes",
  "tecnica.valorAccionesDespues",
  "tecnica.avisos",
  "tecnica.notas[NOTA_VALORACION_CON_PRECIO]",
  "tecnica.notas[NOTA_VALORACION]",
  "tecnica.notas[NOTA_CAJA_SIN_COMISION]",
  "tecnica.especies[otras]",
  "tecnica.especies[peso]",
  "versiones.fuenteCaja",
  "versiones.certificacionId",
  "versiones.fechaCorte",
] as const;
export type ClaveDelPortafolio = (typeof CLAVES_DEL_PORTAFOLIO)[number];


export { MAX_ELEMENTOS, MAX_NODOS, MAX_PROFUNDIDAD, clavesSobrantes, type Esquema };

export interface OpcionesDelDetector {
  /** El esquema del DTO del dueño (respuesta o fila): lo que no esté en él se marca «clave nueva: <ruta>». */
  readonly esquema?: Esquema;
}

/**
 * Palabras de caja y cartera, y sus sinónimos: caja, saldo, portafolio, cartera, valor de las acciones, concentración, ponderación, peso, disponible, efectivo, liquidez, patrimonio,
 * tenencia, posición, participación, balance, «para revisar» y «usted tiene». «pesos», la moneda, NO cuenta. «efectivo» no cuenta tras «dividendo en » (texto real de la decisión: VALOR_SIN_EFECTIVO).
 * Se aplica sobre el texto normalizado por `normalizar` (NFKC, `_` y camelCase separados, espacios en blanco colapsados).
 */
export const PALABRAS_DE_CAJA =
  /(?<![\p{L}\p{N}_])(?:cajas?|saldos?|portafolios?|carteras?|valor(?:es)? (?:de )?(?:(?:sus|las|la|los) )?acciones|concentraci[oó]n(?:es)?|ponderaci[oó]n(?:es)?|peso|disponibles?|(?<!dividendo en )efectivo|liquidez|patrimonio|tenencias?|posici[oó]n(?:es)?|participaci[oó]n(?:es)?|balance|para revisar|usted tiene)(?![\p{L}\p{N}_])/iu;
/**
 * La ÚNICA excepción del barrido (decisión de Jelk, fila 62 de DECISIONES de ODIN): el texto de VENTA_SUPERA_TENENCIA, «La venta es de N acciones y usted tiene M.», que dice «usted tiene».
 * Es una constante del detector, no un parámetro. Vale solo si la raíz es exactamente `{ ok: false, errores }` (respuesta-simulacion.ts), la ruta es `errores[i]` y el texto COMPLETO
 * calza con la plantilla anclada (cantidades con puntos de miles, el formato de `cantidadEs`). Cualquier otro texto, ruta o raíz se barre entero.
 */
export const EXCEPCION_VENTA_SUPERA_TENENCIA = /^La venta es de \d{1,3}(?:\.\d{3})* acciones y usted tiene \d{1,3}(?:\.\d{3})*\.$/;
const RUTA_DE_ERROR = /^errores\[\d+\]$/;
const PALABRAS_GLOBAL = new RegExp(PALABRAS_DE_CAJA.source, "giu");

const CAJA_NO_APLICA = "NO_APLICA";
const tiene = (v: unknown, clave: string): boolean => esPlano(v) && Object.hasOwn(v, clave);
const hijo = (v: unknown, clave: string): unknown => (esPlano(v) && Object.hasOwn(v, clave) ? v[clave] : undefined);

const MAYUSCULA_TRAS_MINUSCULA = /(\p{Ll})(\p{Lu})/gu;
/** Antes del match: NFKC (ancho completo y descompuestos), `_` como espacio, camelCase separado y espacios en blanco (saltos, tabulaciones, NBSP) colapsados. */
const normalizar = (t: string): string => t.normalize("NFKC").replace(/_/g, " ").replace(MAYUSCULA_TRAS_MINUSCULA, "$1 $2").replace(/\s+/g, " ");

function barrer(v: unknown, ruta: string, profundidad: number, estado: { nodos: number; raizDeError?: boolean }, hallazgos: Set<string>): void {
  tocarNodo(estado, profundidad, ruta);
  if (typeof v === "string") {
    if (estado.raizDeError === true && RUTA_DE_ERROR.test(ruta) && EXCEPCION_VENTA_SUPERA_TENENCIA.test(v)) return;
    for (const m of normalizar(v).matchAll(PALABRAS_GLOBAL)) hallazgos.add(`texto: ${ruta} menciona «${m[0].toLowerCase()}»`);
  } else if (Array.isArray(v) && !tieneToJSON(v)) {
    elementosDe(topeDeArreglo(v, ruta)).forEach((x, i) => {
      if (x.accesor) hallazgos.add(`valor no JSON: ${ruta}[${i}]`);
      else barrer(x.valor, `${ruta}[${i}]`, profundidad + 1, estado, hallazgos);
    });
  } else if (esPlano(v)) {
    for (const [k, x] of Object.entries(exigirPlano(v, ruta))) barrer(x, junta(ruta, k), profundidad + 1, estado, hallazgos);
  } else if (!esEscalar(v)) {
    hallazgos.add(`valor no JSON: ${ruta}`);
  }
}

/** La raíz es exactamente `{ ok: false, errores: [...] }`, la forma de `respuestaDuenoConErrores`. */
function esRaizDeError(v: unknown): boolean {
  if (!esPlano(v) || Array.isArray(v)) return false;
  const claves = Object.keys(v);
  return claves.length === 2 && Object.hasOwn(v, "ok") && Object.hasOwn(v, "errores") && v.ok === false;
}

/** Las palabras prohibidas en todas las hojas de texto de `valor` («texto: <ruta> menciona «…»»), y los valores que no son JSON plano («valor no JSON: <ruta>»). */
export function palabrasProhibidasEn(valor: unknown): readonly string[] {
  if (typeof valor === "object" && valor !== null && !Array.isArray(valor) && (tieneToJSON(valor) || tieneAccesorPropio(valor))) throw new TypeError("Forma desconocida: la raíz tiene `toJSON` o un accesor propio.");
  const hallazgos = new Set<string>();
  barrer(valor, "", 0, { nodos: 0, raizDeError: esRaizDeError(valor) }, hallazgos);
  return [...hallazgos];
}

const NOMBRES_DE_LA_TECNICA: readonly (readonly [string, ClaveDelPortafolio])[] = [
  ["analisis", "tecnica.analisis"],
  ["cajaAntes", "tecnica.cajaAntes"],
  ["cajaDespues", "tecnica.cajaDespues"],
  ["cajaFuente", "tecnica.cajaFuente"],
  ["valorAccionesAntes", "tecnica.valorAccionesAntes"],
  ["valorAccionesDespues", "tecnica.valorAccionesDespues"],
  ["avisos", "tecnica.avisos"],
];
const NOMBRES_DE_LAS_NOTAS: readonly (readonly [string, ClaveDelPortafolio])[] = [
  [NOTA_VALORACION_CON_PRECIO, "tecnica.notas[NOTA_VALORACION_CON_PRECIO]"],
  [NOTA_VALORACION, "tecnica.notas[NOTA_VALORACION]"],
  [NOTA_CAJA_SIN_COMISION, "tecnica.notas[NOTA_CAJA_SIN_COMISION]"],
];

function nombresDeLaTecnica(tecnica: unknown, hayPractica: boolean, h: Set<string>): void {
  if (hayPractica) h.add("practica");
  for (const [clave, nombre] of NOMBRES_DE_LA_TECNICA) if (tiene(tecnica, clave)) h.add(nombre);
  const notas = hijo(tecnica, "notas");
  if (Array.isArray(notas)) for (const { valor: n } of elementosDe(topeDeArreglo(notas, "notas"))) for (const [texto, nombre] of NOMBRES_DE_LAS_NOTAS) if (n === texto) h.add(nombre);
  const especies = hijo(tecnica, "especies");
  if (Array.isArray(especies)) {
    const filas = elementosDe(topeDeArreglo(especies, "especies")).map((x) => x.valor);
    if (filas.length > 1) h.add("tecnica.especies[otras]");
    if (filas.some((e) => tiene(e, "pesoAntes") || tiene(e, "pesoDespues"))) h.add("tecnica.especies[peso]");
  }
}

function nombresDeLasVersiones(versiones: unknown, h: Set<string>): void {
  const v = exigirPlano(versiones, "versiones");
  if (v.fuenteCaja !== CAJA_NO_APLICA || !Object.hasOwn(v, "fuenteCaja")) h.add("versiones.fuenteCaja");
  if (Object.hasOwn(v, "certificacionId")) h.add("versiones.certificacionId");
  if (Object.hasOwn(v, "fechaCorte")) h.add("versiones.fechaCorte");
}

/** El saldo del comisionista vacío: el texto «» o solo espacios en blanco (trim). Cualquier otro valor, también null, se marca. */
const sinSaldo = (v: unknown): boolean => typeof v === "string" && v.trim() === "";

function saldoDeLasEntradas(fila: Record<string, unknown>, h: Set<string>): void {
  const e = exigirPlano(fila.entradas, "entradas");
  if (!Object.hasOwn(e, "saldo") || e.saldo !== null) h.add("entradas.saldo");
  const recibidas = hijo(e, "recibidas");
  if (tiene(recibidas, "saldoComisionista") && !sinSaldo(hijo(recibidas, "saldoComisionista"))) h.add("entradas.recibidas.saldoComisionista");
  if (Object.hasOwn(fila, "saldo") && fila.saldo !== null) h.add("saldo");
}

/**
 * `armarFila` devuelve una INSTANCIA de clase (`FilaDeSimulacion`, congelada en el primer nivel): como raíz se acepta copiando solo sus claves propias, por descriptor (sin invocar ningún
 * getter y sin tocar el prototipo); lo de adentro sigue exigiéndose plano. Lanza TypeError si la raíz tiene `toJSON` (propio o heredado) o un accesor propio: se serializaría o leería distinto
 * de lo que se revisó. Un Map o una clase sin claves propias queda en `{}` y lanza TypeError por forma desconocida.
 */
function raizPlana(v: unknown): unknown {
  if (typeof v !== "object" || v === null || Array.isArray(v) || esPlano(v)) return v;
  if (tieneToJSON(v)) throw new TypeError("Forma desconocida: la raíz tiene `toJSON`.");
  const copia: Record<string, unknown> = {};
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(v))) {
    if (d.get !== undefined || d.set !== undefined) throw new TypeError(`Forma desconocida: la raíz tiene un accesor propio (${k}).`);
    if (d.enumerable) copia[k] = d.value as unknown;
  }
  return copia;
}

/**
 * El control de todo el detector: los 16 nombres, el saldo, las claves que sobran frente a `opciones.esquema` y el barrido de palabras. Devuelve los hallazgos ([] = limpio); lanza TypeError ante
 * una forma desconocida o una fila sin `entradas`, `versiones` o `resultado`, y RangeError pasados los topes.
 */
export function clavesDelPortafolioEn(filaResultadoOCuerpo: unknown, versionesAparte?: unknown, opciones: OpcionesDelDetector = {}): readonly string[] {
  const x = exigirPlano(raizPlana(filaResultadoOCuerpo), "la raíz");
  const h = new Set<string>();
  if (Object.hasOwn(x, "ok")) {
    if (x.ok === false) {
      if (!Array.isArray(x.errores)) throw new TypeError("Forma desconocida: la respuesta con errores no trae `errores`.");
    } else {
      if (x.ok !== true || !esPlano(x.vista)) throw new TypeError("Forma desconocida: la respuesta no trae `vista`.");
      nombresDeLaTecnica(x.vista, Object.hasOwn(x.vista, "practico"), h);
    }
  } else if (Object.hasOwn(x, "resultado")) {
    for (const k of ["entradas", "versiones", "resultado"]) if (!esPlano(x[k])) throw new TypeError(`Forma desconocida: la fila no trae \`${k}\`.`);
    const resultado = x.resultado as Record<string, unknown>;
    if (!esPlano(resultado.tecnica)) throw new TypeError("Forma desconocida: el resultado no trae `tecnica`.");
    nombresDeLaTecnica(resultado.tecnica, resultado.practica != null || Object.hasOwn(resultado.tecnica, "practico"), h);
    nombresDeLasVersiones(x.versiones, h);
    saldoDeLasEntradas(x, h);
  } else if (Object.hasOwn(x, "tecnica") || Object.hasOwn(x, "practica")) {
    if (!esPlano(x.tecnica)) throw new TypeError("Forma desconocida: el resultado no trae `tecnica`.");
    nombresDeLaTecnica(x.tecnica, x.practica != null || Object.hasOwn(x.tecnica, "practico"), h);
    if (versionesAparte !== undefined && versionesAparte !== null) nombresDeLasVersiones(versionesAparte, h);
  } else {
    throw new TypeError("Forma desconocida: ni respuesta (`ok`), ni fila (`resultado`), ni resultado (`tecnica`).");
  }
  if (opciones.esquema !== undefined) for (const ruta of clavesSobrantes(x, opciones.esquema)) h.add(`clave nueva: ${ruta}`);
  for (const t of palabrasProhibidasEn(x)) h.add(t);
  return [...h];
}

export interface OpcionesDelDueno {
  /** OBLIGATORIO: el esquema del DTO del dueño (respuesta o fila). */
  readonly esquema: Esquema;
}

/** El control para la respuesta y la fila del DUEÑO: `clavesDelPortafolioEn` con el esquema obligatorio (sin él no compila y, en ejecución, lanza TypeError). */
export function clavesDelDueno(filaOCuerpo: unknown, opciones: OpcionesDelDueno): readonly string[] {
  const esquema = (opciones as { esquema?: unknown } | undefined)?.esquema;
  if (esquema === undefined || esquema === null) throw new TypeError("clavesDelDueno exige el esquema del DTO del dueño.");
  return clavesDelPortafolioEn(filaOCuerpo, undefined, opciones);
}
