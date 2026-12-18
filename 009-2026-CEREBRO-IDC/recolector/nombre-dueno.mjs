/**
 * El nombre del dueno no sale en lo servido: se cambia por «Direccion» (o «DIRECCION» si la palabra viene toda en
 * mayusculas, para que la consola siga reconociendo `· DECIDE <PALABRA>`). El literal lo da el operador con
 * `--nombre-dueno` (fuera del repo, que es publico).
 *
 * Modulo puro: sin disco, sin red, sin reloj; solo importa `cortar` de `texto.mjs` y las listas cerradas de los dos
 * esquemas de `sitio/esquema/` (ninguno importa nada: sin ciclos).
 * El literal es un dato externo: se busca como TEXTO (`includes`, `endsWith`) y nunca arma una expresion regular
 * (las que hay aqui son fijas). Costo lineal en el largo del texto.
 *
 * Cubre: mayusculas, tildes, formas Unicode, ancho completo, negrita matematica, cero-ancho, guion suave, bidi,
 * selectores de variacion, marcas combinantes (zalgo), rellenos Hangul (U+115F, U+1160, U+3164, U+FFA0) y el resto de los
 * `Default_Ignorable_Code_Point`; la palabra entera que lleva el nombre se sustituye (diminutivos, pegada a otra).
 *
 * Limites declarados (BAJOS, no se cubren): Braille en blanco y simbolos `So`, controles `Cc` (parten la palabra:
 * no se pegan lineas), letras rodeadas, cuadradas o entre parentesis; nombre partido por espacio, guion o punto; leet
 * (`Zeltr1on`); homoglifos de otro alfabeto; `ß` frente a `ss` y `ς` frente a `σ` (el pliegue no los une); un apellido (el
 * literal es UNA palabra); el nombre repartido entre dos campos o entre una clave y un valor (las claves no se limpian).
 * Fragmento final: una palabra final que termina en un prefijo del nombre solo cambia si el texto acaba EXACTAMENTE en
 * «…» (todo recorte del recolector pasa por `cortar` y la deja); sin «…» no se toca. Si el reemplazo o el literal chocan
 * con una lista cerrada, `chocaConListas` rechaza el literal (CONFIG) y, si aun asi ocurriera, el validador rechaza y la
 * entrega falla cerrada, sin fuga.
 */
import { cortar } from './texto.mjs';
import { LISTAS } from '../sitio/esquema/esquema.mjs';
import { LISTAS_MONITOR } from '../sitio/esquema/monitor-esquema.mjs';

export const REEMPLAZO = 'Direcci\u00f3n';
export const REEMPLAZO_MAYUS = 'DIRECCI\u00d3N';
export const AVISO_SIN_NOMBRE = 'aviso: sin --nombre-dueno: el nombre del due\u00f1o no se limpia';
/** Niveles de objeto o arreglo que `limpiarTodo` recorre; mas hondo (o un ciclo) es entrada hostil y falla. */
export const PROFUNDIDAD_MAX = 32;

const LARGO_MIN = 4;
const LARGO_MAX = 64;
const LETRAS_MIN = 4;
const PREFIJO_MIN = 3;
const ELIPSIS = '\u2026';
const REEMPLAZO_PLEGADO = 'direccion';

