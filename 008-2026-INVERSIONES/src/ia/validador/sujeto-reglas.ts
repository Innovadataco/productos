/**
 * REGLAS: el CÓDIGO escribe de quién es cada dato (validador-v6). El modelo cita solo el dato; el código antepone a la frase, con el
 * nombre que sale del campo especie del dato (su cadena de sujetos), nunca el que el modelo haya puesto:
 * - un dato de una especie: «De la especie FICTICIA-A, …»;
 * - un dato de una regla de una especie que tiene VARIAS reglas en el paquete (validador-v8 a v10, H1): la regla se nombra por su propio dato (`nombre-regla.ts`), no por su
 *   posición en el paquete (que cambia con la prioridad y no es la numeración de /plan): «De la regla del nivel $ 30.866 de la especie FICTICIA-A, …» (el nivel como lo pinta /plan, `precio`; v10: si la frase cita el nivel de su regla, el prefijo no lleva cifra, «De la regla de la especie FICTICIA-A, el nivel de la regla es $ 2.714.»:
 *   una sola forma de la cifra en la frase); con el mismo nivel, además el plazo; sin nivel ni plazo que la distingan, «De una de las reglas de la especie FICTICIA-A, …» (nunca un número inventado);
 * - un dato de una regla de portafolio: «Del portafolio, …» (o «De la regla con plazo hasta el … del portafolio, …» si hay varias).
 * El prefijo va APARTE del texto del modelo (`FraseLeida.sujeto`): los controles de lengua (vocabulario, cifras en palabras, causa…) y el cotejo
 * de cifras miran lo que escribió el modelo; el largo, la palabra repetida y las frases iguales miran el texto final. Por eso el nivel (y el plazo) con
 * dígitos del código no chocan con RENDER_CIFRA ni con CIFRA_EN_PALABRAS. Cuenta como citado el nombre del prefijo.
 *
 * Lo que el modelo escribe del nombre (decisión documentada):
 * - « de la especie {nombre}» (la forma del prompt v4) se ACEPTA sin duplicar el nombre solo si es el de la raíz del dato: el código quita esas palabras y la
 *   cita del texto y pone el sujeto del dato. Con el nombre de otra especie (o en un dato de portafolio) se RECHAZA: ETIQUETA.SUJETO_AJENO (validador-v7);
 * - cualquier otra cita de un nombre (al comienzo, en el lugar del dato, suelta) se RECHAZA: ETIQUETA.NOMBRE_ESCRITO.
 * SIN_SUJETO no se dispara en REGLAS (el sujeto lo escribe el código, no puede faltar). validador-v7: el modelo no agrega un segundo sujeto («especie», «portafolio» o
 * «regla» fuera de una etiqueta del catálogo, o un inciso antes de la primera cita), no empieza por algo que no sea una letra o una cita, y no cita solo el ancla.
 *
 * Las frases que escribe el CÓDIGO (los obligatorios que el modelo no cita y la plantilla sin IA) llevan el mismo sujeto y no pasan por lo del nombre:
 * el código sí puede citar un nombre, y en un paquete cuyo nombre obligatorio no tiene un dato obligatorio lo escribe en una frase propia
 * («Nombre de la especie X»), que no necesita un dato (`soloNombres`).
 *
 * Una frase habla de una sola especie y de una sola regla: datos de dos especies (o de una especie y del portafolio) rechazan con
 * ETIQUETA.ESPECIE_MEZCLADA; datos de dos reglas de la misma especie (o de una regla y de la especie, si ella tiene varias) rechazan con
 * ETIQUETA.REGLA_MEZCLADA (el nivel de la regla 2 con la distancia de la regla 1). Los datos de una misma regla sí van juntos.
 */
import { CATALOGO, CLAVE_ANCLA_REGLA } from "../catalogo";
import type { Hecho, IdHecho, PaqueteHechos } from "../contrato";
import { esNombre, hechosPorId, type HechosPorId } from "./hechos";
import type { FraseLeida } from "./leer";
import { nombreDeRegla } from "./nombre-regla";
import { plegarTildes } from "./patron";
import { citasDe } from "./texto";

