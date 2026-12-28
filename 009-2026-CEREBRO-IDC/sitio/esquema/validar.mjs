// Validador de la foto `cerebro-2` de Cerebro IDC (009): texto crudo -> {ok, foto} o {ok:false, codigo}.
// Solo revisa la FORMA: el texto libre pasa tal cual, con tope de largo. Orden: entrada, tamaño (1 MiB),
// sintaxis, esquema, campos (TIPO, LISTA, FORMATO, RANGO) y condición de cada evento, y al final la coherencia. Al cargarse comprueba su propio
// esquema. Portable: sin node:, sin estado de módulo.
import { analizar } from './json-estricto.mjs';
import { esHerramientaPublica, esNumeroPublico, NOMBRES_ROL } from './herramientas.mjs';
import {
  ESQUEMA_VERSION, LISTAS, RANGOS, EVENTOS_MAX, CONDICIONAL, TEXTOS_EVENTO, TOPES, TAMANO_MAX_BYTES,
  esHora, esGenerada, esFechaBandeja,
} from './esquema.mjs';

/** Códigos de rechazo del contrato. */
export const CODIGOS = Object.freeze([
  'TAMANO', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO',
  'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION', 'COHERENCIA',
]);


/** Rechazo interno; `validarFoto` lo convierte en resultado y nunca sale del módulo. */
class Rechazo extends Error {
  constructor(codigo) {
    super(codigo);
    this.codigo = codigo;
  }
}

const rechazar = (codigo) => {
  throw new Rechazo(codigo);
};

const rechazo = (codigo) => Object.freeze({ ok: false, codigo });

// Descripción de la estructura de §4.2: hojas (texto, entero, booleano), objetos y arreglos.
// Una hoja puede llevar `nulo`, `lista` (nombre en LISTAS), `formato`, `rango` (nombre en RANGOS) o `max`
// (largo máximo de un texto libre).
const hoja = (k, reglas = {}) => Object.freeze({ k, nulo: false, ...reglas });
const objeto = (campos, verificar) => Object.freeze({ k: 'objeto', campos: Object.freeze(campos), verificar });
const arreglo = (item, max) => Object.freeze({ k: 'arreglo', item, max });

const CONJUNTOS = new Map(Object.entries(LISTAS).map(([nombre, valores]) => [nombre, new Set(valores)]));
const FORMATOS = Object.freeze({ hora: esHora, generada: esGenerada, fecha_bandeja: esFechaBandeja });

/** Esquema condicional (§4.2): `de`, `para`, `repo`, `producto` y `cantidad` según el `tipo`. */
function revisarCondicion(evento) {
  const regla = CONDICIONAL[evento.tipo];
  for (const campo of ['de', 'para', 'repo', 'producto']) {
    const valor = evento[campo];
    const admitido = valor === null ? regla[campo].nulo : admite(regla[campo], valor);
    if (!admitido) rechazar('CONDICION');
  }
  if ((evento.cantidad === null) !== regla.cantidad.nulo) rechazar('CONDICION');
  revisarTextos(evento, TEXTOS_EVENTO[evento.tipo]);
}

/** Un valor no nulo cumple su regla: de la lista, o cualquier texto si es libre (y no vacío). */
const admite = (regla, valor) => regla.valores.includes(valor);

/** `texto` y `detalle` según el tipo: `no`, `opcional` o `requerido`; `detalle` solo viene con `texto`. */
function revisarTextos(evento, modo) {
  const { texto } = evento;
  for (const campo of CAMPOS_TEXTO) {
    const valor = evento[campo];
    const regla = modo[campo] ?? 'no';
    if (regla === 'no' && valor !== null) rechazar('CONDICION');
    if (regla === 'requerido' && valor === null) rechazar('CONDICION');
  }
  if (modo.patron !== undefined && !modo.patron.test(texto)) rechazar('CONDICION');
  const { herramienta, objetivo, para_nombre: nombre } = evento;
  if (herramienta !== null && !esHerramientaPublica(herramienta)) rechazar('CONDICION');
  if (objetivo !== null && !esNumeroPublico(objetivo)) rechazar('CONDICION');
  if (nombre !== null && !NOMBRES_ROL.includes(nombre)) rechazar('CONDICION');
}