const UNA_PALABRA = /^[\p{L}\p{M}]+$/u;
const UNA_LETRA = /\p{L}/gu;
const SOLO_LETRAS = /^\p{L}+$/u;
const PALABRA = /[\p{L}\p{N}\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]+/gu;
// Los rellenos Hangul son letras (Lo) pero no cuentan para decidir las mayusculas.
const NO_LETRA = /[^\p{L}]|\p{Default_Ignorable_Code_Point}/gu;
const MAYUSCULAS = /^\p{Lu}{2,}$/u;
const MARCAS_Y_FORMATO = /[\p{M}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const IGNORABLE = /\p{Default_Ignorable_Code_Point}/u;
const SOLO_ESPACIOS = /^\s*$/u;

/**
 * Fuera marcas, formato e ignorables (cero-ancho, guion suave, rellenos Hangul) ANTES de NFKC: con marcas combinantes
 * desordenadas el reordenado canonico de ICU es cuadratico, y asi nunca las ve. Luego NFKC, minusculas, NFD y, de nuevo,
 * fuera las marcas (las tildes que NFD separa). El resultado es el de normalizar primero y quitar despues.
 */
const plegar = (texto) => texto.replace(MARCAS_Y_FORMATO, '').normalize('NFKC').toLowerCase().normalize('NFD').replace(MARCAS_Y_FORMATO, '');

/** El pliegue del literal, o null si no es un nombre que se pueda limpiar sin crearlo ni dejar fugas. */
function plegarNombre(literal) {
  if (typeof literal !== 'string'
    || literal.length < LARGO_MIN || literal.length > LARGO_MAX
    || literal.normalize('NFC') !== literal
    || !UNA_PALABRA.test(literal)
    || IGNORABLE.test(literal)
    || (literal.match(UNA_LETRA) ?? []).length < LETRAS_MIN) return null;
  const plegado = plegar(literal);
  if (plegado.length < LETRAS_MIN || !SOLO_LETRAS.test(plegado)) return null;
  // El reemplazo no puede crear el nombre ni su comienzo: si «direccion» llevara un prefijo de 3 letras, limpiar no seria idempotente.
  if (REEMPLAZO_PLEGADO.includes(plegado.slice(0, PREFIJO_MIN))) return null;
  return plegado;
}

/**
 * @param {unknown} literal
 * @returns {boolean} una sola palabra de 4 a 64 unidades UTF-16, ya en NFC, solo letras y marcas (sin cifras, signos,
 *   espacios, cero-ancho, uso privado ni U+FFFD), con al menos 4 letras, y tal que ningun prefijo de 3 letras o mas del
 *   nombre plegado este dentro de «direccion» (el reemplazo nunca crea el nombre)
 */
export function nombreDuenoValido(literal) {
  return plegarNombre(literal) !== null;
}

/** Todas las letras en mayuscula y al menos 2: DIRECCION; si no, Direccion. */
const reemplazoDe = (palabra) => (MAYUSCULAS.test(palabra.replace(NO_LETRA, '')) ? REEMPLAZO_MAYUS : REEMPLAZO);

/** Pares [inicio, fin) de las palabras del texto, en orden. */
function palabrasDe(texto) {
  const pares = [];
  for (const m of texto.matchAll(PALABRA)) pares.push([m.index, m.index + m[0].length]);
  return pares;
}

/** Solo un texto que acaba exactamente en «…» pudo ser recortado por el recolector (`cortar` la deja siempre). */
const colaEsFinal = (cola) => cola === ELIPSIS;

/** El pliegue acaba en un prefijo PROPIO del nombre de 3 letras o mas (un corte previo dejo «Zeltr»). */
function terminaEnPrefijo(plegada, nombre) {
  for (let k = nombre.length - 1; k >= PREFIJO_MIN; k -= 1) if (plegada.endsWith(nombre.slice(0, k))) return true;
  return false;
}

/** Pasos 1 y 2: cada palabra que lleva el nombre se sustituye entera; tambien la ultima si es un fragmento (el texto acaba exactamente en «…»). */
function sustituir(texto, nombre) {
  const pares = palabrasDe(texto);
  const ultima = pares.length - 1;
  const partes = [];
  let desde = 0;
  pares.forEach(([inicio, fin], i) => {
    const palabra = texto.slice(inicio, fin);
    const plegada = plegar(palabra);
    const lleva = plegada.includes(nombre)
      || (i === ultima && colaEsFinal(texto.slice(fin)) && terminaEnPrefijo(plegada, nombre));
    if (!lleva) return;
    partes.push(texto.slice(desde, inicio), reemplazoDe(palabra));
    desde = fin;
  });
  return desde === 0 && partes.length === 0 ? texto : partes.join('') + texto.slice(desde);
}

/**
 * Paso 3, tras `cortar`: quita del final las palabras que son un prefijo del nombre, mientras solo las separe el espacio
 * (la cadena se corta con cualquier otro signo). Siempre deja «…» al final. Lineal: cada hueco se mira una vez.
 *
 * Existe por IDEMPOTENCIA y por el TOPE, no como defensa contra una fuga: la limpieza se aplica mas de una vez al mismo
 * dato (compuerta-monitor, `normalizar`, `leerDia`), y un corte por tope puede dejar «Zeltr…», que la pasada siguiente
 * sustituiria y alargaria; quitarlo aqui deja el texto estable y dentro del tope. A cambio elimina una palabra final
 * ORDINARIA cuando es un prefijo del nombre (p. ej. «mar» con «Marcelo»): falso positivo declarado.
 */
function quitarFragmentosFinales(texto, nombre) {
  const pares = palabrasDe(texto);
  let i = pares.length - 1;
  let corte = -1;
  let seguido = i >= 0 && colaEsFinal(texto.slice(pares[i][1]));
  while (seguido && terminaEnPrefijo(plegar(texto.slice(pares[i][0], pares[i][1])), nombre)) {
    corte = pares[i][0];
    i -= 1;
    seguido = i >= 0 && SOLO_ESPACIOS.test(texto.slice(pares[i][1], corte));
  }
  return corte < 0 ? texto : texto.slice(0, corte).trimEnd() + ELIPSIS;
}

function limpiarTexto(texto, nombre, tope) {
  const limpio = sustituir(texto, nombre);
  if (limpio === texto) return texto;
  if (!Number.isInteger(tope) || tope < 1 || limpio.length <= tope) return limpio;
  return quitarFragmentosFinales(cortar(limpio, tope), nombre);
}

/**
 * @param {unknown} literal el valor de `--nombre-dueno`
 * @returns {Readonly<{limpiar: (texto: unknown, tope?: number) => unknown}>|null} `null` si no hay literal o es
 *   invalido. `limpiar` devuelve tal cual lo que no es texto y el texto sin el nombre; si el resultado pasa `tope`
 *   lo corta (con «…») y quita el prefijo del nombre que el corte deje al final. Idempotente.
 */
export function crearLimpiaNombre(literal) {
  const nombre = plegarNombre(literal);
  if (nombre === null) return null;
  const limpiar = (texto, tope) => (typeof texto === 'string' ? limpiarTexto(texto, nombre, tope) : texto);
  return Object.freeze({ limpiar });
}

const esPlano = (v) => {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

function recorrer(valor, limpia, topeDe, clave, nivel) {
  if (typeof valor === 'string') return limpia.limpiar(valor, typeof topeDe === 'function' ? topeDe(clave) : undefined);
  if (valor === null || typeof valor !== 'object') return valor;
  if (nivel >= PROFUNDIDAD_MAX) throw new RangeError('limpiarTodo: entrada demasiado honda');
  if (Array.isArray(valor)) return Object.freeze(Array.from(valor, (v) => recorrer(v, limpia, topeDe, clave, nivel + 1)));
  if (!esPlano(valor)) throw new TypeError('limpiarTodo: solo objetos planos y arreglos');
  return Object.freeze(Object.fromEntries(Object.keys(valor).map((k) => [k, recorrer(valor[k], limpia, topeDe, k, nivel + 1)])));
}

/**
 * @param {unknown} valor dato JSON (objetos planos, arreglos, textos, numeros, booleanos, null)
 * @param {{limpiar: Function}|null|undefined} limpia el objeto de `crearLimpiaNombre`; null o undefined = el MISMO `valor`, sin copiar
 * @param {((clave: string) => number|undefined)|undefined} topeDe tope por la clave de la propiedad que contiene el texto
 *   (la de la propiedad del arreglo para sus elementos; cadena vacia en la raiz); undefined = sin tope
 * @returns {unknown} copia nueva y congelada con TODOS los textos limpios; no muta ni visita las claves. Lanza
 *   `RangeError` pasados `PROFUNDIDAD_MAX` niveles (o en un ciclo) y `TypeError` ante un objeto no plano (Map, Date,
 *   clases): falla cerrada, no se deja pasar un texto sin mirar.
 */
export function limpiarTodo(valor, limpia, topeDe) {
  if (limpia === null || limpia === undefined) return valor;
  return recorrer(valor, limpia, topeDe, '', 0);
}

/** Todos los valores de las listas cerradas de la foto y del monitor (los textos que un validador compara por igualdad). */
const VALORES_CERRADOS = Object.freeze([...Object.values(LISTAS), ...Object.values(LISTAS_MONITOR)].flat().filter((v) => typeof v === 'string'));

/**
 * Autoprueba del literal: si limpiarlo cambiaria algun valor de una lista cerrada (el literal es parte de uno de ellos),
 * el validador rechazaria la foto o el monitor en cada corrida. `leerConfig` lo trata como un literal invalido (CONFIG).
 * @param {unknown} literal el valor de `--nombre-dueno`
 * @returns {boolean} `true` si `limpiar(v) !== v` para algun valor de `LISTAS` o `LISTAS_MONITOR`; `false` si no choca o
 *   si el literal no es valido (eso lo decide `nombreDuenoValido`)
 */
export function chocaConListas(literal) {
  const limpia = crearLimpiaNombre(literal);
  return limpia !== null && VALORES_CERRADOS.some((valor) => limpia.limpiar(valor) !== valor);
}