export const PATRON_NOMBRE_ESCRITO = "ETIQUETA.NOMBRE_ESCRITO";
export const PATRON_REGLA_MEZCLADA = "ETIQUETA.REGLA_MEZCLADA";
export const PATRON_ESPECIE_MEZCLADA = "ETIQUETA.ESPECIE_MEZCLADA";
/** validador-v7: «de la especie {nombre}» con el nombre de otra especie (o en un dato de portafolio). */
export const PATRON_SUJETO_AJENO = "ETIQUETA.SUJETO_AJENO";
/** validador-v7: el modelo escribió «especie», «portafolio» o «regla» fuera de una etiqueta del catálogo (un segundo sujeto). */
export const PATRON_SUJETO_ESCRITO = "ETIQUETA.SUJETO_ESCRITO";
/** validador-v7: un inciso antes de la primera cita («Además, …»): sería un segundo sujeto detrás del del código. */
export const PATRON_INCISO_INICIAL = "ETIQUETA.INCISO_INICIAL";
/** validador-v7: una frase del modelo cuyo único dato es el ancla de la regla (REGLA_DEL_PLAN). */
export const PATRON_ANCLA_COMO_DATO = "ETIQUETA.ANCLA_COMO_DATO";
/** validador-v7: el texto del modelo no empieza por una letra ni por una cita (p. ej. «, el nivel…»). */
export const PATRON_INICIO = "FORMATO.INICIO";

/** Lo que el código pone al comienzo de una frase de REGLAS. */
export interface SujetoDelCodigo {
  /** «De la especie FICTICIA-A, »: ya con el nombre, listo para anteponer; vacío si la frase no cita ningún dato. */
  readonly prefijo: string;
  /** El id del nombre de la especie que el prefijo dice (cuenta como citado), o null (portafolio o sin dato). */
  readonly nombre: IdHecho | null;
  /** Los patrones de ETIQUETA_NO_COINCIDE que el sujeto encontró (nombre escrito, especie o regla mezcladas). */
  readonly patrones: readonly string[];
  /** validador-v7: los patrones de FORMATO que encontró (el texto del modelo no empieza por una letra ni por una cita). */
  readonly formato?: readonly string[];
  /**
   * validador-v8: de qué especie y de qué regla es el sujeto (ids, no texto): dos reglas que el nombre no distingue («De una de las reglas…») tienen el mismo
   * prefijo pero distinto grupo, y la plantilla no junta sus datos en una frase.
   */
  readonly grupo?: string;
  /** Una frase del código que solo cita un nombre de especie (un obligatorio sin dato): no exige un dato. */
  readonly soloNombres: boolean;
}

/**
 * « de la especie {Hnn}» dentro de una frase: la forma de v4, de la que el código quita las palabras y la cita si es el nombre de la raíz del dato.
 * Un solo espacio literal antes y entre palabras (lo que exige la forma) y sin la bandera i: así la regex es lineal (nada de `\s+` que se
 * pruebe desde cada espacio de una tirada) y no acepta NBSP, U+2028, U+FEFF, U+3000 ni «ſ», que `\s` y la bandera i con u sí aceptan.
 */
const DE_LA_ESPECIE_Y_NOMBRE = / [Dd]e la especie \{(H[0-9]{2})\}/gu;
const PORTAFOLIO = "PORTAFOLIO";
const CLAVE_NIVEL_REGLA = "REGLA_NIVEL";
const REGLAS_DE_LA_ESPECIE = "ESPECIE";
/**
 * Las palabras que serían un segundo sujeto, sobre el texto en minúsculas y SIN tildes (validador-v8: «espécie» y «ACCIÓN» también): las tres del sujeto del código y los
 * sustantivos del vocabulario de REGLAS que nombran de quién es un dato («acción» y «plan»; «nombre», «dato» y «cifra» no son un sujeto).
 */