const CAMPOS_TEXTO = Object.freeze(['texto', 'detalle', 'herramienta', 'objetivo', 'para_nombre']);

const rolDe = (nulo) => hoja('texto', { nulo, lista: 'rol' });
const textoLibre = (max, nulo = false) => hoja('texto', { nulo, max });
/** Un campo que ya no lleva texto de sesion (se sirve sin login): solo `null`; un texto es CONDICION. */
const soloNulo = (max) => hoja('texto', { nulo: true, max, soloNulo: true });

const CABECERA = objeto({
  estado_general: hoja('texto', { lista: 'estado_general' }),
  bandeja_abiertos: hoja('entero', { rango: 'bandeja_abiertos' }),
  odin_sincronizado: hoja('booleano'),
  odin_pendientes: hoja('texto', { lista: 'tramo_pendientes' }),
  odin_ultima_sync: hoja('texto', { nulo: true, formato: 'hora' }),
});
/** Una integración: su estado (USADA si hubo una llamada en los últimos 5 min) y la última llamada. */
const integracion = (extra) => objeto({
  ...extra,
  estado: hoja('texto', { lista: 'estado_integracion' }),
  ultima_hora: hoja('texto', { nulo: true, formato: 'hora' }),
  ultima_texto: soloNulo(TOPES.titulo),
});

const NODOS = objeto({
  ...Object.fromEntries([...LISTAS.rol, ...LISTAS.tarea].map((rol) => [rol, objeto({
    estado: hoja('texto', { lista: 'estado_rol' }),
    ultima_hora: hoja('texto', { nulo: true, formato: 'hora' }),
    ultima_texto: soloNulo(TOPES.titulo),
    rol_deducido: hoja('booleano'),
  })])),
  github: integracion({ commits_hoy: hoja('entero', { rango: 'commits_hoy' }) }),
  google_mcp: integracion({}),
  vps: integracion({}),
  cloudflare: integracion({}),
  telegram: integracion({}),
  produccion: objeto({
    estado: hoja('texto', { lista: 'estado_produccion' }),
    arriba: hoja('entero', { rango: 'arriba' }),
    total: hoja('entero', { rango: 'total' }),
  }),
});
const EVENTO = objeto({
  hora: hoja('texto', { formato: 'hora' }),
  tipo: hoja('texto', { lista: 'tipo_evento' }),
  de: hoja('texto', { nulo: true, lista: 'nodo' }),
  para: hoja('texto', { nulo: true, lista: 'nodo' }),
  repo: hoja('texto', { nulo: true, lista: 'repo' }),
  producto: hoja('texto', { nulo: true, lista: 'producto' }),
  cantidad: hoja('entero', { nulo: true, rango: 'cantidad' }),
  texto: textoLibre(TOPES.titulo, true),
  detalle: textoLibre(TOPES.texto, true),
  herramienta: textoLibre(TOPES.nombre, true),
  objetivo: textoLibre(TOPES.titulo, true),
  para_nombre: textoLibre(TOPES.nombre, true),
}, revisarCondicion);
const ITEM_BANDEJA = objeto({
  de: rolDe(true),
  para: rolDe(true),
  fecha: hoja('texto', { nulo: true, formato: 'fecha_bandeja' }),
  titulo: soloNulo(TOPES.titulo),
  cuerpo: soloNulo(TOPES.texto),
});
/** Estructura de la foto (§4.2); exportada solo para la autocomprobación y sus pruebas. */
export const ESTRUCTURA = objeto({
  esquema: hoja('texto', { max: 20 }),
  generada: hoja('texto', { formato: 'generada' }),
  cabecera: CABECERA,
  nodos: NODOS,
  bandeja: arreglo(ITEM_BANDEJA, TOPES.bandeja),
  eventos: arreglo(EVENTO, EVENTOS_MAX),
});

