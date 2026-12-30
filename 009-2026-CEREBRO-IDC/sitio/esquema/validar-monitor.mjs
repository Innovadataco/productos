// Validador de `monitor.json` (esquema `monitor-6`) y de los archivos del historial del monitor (009): las ESTRUCTURAS del monitor, sus reglas cruzadas y la API pública.
// Texto crudo -> {ok, monitor} o {ok:false, codigo}. Solo revisa la FORMA y las reglas de [008]: el texto libre pasa con tope de largo. La revisión de un texto contra una
// estructura (constructores, hojas, objetos, arreglos, analizador estricto) está en `validar-monitor-nucleo.mjs`; quien importa este módulo ve las mismas exportaciones de siempre.
// Portable: sin node:, sin estado de módulo.
import { contieneSesion, tokensCuadra, trabajandoRolesCuadra } from './validar-por-rol.mjs';
import { textoInseguro } from './texto-seguro.mjs';
import { esHerramientaAhora, esObjetivoPublico, esNombreProgramada, esCronPublico } from './herramientas.mjs';
import {
  rechazar, rechazo, hoja, objeto, mapa, arreglo, variante, lista, libre, formato, entero, decimal1, validarTexto,
} from './validar-monitor-nucleo.mjs';
import {
  MONITOR_VERSION, MONITOR_TAMANO_MAX_BYTES, HISTORIAL_TAMANO_MAX_BYTES, HISTORIAL_VERSION, MONITOR_EVENTOS_MAX,
  MONITOR_PROYECTOS_MAX, MONITOR_PROGRAMADAS_MAX, MONITOR_PULSO_LARGO, HISTORIAL_EVENTOS_MAX, MONITOR_TOPE_TEXTO, MONITOR_TOPE_HERRAMIENTA, PROYECTO_RESERVADO,
  LISTAS_MONITOR, ETAPAS_INFERIDAS, ETAPAS_DATO, RANGOS_MONITOR, RE_ETIQUETA_INV, TOKENS_HORAS, TOKENS_DIAS_MIN, TOKENS_DIAS_MAX, TOKENS_CLASES,
  TOKENS_POR_ROL_DIAS, TOKENS_UMBRAL_MIN, MONITOR_ENTERO_MAX, MONITOR_TRABAJANDO_ROLES_MAX, TOKENS_MINUTOS, FAMILIAS_AHORA, RE_TITULO_ALERTA, TITULO_DESPLIEGUE, TITULO_FIJO,
  PROYECTOS_CON_ETAPA, MONITOR_TOPE_FASE, MONITOR_TOPE_SIGUIENTE, DUENO_DE_PROYECTO,
} from './monitor-esquema.mjs';

/** Códigos de rechazo (los de la foto, sin COHERENCIA: aquí las reglas cruzadas son CONDICION). */
export const CODIGOS_MONITOR = Object.freeze([
  'TAMANO', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO', 'TIPO', 'LISTA', 'FORMATO', 'RANGO', 'CONDICION',
]);

const tokensEntero = () => entero(RANGOS_MONITOR.tokens);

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

/**
 * Titulo de un evento (se sirve sin login): solo la plantilla de una alerta de consumo y la de un DESPLIEGUE; todo otro tipo, `null`.
 * Un evento de [008] (monitor-6) nunca lleva titulo, sea cual sea su tipo: lo del 008 no muestra textos.
 */
function revisarTituloEvento({ tipo, titulo, proyecto }) {
  const valido = { CONSUMO_ANORMAL: RE_TITULO_ALERTA.test(titulo ?? ''), DESPLIEGUE: titulo === null || titulo === TITULO_DESPLIEGUE }[tipo] ?? titulo === null;
  if (!valido || (proyecto === PROYECTO_RESERVADO && titulo !== null)) rechazar('CONDICION');
}

const EVENTO_MONITOR = objeto({
  id: formato('id_evento'),
  hace_min: entero(RANGOS_MONITOR.hace_min),
  proyecto: lista('proyecto', true), // monitor-6: lista cerrada PROPIA del monitor (los proyectos del monitor, 008 incluido) o null; antes era texto libre. El del historial sigue con `proyecto_publico`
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
 * `hace_min` (antigüedad de la señal) es null si y solo si no hay valor. ALCANCE (monitor-6): 002, 006 y 007 son SIEMPRE SIN_DATO (valor null, origen sin_dato, hace_min null);
 * solo 008, 009 y 010 pueden traer una etapa con valor.
 */
function revisarEtapa({ id, etapa }) {
  const sinDato = etapa.valor === null;
  if (sinDato !== (etapa.origen === 'sin_dato')) rechazar('CONDICION');
  if (sinDato !== (etapa.hace_min === null)) rechazar('CONDICION');
  if (ETAPAS_INFERIDAS.includes(etapa.valor) && etapa.origen !== 'inferido') rechazar('CONDICION');
  if (ETAPAS_DATO.includes(etapa.valor) && etapa.origen !== 'dato') rechazar('CONDICION');
  if (etapa.valor === 'DESPLIEGUE' && !PROYECTOS_CON_DESPLIEGUE.includes(id)) rechazar('CONDICION');
  if (!sinDato && LISTAS_MONITOR.proyecto.includes(id) && !PROYECTOS_CON_ETAPA.includes(id)) rechazar('CONDICION');
}

/**
 * monitor-6: `dueno`, `fase` y `siguiente` son solo de las filas de desarrollo; en cualquier otra fila (otras del TABLERO, INV) van en null.
 * El `dueno` va ATADO al id: el mapa fijo `DUENO_DE_PROYECTO` decide (una fila de desarrollo con el dueño de otra o con null es CONDICION; sin dueño en el mapa, null).
 */
function revisarSoloDesarrollo({ id, dueno, fase, siguiente }) {
  if (dueno !== (Object.hasOwn(DUENO_DE_PROYECTO, id) ? DUENO_DE_PROYECTO[id] : null)) rechazar('CONDICION');
  if (!LISTAS_MONITOR.proyecto.includes(id) && (fase !== null || siguiente !== null)) rechazar('CONDICION');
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
  // monitor-6: de forma CERRADA (el monitor se sirve sin login): el dueño es de una lista fija; la fase y el siguiente, las formas que arma el código, nunca texto del TABLERO
  dueno: lista('dueno', true),
  fase: formato('fase', true, MONITOR_TOPE_FASE),
  siguiente: formato('siguiente', true, MONITOR_TOPE_SIGUIENTE),
  agentes: entero(RANGOS_MONITOR.conteo),
  etapa: objeto({ valor: lista('etapa_valor', true), origen: lista('origen'), hace_min: entero(RANGOS_MONITOR.conteo, true) }),
  ahora: Object.freeze({
    ...objeto({ rol: lista('nombre_rol', true), herramienta: libre(MONITOR_TOPE_HERRAMIENTA, true), objetivo: libre(MONITOR_TOPE_TEXTO, true), origen: lista('origen') }),
    nulo: true,
  }),
}, (p) => {
  revisarEtapa(p);
  revisarAhora(p);
  revisarSoloDesarrollo(p);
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
