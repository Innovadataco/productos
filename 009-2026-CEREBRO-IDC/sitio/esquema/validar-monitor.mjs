// Validador de `monitor.json` (esquema `monitor-5`) y de los archivos del historial del monitor (009).
// Texto crudo -> {ok, monitor} o {ok:false, codigo}. Solo revisa la FORMA y las reglas de [008]: el texto
// libre pasa con tope de largo. Se apoya en el analizador estricto de la foto (`json-estricto.mjs`): claves
// duplicadas, controles y profundidad se rechazan igual, y un campo de más es CAMPO.
// Portable: sin node:, sin estado de módulo.
import { analizar } from './json-estricto.mjs';
import { esGenerada } from './esquema.mjs';
import { FORMATOS_FECHA } from './fecha-bogota.mjs';
import { contieneSesion, tokensCuadra, trabajandoRolesCuadra } from './validar-por-rol.mjs';
import { textoInseguro } from './texto-seguro.mjs';
import { esHerramientaAhora, esObjetivoPublico, esNombreProgramada, esCronPublico } from './herramientas.mjs';
import {
  MONITOR_VERSION, MONITOR_TAMANO_MAX_BYTES, HISTORIAL_TAMANO_MAX_BYTES, HISTORIAL_VERSION, MONITOR_EVENTOS_MAX,
  MONITOR_PROYECTOS_MAX, MONITOR_PROGRAMADAS_MAX, MONITOR_PULSO_LARGO, HISTORIAL_EVENTOS_MAX, MONITOR_TOPE_TEXTO, MONITOR_TOPE_HERRAMIENTA, PROYECTO_RESERVADO,
  LISTAS_MONITOR, ETAPAS_INFERIDAS, ETAPAS_DATO, RANGOS_MONITOR, RE_ETIQUETA_INV, TOKENS_HORAS, TOKENS_DIAS_MIN, TOKENS_DIAS_MAX, TOKENS_CLASES,
  TOKENS_POR_ROL_DIAS, TOKENS_UMBRAL_MIN, MONITOR_ENTERO_MAX, MONITOR_TRABAJANDO_ROLES_MAX, TOKENS_MINUTOS, RE_VERSION_CORTA, FAMILIAS_AHORA, RE_TITULO_ALERTA, TITULO_DESPLIEGUE, TITULO_FIJO, RE_CODIGO_PROYECTO, RE_ID_PROYECTO, RE_ID_EVENTO,
} from './monitor-esquema.mjs';

/** Códigos de rechazo (los de la foto, sin COHERENCIA: aquí las reglas cruzadas son CONDICION). */
export const CODIGOS_MONITOR = Object.freeze([
  'TAMANO', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO', 'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION',
]);

/** Rechazo interno; las funciones públicas lo convierten en resultado y nunca sale del módulo. */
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

const hoja = (k, reglas = {}) => Object.freeze({ k, nulo: false, ...reglas });
/** `previo` mira el nodo crudo (claves y valores tal cual llegaron) antes de revisar los campos. */
const objeto = (campos, verificar, previo) => Object.freeze({ k: 'objeto', campos: Object.freeze(campos), verificar, previo });
/** Objeto de claves libres tomadas de una lista cerrada (`lista`): una clave fuera de ella es LISTA. */
const mapa = (lista, item) => Object.freeze({ k: 'mapa', lista, item, nulo: false });
const arreglo = (item, max, min = 0) => Object.freeze({ k: 'arreglo', item, max, min });
/** Un campo que admite varias formas: `elegir` dice cuál según el nodo (sin mezclar campos de una y otra). */
const variante = (formas, elegir, reglas = {}) => Object.freeze({ k: 'variante', formas: Object.freeze(formas), elegir, nulo: false, ...reglas });

const CONJUNTOS = new Map(Object.entries(LISTAS_MONITOR).map(([nombre, valores]) => [nombre, new Set(valores)]));
const MONITOR_TOPE_ID = 12;
const RE_DECIMAL_1 = /^[0-9]+(\.[0-9])?$/;