/** Recorre la descripción y devuelve todas sus hojas. */
function hojasDe(descripcion) {
  if (descripcion.k === 'objeto') return Object.values(descripcion.campos).flatMap(hojasDe);
  if (descripcion.k === 'arreglo') return hojasDe(descripcion.item);
  return [descripcion];
}

const incluidos = (valores, lista) => valores.every((v) => lista.includes(v));

/** Cada regla de CONDICIONAL usa solo valores de las listas cerradas que le corresponden. */
function comprobarReglas(condicional, listas) {
  const origen = { de: listas.nodo, para: listas.nodo, repo: listas.repo, producto: listas.producto };
  for (const regla of Object.values(condicional)) {
    for (const [campo, lista] of Object.entries(origen)) {
      if (!incluidos(regla[campo].valores, lista)) throw new Error(`condicional: valor fuera de la lista en ${campo}`);
    }
  }
}

/**
 * Comprueba que el esquema interno es coherente; lanza si no lo es. Función pura: se corre
 * al cargar el módulo, así una falla de esquema aparece al importar y no como un rechazo.
 * @param {{descripcion: object, listas: object, rangos: object, condicional: object, formatos: object}} esquema
 * @returns {void}
 */
export function comprobarEsquema({ descripcion, listas, rangos, condicional, formatos }) {
  for (const h of hojasDe(descripcion)) {
    if (h.k === 'entero' && !Object.hasOwn(rangos, h.rango)) throw new Error('rango: entero sin rango definido');
    if (h.lista !== undefined && !Object.hasOwn(listas, h.lista)) throw new Error(`lista: no existe ${h.lista}`);
    if (h.formato !== undefined && !Object.hasOwn(formatos, h.formato)) throw new Error(`formato: no existe ${h.formato}`);
    if (h.k === 'texto' && h.lista === undefined && h.formato === undefined && !(h.max > 0)) throw new Error('texto: libre sin largo máximo');
  }
  const claves = Object.keys(condicional).sort().join(',');
  if (claves !== [...listas.tipo_evento].sort().join(',')) throw new Error('condicional: sus claves no son tipo_evento');
  comprobarReglas(condicional, listas);
}

comprobarEsquema({ descripcion: ESTRUCTURA, listas: LISTAS, rangos: RANGOS, condicional: CONDICIONAL, formatos: FORMATOS });

/** Código de rechazo previo al análisis, o null si la entrada es admisible. */
function revisarEntrada(texto) {
  if (typeof texto !== 'string') return 'JSON';
  if (texto.length > TAMANO_MAX_BYTES) return 'TAMANO';
  return new TextEncoder().encode(texto).length > TAMANO_MAX_BYTES ? 'TAMANO' : null;
}

/** Entero por lexema: con punto o exponente es TIPO; con signo o fuera de rango, RANGO (sin ceros a la izquierda, más de 3 cifras ya excede todo rango). */
function revisarEntero(nodo, descripcion) {
  if (nodo.tipo !== 'numero') rechazar('TIPO');
  const lexema = nodo.lexema;
  if (/[.eE]/.test(lexema)) rechazar('TIPO');
  if (lexema.startsWith('-')) rechazar('RANGO');
  const [minimo, maximo] = RANGOS[descripcion.rango];
  const valor = Number(lexema);
  return valor >= minimo && valor <= maximo ? valor : rechazar('RANGO');
}

/** Texto: pertenece a su lista cerrada (LISTA), cumple su formato (FORMATO) o cabe en su largo (RANGO). */
function revisarTexto(valor, descripcion) {
  if (descripcion.max !== undefined && valor.length > descripcion.max) rechazar('RANGO');
  if (descripcion.lista !== undefined && !CONJUNTOS.get(descripcion.lista).has(valor)) rechazar('LISTA');
  if (descripcion.formato !== undefined && !FORMATOS[descripcion.formato](valor)) rechazar('FORMATO');
  return valor;
}

