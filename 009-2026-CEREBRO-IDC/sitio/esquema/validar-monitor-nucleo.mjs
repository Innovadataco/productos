// Núcleo del validador de `monitor.json` (esquema `monitor-6`) y del historial del monitor (009): los constructores de estructura (`objeto`, `arreglo`, `lista`...) y la revisión
// de un texto contra una estructura. Texto crudo -> {ok, valor} o {ok:false, codigo}. Solo revisa la FORMA: el texto libre pasa con tope de largo. Se apoya en el
// analizador estricto de la foto (`json-estricto.mjs`): claves duplicadas, controles y profundidad se rechazan igual, y un campo de más es CAMPO.
// Las estructuras y las reglas cruzadas del monitor viven en `validar-monitor.mjs`, que es el módulo público. Portable: sin node:, sin estado de módulo.
import { analizar } from './json-estricto.mjs';
import { esGenerada } from './esquema.mjs';
import { FORMATOS_FECHA } from './fecha-bogota.mjs';
import {
  LISTAS_MONITOR, RANGOS_MONITOR, RE_VERSION_CORTA, RE_CODIGO_PROYECTO, RE_ID_PROYECTO, RE_ID_EVENTO, RE_FASE, RE_SIGUIENTE,
} from './monitor-esquema.mjs';

/** Rechazo interno; las funciones públicas lo convierten en resultado y nunca sale del módulo. */
class Rechazo extends Error {
  constructor(codigo) {
    super(codigo);
    this.codigo = codigo;
  }
}

export const rechazar = (codigo) => {
  throw new Rechazo(codigo);
};

export const rechazo = (codigo) => Object.freeze({ ok: false, codigo });

export const hoja = (k, reglas = {}) => Object.freeze({ k, nulo: false, ...reglas });
/** `previo` mira el nodo crudo (claves y valores tal cual llegaron) antes de revisar los campos. */
export const objeto = (campos, verificar, previo) => Object.freeze({ k: 'objeto', campos: Object.freeze(campos), verificar, previo });
/** Objeto de claves libres tomadas de una lista cerrada (`lista`): una clave fuera de ella es LISTA. */
export const mapa = (lista, item) => Object.freeze({ k: 'mapa', lista, item, nulo: false });
export const arreglo = (item, max, min = 0) => Object.freeze({ k: 'arreglo', item, max, min });
/** Un campo que admite varias formas: `elegir` dice cuál según el nodo (sin mezclar campos de una y otra). */
export const variante = (formas, elegir, reglas = {}) => Object.freeze({ k: 'variante', formas: Object.freeze(formas), elegir, nulo: false, ...reglas });

const CONJUNTOS = new Map(Object.entries(LISTAS_MONITOR).map(([nombre, valores]) => [nombre, new Set(valores)]));
const RE_DECIMAL_1 = /^[0-9]+(\.[0-9])?$/;

const FORMATOS = Object.freeze({ generada: esGenerada, ...FORMATOS_FECHA, version_corta: (v) => RE_VERSION_CORTA.test(v),
  id_proyecto: (v) => RE_ID_PROYECTO.test(v), codigo_proyecto: (v) => RE_CODIGO_PROYECTO.test(v), id_evento: (v) => RE_ID_EVENTO.test(v),
  fase: (v) => RE_FASE.test(v), siguiente: (v) => RE_SIGUIENTE.test(v) });

export const lista = (nombre, nulo = false) => hoja('texto', { lista: nombre, nulo });
export const libre = (max, nulo = false) => hoja('texto', { max, nulo });
/** Texto con un formato cerrado (y, si se da, un tope de largo que se mira ANTES del formato). */
export const formato = (nombre, nulo = false, max = undefined) => hoja('texto', { formato: nombre, nulo, max });
export const entero = (rango, nulo = false) => hoja('entero', { rango, nulo });
export const decimal1 = () => hoja('decimal1', { rango: RANGOS_MONITOR.tokens });

/** Entero por lexema: con punto o exponente es TIPO; con signo o fuera del rango, RANGO. */
function revisarEntero(nodo, descripcion) {
  if (nodo.tipo !== 'numero') rechazar('TIPO');
  if (/[.eE]/.test(nodo.lexema)) rechazar('TIPO');
  if (nodo.lexema.startsWith('-')) rechazar('RANGO');
  const [minimo, maximo] = descripcion.rango;
  const valor = Number(nodo.lexema);
  return valor >= minimo && valor <= maximo ? valor : rechazar('RANGO');
}

/** Texto: de su lista cerrada (LISTA), con su formato (FORMATO) y dentro de su largo (RANGO). */
function revisarTexto(valor, descripcion) {
  if (descripcion.max !== undefined && valor.length > descripcion.max) rechazar('RANGO');
  if (descripcion.lista !== undefined && !CONJUNTOS.get(descripcion.lista).has(valor)) rechazar('LISTA');
  if (descripcion.formato !== undefined && !FORMATOS[descripcion.formato](valor)) rechazar('FORMATO');
  return valor;
}