const FORMATOS = Object.freeze({ generada: esGenerada, ...FORMATOS_FECHA, version_corta: (v) => RE_VERSION_CORTA.test(v),
  id_proyecto: (v) => RE_ID_PROYECTO.test(v), codigo_proyecto: (v) => RE_CODIGO_PROYECTO.test(v), id_evento: (v) => RE_ID_EVENTO.test(v) });

const lista = (nombre, nulo = false) => hoja('texto', { lista: nombre, nulo });
const libre = (max, nulo = false) => hoja('texto', { max, nulo });
const formato = (nombre, nulo = false) => hoja('texto', { formato: nombre, nulo });
const tokensEntero = () => entero(RANGOS_MONITOR.tokens);
const entero = (rango, nulo = false) => hoja('entero', { rango, nulo });
const decimal1 = () => hoja('decimal1', { rango: RANGOS_MONITOR.tokens });

/** Un texto libre inseguro (ruta, commit o palabra reservada, ver `texto-seguro.mjs`) es CONDICION. */
const textoSeguro = (texto, exentoPalabras = false) => (textoInseguro(texto, exentoPalabras) ? rechazar('CONDICION') : undefined);

/** Evento del HISTORIAL (instante exacto, sin id): la forma que guarda el almacén de 30 días. */
const EVENTO = objeto({
  ms: entero(RANGOS_MONITOR.ms),
  proyecto: lista('proyecto_publico', true),
  tipo: lista('tipo_evento'),
  etapa: lista('etapa', true),
  rol: lista('rol', true),
  titulo: libre(MONITOR_TOPE_TEXTO, true),
}, (e) => textoSeguro(e.titulo));

/** Titulo de un evento (se sirve sin login): solo la plantilla de una alerta de consumo y la de un DESPLIEGUE; todo otro tipo, `null`. */
function revisarTituloEvento({ tipo, titulo }) {
  const valido = { CONSUMO_ANORMAL: RE_TITULO_ALERTA.test(titulo ?? ''), DESPLIEGUE: titulo === null || titulo === TITULO_DESPLIEGUE }[tipo] ?? titulo === null;
  if (!valido) rechazar('CONDICION');
}

const EVENTO_MONITOR = objeto({
  id: formato('id_evento'),
  hace_min: entero(RANGOS_MONITOR.hace_min),
  proyecto: libre(MONITOR_TOPE_ID, true),
  tipo: lista('tipo_evento_monitor'),
  titulo: libre(MONITOR_TOPE_TEXTO, true),
  de: lista('nombre_rol_monitor', true),
  para: lista('nombre_rol_monitor', true),
  origen: lista('origen'),
}, revisarTituloEvento);

const PROGRAMADA = objeto({
  nombre: libre(MONITOR_TOPE_HERRAMIENTA),
  cron: libre(MONITOR_TOPE_HERRAMIENTA, true),
  activa: hoja('booleano'),
  ultima: formato('iso', true),
  proxima: formato('iso', true),
  estado: lista('estado_programada'),
}, (p) => {
  if (!esNombreProgramada(p.nombre) || (p.cron !== null && !esCronPublico(p.cron))) rechazar('CONDICION'); // lista blanca de nombres y cron cerrado
});

/** Proyectos cuya etapa puede ser DESPLIEGUE: 009 y 008 (de 008 entra como dato). */
const PROYECTOS_CON_DESPLIEGUE = Object.freeze(['009', PROYECTO_RESERVADO]);

/**
 * La etapa y su origen van juntos: sin dato, inferida (PLAN, CONSTRUYE, REVISION) o dato (INTEGRA, DESPLIEGUE); DESPLIEGUE solo en 009 y 008.
 * `hace_min` (antigüedad de la señal) es null si y solo si no hay valor.
 */
function revisarEtapa({ id, etapa }) {
  const sinDato = etapa.valor === null;
  if (sinDato !== (etapa.origen === 'sin_dato')) rechazar('CONDICION');
  if (sinDato !== (etapa.hace_min === null)) rechazar('CONDICION');
  if (ETAPAS_INFERIDAS.includes(etapa.valor) && etapa.origen !== 'inferido') rechazar('CONDICION');
  if (ETAPAS_DATO.includes(etapa.valor) && etapa.origen !== 'dato') rechazar('CONDICION');
  if (etapa.valor === 'DESPLIEGUE' && !PROYECTOS_CON_DESPLIEGUE.includes(id)) rechazar('CONDICION');
}