const PALABRA_DE_SUJETO = /(?<![\p{L}\p{N}])(?:especies?|portafolios?|reglas?|accion(?:es)?|plan(?:es)?)(?![\p{L}\p{N}])/u;
const INICIO_VALIDO = /^[\p{L}{]/u;

/** Las etiquetas del catálogo de REGLAS, en minúsculas, sin tildes y las más largas primero: lo único donde «regla» y «especie» pueden escribirse. */
const ETIQUETAS_DE_REGLAS: readonly string[] = Object.freeze(
  [...new Set(Object.values(CATALOGO.REGLAS).map((e) => plegarTildes(e.etiqueta.toLocaleLowerCase("es-CO"))))].sort((a, b) => b.length - a.length),
);

/** ¿Escribió el modelo «especie», «portafolio» o «regla» fuera de una etiqueta del catálogo? (un segundo sujeto) */
function escribeOtroSujeto(texto: string): boolean {
  const sinEtiquetas = ETIQUETAS_DE_REGLAS.reduce((resto, etiqueta) => resto.split(etiqueta).join(" "), plegarTildes(texto.toLocaleLowerCase("es-CO")));
  return PALABRA_DE_SUJETO.test(sinEtiquetas);
}

/** ¿Hay una coma antes de la primera cita (un inciso inicial)? */
const tieneIncisoInicial = (texto: string): boolean => {
  const cita = texto.indexOf("{");
  return (cita === -1 ? texto : texto.slice(0, cita)).includes(",");
};

/**
 * El texto sin « de la especie {nombre}» cuando la cita es el nombre de `raiz` (la especie del dato). Otro nombre NO se quita (se rechaza:
 * `ajeno`); una cita que no es un nombre se deja para que la rechace ESPECIE_NO_ES_NOMBRE.
 */
function sinNombreDeLaEspecie(texto: string, porId: HechosPorId, raiz: IdHecho | null): { readonly texto: string; readonly ajeno: boolean } {
  let ajeno = false;
  const sin = texto.replace(DE_LA_ESPECIE_Y_NOMBRE, (todo, id: string) => {
    if (!esNombre(porId.get(id))) return todo;
    if (id === raiz) return "";
    ajeno = true;
    return todo;
  });
  return { texto: sin, ajeno };
}

interface Lugar {
  /** El id del nombre de la especie del dato, o null (el portafolio). */
  readonly raiz: IdHecho | null;
  /** El id del ancla de la regla del dato, o null (un dato de la especie que no es de una regla). */
  readonly regla: IdHecho | null;
}

/** De qué especie y de qué regla es el dato, por su sujeto (el nombre, o el ancla y, por ella, el nombre). */
function lugarDe(dato: Hecho, porId: HechosPorId): Lugar {
  const sujeto = dato.sujeto === undefined ? undefined : porId.get(dato.sujeto);
  if (sujeto === undefined) return { raiz: null, regla: null };
  if (sujeto.clave === CLAVE_ANCLA_REGLA) return { raiz: esNombre(porId.get(sujeto.sujeto ?? "")) ? (sujeto.sujeto as IdHecho) : null, regla: sujeto.id };
  return { raiz: esNombre(sujeto) ? sujeto.id : null, regla: null };
}

/** Los ids de las anclas (una por regla) de la especie, o de las reglas de portafolio si `raiz` es null, en el orden del paquete. */
const reglasDe = (paquete: PaqueteHechos, raiz: IdHecho | null): readonly string[] =>
  paquete.hechos.filter((h) => h.clave === CLAVE_ANCLA_REGLA && (h.sujeto ?? null) === raiz).map((h) => h.id);

/** La regla que hay que decir en voz alta: la del dato si su especie (o el portafolio) tiene varias; null si basta con la especie. */
const reglaADecir = (paquete: PaqueteHechos, lugar: Lugar): IdHecho | null =>
  lugar.regla !== null && reglasDe(paquete, lugar.raiz).length > 1 ? lugar.regla : null;

/**
 * El sujeto que el código le escribe a esos datos (de una frase): su prefijo, el nombre que cita y los patrones de mezcla. Sin datos, null.
 * Con datos de más de una especie o regla el prefijo es el del primero y los patrones lo dicen (la frase se rechaza).
 */
export function sujetoDeDatos(paquete: PaqueteHechos, datos: readonly Hecho[]): SujetoDelCodigo | null {
  const primero = datos[0];
  if (primero === undefined) return null;
  const porId = hechosPorId(paquete);
  const lugares = datos.map((d) => lugarDe(d, porId));
  const raices = new Set(lugares.map((l) => l.raiz ?? PORTAFOLIO));
  const reglas = new Set(lugares.map((l) => reglaADecir(paquete, l) ?? REGLAS_DE_LA_ESPECIE));
  const patrones = raices.size > 1 ? [PATRON_ESPECIE_MEZCLADA] : reglas.size > 1 ? [PATRON_REGLA_MEZCLADA] : [];
  const { raiz } = lugarDe(primero, porId);
  const regla = reglaADecir(paquete, lugarDe(primero, porId));
  const nombre = raiz === null ? null : (porId.get(raiz) as Hecho).presentacion;
  const anclas = reglasDe(paquete, raiz);
  // validador-v10: si la frase cita el nivel de su regla, el prefijo no lleva cifra (la cifra citada ya la identifica); si no, lleva el nivel como lo pinta /plan.
  const citaNivel = regla !== null && datos.some((d) => d.clave === CLAVE_NIVEL_REGLA && d.sujeto === regla);
  const delaRegla = regla === null ? null : nombreDeRegla(paquete, anclas, regla, citaNivel);
  const cual = delaRegla === null ? "una de las reglas" : delaRegla === "" ? "la regla" : `la regla ${delaRegla}`;
  const quien = raiz === null ? (regla === null ? "Del portafolio" : `De ${cual} del portafolio`) : regla === null ? `De la especie ${nombre}` : `De ${cual} de la especie ${nombre}`;
  return Object.freeze({ prefijo: `${quien}, `, nombre: raiz, patrones: Object.freeze(patrones), formato: Object.freeze([]), grupo: `${raiz ?? PORTAFOLIO}|${regla ?? REGLAS_DE_LA_ESPECIE}`, soloNombres: false });
}

/**
 * La frase de REGLAS con el sujeto del código: sin «de la especie {nombre}» (forma de v4), sus hechos citados (sin el nombre quitado), y
 * el sujeto de sus datos. Un nombre que sigue citado (no era «de la especie {nombre}») lo marca NOMBRE_ESCRITO. Una frase sin datos no lleva prefijo.
 * Si la escribió el código (`delCodigo`), no se le quita ni se le marca nada del nombre: lo cita a propósito.
 */
export function conSujetoDelCodigo(paquete: PaqueteHechos, frase: FraseLeida, delCodigo = false): FraseLeida {
  const porId = hechosPorId(paquete);
  // Los datos que cita el texto ORIGINAL del modelo: de ellos sale la raíz (la especie) cuyo nombre se acepta en «de la especie {nombre}».
  const originales = frase.hechos.flatMap((id) => porId.get(id) ?? []).filter((h) => !esNombre(h));
  const raizOriginal = originales[0] === undefined ? null : lugarDe(originales[0], porId).raiz;
  const quitado = delCodigo ? { texto: frase.texto, ajeno: false } : sinNombreDeLaEspecie(frase.texto, porId, raizOriginal);
  const texto = quitado.texto;
  const hechos = texto === frase.texto ? frase.hechos : [...new Set(citasDe(texto).map((c) => c.id))];
  const citados = hechos.flatMap((id) => porId.get(id) ?? []);
  // El ancla cuenta como dato aquí: el prompt manda no citarla, pero si una frase la cita (el modelo, o el código en un paquete que la marca obligatoria) no queda sin sujeto.
  const datos = citados.filter((h) => !esNombre(h));
  const del = sujetoDeDatos(paquete, datos);
  const conNombre = citados.some((h) => esNombre(h));
  const delModelo = !delCodigo;
  const soloAncla = datos.length > 0 && datos.every((h) => h.clave === CLAVE_ANCLA_REGLA);
  const patrones = [
    ...(conNombre && delModelo ? [PATRON_NOMBRE_ESCRITO] : []),
    ...(quitado.ajeno ? [PATRON_SUJETO_AJENO] : []),
    ...(delModelo && escribeOtroSujeto(texto) ? [PATRON_SUJETO_ESCRITO] : []),
    ...(delModelo && tieneIncisoInicial(frase.texto) ? [PATRON_INCISO_INICIAL] : []),
    ...(delModelo && soloAncla ? [PATRON_ANCLA_COMO_DATO] : []),
    ...(del?.patrones ?? []),
  ];
  const formato = delModelo && texto !== "" && !INICIO_VALIDO.test(texto) ? [PATRON_INICIO] : [];
  const sujeto: SujetoDelCodigo = Object.freeze({
    prefijo: del?.prefijo ?? "", nombre: del?.nombre ?? null, patrones: Object.freeze([...new Set(patrones)]), formato: Object.freeze(formato),
    soloNombres: delCodigo && datos.length === 0 && conNombre,
  });
  // `original`: lo que escribió el modelo, para revisar sus caracteres y espacios antes de quitar nada (`analizarFrase`).
  return Object.freeze({ texto, hechos: Object.freeze([...hechos]), sujeto, ...(delModelo ? { original: frase.texto } : {}) });
}

/** La frase final: el sujeto del código y el cuerpo ya renderizado, con su primera letra en minúscula (salvo una sigla). */
export function conSujetoPuesto(sujeto: SujetoDelCodigo | undefined, cuerpo: string): string {
  if (sujeto === undefined || sujeto.prefijo === "") return cuerpo;
  return `${sujeto.prefijo}${cuerpo.replace(/^(\p{Lu})(?!\p{Lu})/u, (letra) => letra.toLocaleLowerCase("es-CO"))}`;
}