/** Valor de una hoja según su tipo; `null` solo donde se admite. */
function revisarHoja(nodo, descripcion) {
  if (descripcion.soloNulo === true && nodo.tipo !== 'nulo') rechazar('CONDICION');
  if (nodo.tipo === 'nulo') return descripcion.nulo ? null : rechazar('TIPO');
  if (descripcion.k === 'entero') return revisarEntero(nodo, descripcion);
  if (descripcion.k === 'texto' && nodo.tipo === 'texto') return revisarTexto(nodo.valor, descripcion);
  if (descripcion.k === 'booleano' && nodo.tipo === 'booleano') return nodo.valor;
  return rechazar('TIPO');
}

function revisarObjeto(nodo, descripcion) {
  if (nodo.tipo !== 'objeto') rechazar('TIPO');
  const presentes = new Map(nodo.pares);
  for (const clave of presentes.keys()) {
    if (!Object.hasOwn(descripcion.campos, clave)) rechazar('CAMPO');
  }
  const nombres = Object.keys(descripcion.campos);
  if (nombres.some((nombre) => !presentes.has(nombre))) rechazar('CAMPO');
  const salida = {};
  for (const nombre of nombres) {
    salida[nombre] = revisar(presentes.get(nombre), descripcion.campos[nombre]);
  }
  if (descripcion.verificar !== undefined) descripcion.verificar(salida);
  return Object.freeze(salida);
}

function revisarArreglo(nodo, descripcion) {
  if (nodo.tipo !== 'arreglo') rechazar('TIPO');
  if (nodo.items.length > descripcion.max) rechazar('RANGO');
  return Object.freeze(nodo.items.map((item) => revisar(item, descripcion.item)));
}

function revisar(nodo, descripcion) {
  if (descripcion.k === 'objeto') return revisarObjeto(nodo, descripcion);
  if (descripcion.k === 'arreglo') return revisarArreglo(nodo, descripcion);
  return revisarHoja(nodo, descripcion);
}

/** `esquema` se revisa primero: una foto "cerebro-2" da ESQUEMA y no CAMPO. */
function revisarEsquema(raiz) {
  if (raiz.tipo !== 'objeto') rechazar('TIPO');
  const par = raiz.pares.find(([clave]) => clave === 'esquema');
  if (par === undefined) rechazar('CAMPO');
  if (par[1].tipo !== 'texto') rechazar('TIPO');
  if (par[1].valor !== ESQUEMA_VERSION) rechazar('ESQUEMA');
}

/** Estado que le corresponde a Producción según §4.3: SANO si todos, CAIDO si ninguno. */
function estadoEsperado({ arriba, total }) {
  if (arriba === total) return 'SANO';
  return arriba === 0 ? 'CAIDO' : 'DEGRADADO';
}

/** Las 3 reglas de COHERENCIA de §4.2 sobre una foto ya bien tipada. */
function revisarCoherencia(foto) {
  const { produccion } = foto.nodos;
  if (produccion.arriba > produccion.total) rechazar('COHERENCIA');
  if (produccion.estado !== estadoEsperado(produccion)) rechazar('COHERENCIA');
  const { odin_sincronizado: sincronizado, odin_pendientes: pendientes } = foto.cabecera;
  if (sincronizado && pendientes !== '0') rechazar('COHERENCIA');
}

/**
 * Valida el texto crudo de una foto. Nunca lanza; el rechazo no lleva ruta, valor ni mensaje.
 * @param {unknown} texto
 * @returns {Readonly<{ok: true, foto: import('./esquema.mjs').Foto} | {ok: false, codigo: 'TAMANO'|'JSON'|'DUPLICADA'|'ESQUEMA'|'CAMPO'|'TIPO'|'LISTA'|'FORMATO'|'RANGO'|'CONDICION'|'COHERENCIA'}>}
 */
export function validarFoto(texto) {
  try {
    const previo = revisarEntrada(texto);
    if (previo !== null) return rechazo(previo);
    const analisis = analizar(texto);
    if (!analisis.ok) return rechazo(analisis.codigo);
    revisarEsquema(analisis.nodo);
    const foto = revisar(analisis.nodo, ESTRUCTURA);
    revisarCoherencia(foto);
    return Object.freeze({ ok: true, foto });
  } catch (error) {
    return rechazo(error instanceof Rechazo ? error.codigo : 'JSON');
  }
}