/** La línea «ahora»: un objetivo exige herramienta y no nombra a [008]; en [008] el objetivo es siempre null. */
function revisarAhora({ id, ahora }) {
  if (ahora === null) return;
  if (ahora.objetivo !== null && ahora.herramienta === null) rechazar('CONDICION');
  if (id === PROYECTO_RESERVADO && ahora.objetivo !== null) rechazar('CONDICION');
  if (typeof ahora.herramienta === 'string' && ahora.herramienta.startsWith('mcp__')) rechazar('CONDICION'); // una herramienta MCP sale por su familia
  if (ahora.herramienta !== null && !esHerramientaAhora(ahora.herramienta, FAMILIAS_AHORA)) rechazar('CONDICION');
  if (ahora.objetivo !== null && !esObjetivoPublico(ahora.objetivo)) rechazar('CONDICION');
  textoSeguro(ahora.herramienta);
}

const PROYECTO = objeto({
  id: formato('id_proyecto'),
  codigo: formato('codigo_proyecto'),
  area: lista('area'),
  titulo: libre(MONITOR_TOPE_TEXTO, true),
  estado: lista('estado_proyecto'),
  fecha: formato('fecha', true),
  hito: formato('fecha', true),
  version: formato('version_corta', true),
  agentes: entero(RANGOS_MONITOR.conteo),
  etapa: objeto({ valor: lista('etapa_valor', true), origen: lista('origen'), hace_min: entero(RANGOS_MONITOR.conteo, true) }),
  ahora: Object.freeze({
    ...objeto({ rol: lista('nombre_rol', true), herramienta: libre(MONITOR_TOPE_HERRAMIENTA, true), objetivo: libre(MONITOR_TOPE_TEXTO, true), origen: lista('origen') }),
    nulo: true,
  }),
}, (p) => {
  revisarEtapa(p);
  revisarAhora(p);
  // La versión corta es solo de [008] (la consulta de salud); en las demás filas es null.
  if (p.version !== null && p.id !== PROYECTO_RESERVADO) rechazar('CONDICION');
  if (p.area === 'INV' && (!RE_ETIQUETA_INV.test(p.titulo) || p.codigo !== '' || p.fecha !== null || p.hito !== null)) rechazar('CONDICION'); // INV: sin fechas (B-5)
  if (p.area !== 'INV' && p.titulo !== null && (p.area !== 'IDC' || p.titulo !== TITULO_FIJO[/^\[([0-9]{3})\]$/.exec(p.codigo)?.[1]])) rechazar('CONDICION'); // lista blanca: IDC solo el titulo fijo de su codigo; INV, su etiqueta
  textoSeguro(p.titulo, p.id === PROYECTO_RESERVADO || p.area === 'INV');
});

// ---- tokens.por_rol (monitor-4): agregados por rol de la lista cerrada; nunca título, ruta, id, modelo ni «sesion» ----
const TIPOS_DE_ROL = arreglo(tokensEntero(), TOKENS_CLASES.length, TOKENS_CLASES.length);
const TOKENS_POR_ROL = mapa('rol_tokens', TIPOS_DE_ROL);
const ALERTA = objeto({ rol: lista('rol_tokens'), hora: formato('hora'), veces: decimal1(), tokens: tokensEntero(), promedio: tokensEntero() });

/** `otras` de hoy partido en tareas programadas y sin rol: solo conteos (contrato v0.7); ningun nombre de tarea, titulo ni id. */
const CONSUMO_OTRAS = objeto({ conversaciones: tokensEntero(), tokens: tokensEntero() });
const OTRAS_HOY = objeto({ tareas_programadas: CONSUMO_OTRAS, sin_rol: CONSUMO_OTRAS });