/** Decimal con a lo sumo un decimal: exponente es TIPO, signo o fuera de rango es RANGO y dos decimales o más es FORMATO. */
function revisarDecimal(nodo, descripcion) {
  if (nodo.tipo !== 'numero' || /[eE]/.test(nodo.lexema)) rechazar('TIPO');
  if (nodo.lexema.startsWith('-')) rechazar('RANGO');
  if (!RE_DECIMAL_1.test(nodo.lexema)) rechazar('FORMATO');
  const valor = Number(nodo.lexema);
  return valor <= descripcion.rango[1] ? valor : rechazar('RANGO');
}

function revisarHoja(nodo, descripcion) {
  if (nodo.tipo === 'nulo') return descripcion.nulo ? null : rechazar('TIPO');
  if (descripcion.k === 'verdadero') return nodo.tipo === 'booleano' && nodo.valor === true ? true : rechazar('TIPO');
  if (descripcion.k === 'entero') return revisarEntero(nodo, descripcion);
  if (descripcion.k === 'decimal1') return revisarDecimal(nodo, descripcion);
  if (descripcion.k === 'texto' && nodo.tipo === 'texto') return revisarTexto(nodo.valor, descripcion);
  if (descripcion.k === 'booleano' && nodo.tipo === 'booleano') return nodo.valor;
  return rechazar('TIPO');
}

function revisarObjeto(nodo, descripcion) {
  if (nodo.tipo !== 'objeto') rechazar('TIPO');
  if (descripcion.previo !== undefined) descripcion.previo(nodo);
  const presentes = new Map(nodo.pares);
  const nombres = Object.keys(descripcion.campos);
  if ([...presentes.keys()].some((clave) => !Object.hasOwn(descripcion.campos, clave))) rechazar('CAMPO');
  if (nombres.some((nombre) => !presentes.has(nombre))) rechazar('CAMPO');
  const salida = {};
  for (const nombre of nombres) salida[nombre] = revisar(presentes.get(nombre), descripcion.campos[nombre]);
  if (descripcion.verificar !== undefined) descripcion.verificar(salida);
  return Object.freeze(salida);
}

function revisarMapa(nodo, descripcion) {
  if (nodo.tipo !== 'objeto') rechazar('TIPO');
  const salida = {};
  for (const [clave, valor] of nodo.pares) {
    if (!CONJUNTOS.get(descripcion.lista).has(clave)) rechazar('LISTA');
    salida[clave] = revisar(valor, descripcion.item);
  }
  return Object.freeze(salida);
}

function revisarArreglo(nodo, descripcion) {
  if (nodo.tipo !== 'arreglo') rechazar('TIPO');
  if (nodo.items.length > descripcion.max || nodo.items.length < descripcion.min) rechazar('RANGO');
  return Object.freeze(nodo.items.map((item) => revisar(item, descripcion.item)));
}

function revisar(nodo, descripcion) {
  if (descripcion.nulo === true && nodo.tipo === 'nulo') return null;
  if (descripcion.k === 'objeto') return revisarObjeto(nodo, descripcion);
  if (descripcion.k === 'arreglo') return revisarArreglo(nodo, descripcion);
  if (descripcion.k === 'mapa') return revisarMapa(nodo, descripcion);
  if (descripcion.k === 'variante') return nodo.tipo === 'objeto' ? revisarObjeto(nodo, descripcion.formas[descripcion.elegir(nodo)]) : rechazar('TIPO');
  return revisarHoja(nodo, descripcion);
}

/** Código de rechazo previo al análisis, o null si la entrada es admisible. */
function revisarEntrada(texto, maximo) {
  if (typeof texto !== 'string') return 'JSON';
  if (texto.length > maximo) return 'TAMANO';
  return new TextEncoder().encode(texto).length > maximo ? 'TAMANO' : null;
}

/** La versión va primero: un archivo de otra versión da ESQUEMA y no CAMPO. */
function revisarVersion(raiz, clave, esperada) {
  if (raiz.tipo !== 'objeto') rechazar('TIPO');
  const par = raiz.pares.find(([k]) => k === clave);
  if (par === undefined) rechazar('CAMPO');
  const valor = clave === 'esquema' ? par[1].valor : par[1].lexema;
  if (par[1].tipo !== (clave === 'esquema' ? 'texto' : 'numero')) rechazar('TIPO');
  if (valor !== esperada) rechazar('ESQUEMA');
}

/**
 * Valida un texto contra una estructura; nunca lanza y el rechazo no lleva ruta, valor ni mensaje.
 * @param {unknown} texto
 * @param {{estructura: object, maximo: number, clave?: string, version?: string}} contra `clave`/`version`: la versión que va primero (`esquema` o `version`)
 * @returns {Readonly<{ok: true, valor: any} | {ok: false, codigo: string}>}
 */
export function validarTexto(texto, { estructura, maximo, clave, version }) {
  try {
    const previo = revisarEntrada(texto, maximo);
    if (previo !== null) return rechazo(previo);
    const analisis = analizar(texto);
    if (!analisis.ok) return rechazo(analisis.codigo);
    if (clave !== undefined) revisarVersion(analisis.nodo, clave, version);
    return Object.freeze({ ok: true, valor: revisar(analisis.nodo, estructura) });
  } catch (error) {
    return rechazo(error instanceof Rechazo ? error.codigo : 'JSON');
  }
}