const POR_ROL = objeto({
  completo_desde: formato('fecha', true),
  umbral_veces: entero([TOKENS_UMBRAL_MIN, MONITOR_ENTERO_MAX]),
  ahora: mapa('rol_tokens', tokensEntero()),
  hoy_por_hora: arreglo(TOKENS_POR_ROL, TOKENS_HORAS, TOKENS_HORAS),
  dias: arreglo(objeto({ fecha: formato('fecha'), roles: TOKENS_POR_ROL }), TOKENS_POR_ROL_DIAS, TOKENS_POR_ROL_DIAS),
  alertas: arreglo(ALERTA, MONITOR_EVENTOS_MAX),
  sin_base: arreglo(lista('rol_tokens'), LISTAS_MONITOR.rol_tokens.length),
  otras_hoy: OTRAS_HOY,
}, undefined, (nodo) => (contieneSesion(nodo) ? rechazar('CONDICION') : undefined));

// ---- tokens (monitor-4): solo agregados; sin sesión, id, ruta, proyecto ni modelo ----
const clasesDeTokens = () => Object.fromEntries(TOKENS_CLASES.map((c) => [c, tokensEntero()]));
const TOKENS_CALCULANDO = objeto({ fuente: lista('fuente_tokens'), calculando: hoja('verdadero') });
const TOKENS_COMPLETO = objeto({
  fuente: lista('fuente_tokens'),
  ahora_por_minuto: tokensEntero(),
  // un entero por minuto de la última hora; el último es el minuto actual (sin regla cruzada con `ahora_por_minuto`)
  ultimos_60_min: arreglo(tokensEntero(), TOKENS_MINUTOS, TOKENS_MINUTOS),
  hoy: objeto({
    fecha: formato('fecha'),
    total: tokensEntero(),
    por_hora: arreglo(tokensEntero(), TOKENS_HORAS, TOKENS_HORAS),
    clases: objeto(clasesDeTokens()),
  }),
  mes: objeto({ mes: formato('mes'), total: tokensEntero(), por_dia: arreglo(tokensEntero(), TOKENS_DIAS_MAX, TOKENS_DIAS_MIN) }),
  sin_leer: entero(RANGOS_MONITOR.tokens_sin_leer),
  ultimo_dato: formato('iso', true),
  por_rol: POR_ROL,
});
const TOKENS = variante([TOKENS_COMPLETO, TOKENS_CALCULANDO], (nodo) => (nodo.pares.some(([k]) => k === 'calculando') ? 1 : 0), { nulo: true });

/** Ids únicos, y todo evento nombra un proyecto que está en la lista (o ninguno). */
function revisarCruces(m) {
  const ids = new Set(m.proyectos.map((p) => p.id));
  if (ids.size !== m.proyectos.length) rechazar('CONDICION');
  if (new Set(m.eventos.map((e) => e.id)).size !== m.eventos.length) rechazar('CONDICION');
  if (m.eventos.some((e) => e.proyecto !== null && !ids.has(e.proyecto))) rechazar('CONDICION');
  if (m.tokens !== null && m.tokens.calculando !== true && !tokensCuadra(m)) rechazar('CONDICION');
}

/** `trabajando_roles` (monitor-5): sin repetidos y con largo exacto min(trabajando, tope); si no, CONDICION. */
const revisarContadores = (c) => (trabajandoRolesCuadra(c) ? undefined : rechazar('CONDICION'));

// `decide_direccion` admite null («sin dato»: sin marca configurada); los demás contadores son siempre enteros.
const CONTADORES = objeto({
  trabajando: entero(RANGOS_MONITOR.conteo),
  trabajando_roles: arreglo(lista('nombre_rol'), MONITOR_TRABAJANDO_ROLES_MAX),
  en_revision: entero(RANGOS_MONITOR.conteo),
  decide_direccion: entero(RANGOS_MONITOR.conteo, true),
  agentes: entero(RANGOS_MONITOR.conteo),
}, revisarContadores);

/** Estructura de `monitor.json` (MONITOR-CONTRATO.md). */
export const ESTRUCTURA_MONITOR = objeto({
  esquema: hoja('texto', { max: 20 }),
  generado: formato('iso'),
  contadores: CONTADORES,
  ceo_idc: objeto({
    estado: lista('ceo_estado'),
    origen: lista('origen'),
    ultimo_item_bandeja_hace_min: entero(RANGOS_MONITOR.conteo, true),
    abiertos: entero(RANGOS_MONITOR.conteo),
  }),
  proyectos: arreglo(PROYECTO, MONITOR_PROYECTOS_MAX),
  eventos: arreglo(EVENTO_MONITOR, MONITOR_EVENTOS_MAX),
  // null = «sin dato» (sin fuente configurada o una fuente que no se pudo leer); [] = se leyó y no hay tareas.
  programadas: Object.freeze({ ...arreglo(PROGRAMADA, MONITOR_PROGRAMADAS_MAX), nulo: true }),
  pulso: arreglo(entero(RANGOS_MONITOR.conteo), MONITOR_PULSO_LARGO, MONITOR_PULSO_LARGO),
  // null = «sin dato» (las transcripciones no se pudieron leer); {fuente, calculando: true} mientras corre la primera pasada.
  tokens: TOKENS,
}, revisarCruces);

/** Estructura del archivo de un día del historial. */
export const ESTRUCTURA_HISTORIAL = objeto({
  version: entero([HISTORIAL_VERSION, HISTORIAL_VERSION]),
  eventos: arreglo(EVENTO, HISTORIAL_EVENTOS_MAX),
});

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

/** Valida un texto contra una estructura; nunca lanza y el rechazo no lleva ruta, valor ni mensaje. */
function validarTexto(texto, { estructura, maximo, clave, version }) {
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

/**
 * Valida el texto crudo de `monitor.json`.
 * @param {unknown} texto
 * @returns {Readonly<{ok: true, monitor: object} | {ok: false, codigo: string}>}
 */
export function validarMonitor(texto) {
  const r = validarTexto(texto, { estructura: ESTRUCTURA_MONITOR, maximo: MONITOR_TAMANO_MAX_BYTES, clave: 'esquema', version: MONITOR_VERSION });
  return r.ok ? Object.freeze({ ok: true, monitor: r.valor }) : r;
}

/**
 * Valida el texto crudo del archivo de un día del historial: `{version: 1, eventos: [...]}`.
 * @param {unknown} texto
 * @returns {Readonly<{ok: true, historial: object} | {ok: false, codigo: string}>}
 */
export function validarHistorial(texto) {
  const r = validarTexto(texto, { estructura: ESTRUCTURA_HISTORIAL, maximo: HISTORIAL_TAMANO_MAX_BYTES, clave: 'version', version: String(HISTORIAL_VERSION) });
  return r.ok ? Object.freeze({ ok: true, historial: r.valor }) : r;
}

/**
 * Valida un evento del historial ANTES de escribirlo: la misma forma y las mismas reglas que un evento del monitor.
 * @param {unknown} evento
 * @returns {Readonly<{ok: true, evento: object} | {ok: false, codigo: string}>}
 */
export function validarEventoHistorial(evento) {
  let texto;
  try {
    texto = JSON.stringify(evento);
  } catch {
    return rechazo('JSON');
  }
  const r = validarTexto(texto, { estructura: EVENTO, maximo: MONITOR_TAMANO_MAX_BYTES });
  return r.ok ? Object.freeze({ ok: true, evento: r.valor }) : r;
}

/**
 * Valida una fila de programada ANTES de ponerla en `monitor.json`: la misma forma y las mismas reglas que en el monitor.
 * @param {unknown} fila
 * @returns {Readonly<{ok: true, programada: object} | {ok: false, codigo: string}>}
 */
export function validarProgramada(fila) {
  let texto;
  try {
    texto = JSON.stringify(fila);
  } catch {
    return rechazo('JSON');
  }
  const r = validarTexto(texto, { estructura: PROGRAMADA, maximo: MONITOR_TAMANO_MAX_BYTES });
  return r.ok ? Object.freeze({ ok: true, programada: r.valor }) : r;
}
