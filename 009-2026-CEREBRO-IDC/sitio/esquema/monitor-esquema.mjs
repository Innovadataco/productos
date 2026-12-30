// Esquema `monitor-6` del «Monitor de trabajo» de Cerebro IDC (009): listas cerradas, topes y rangos.
// Archivo APARTE de la foto (`monitor.json`): el esquema `cerebro-2` no cambia. Solo datos; el validador
// (`validar-monitor.mjs`) los usa. Portable: sin node:, sin estado de módulo.

import { NOMBRES_ROL, NOMBRES_ROL_MONITOR } from './herramientas.mjs';

/** Titulo de los proyectos de IDC que pueden salir en `monitor.json`, por codigo (lista fija en el codigo; el TABLERO no pone titulos). */
export const TITULO_FIJO = Object.freeze({ '002': 'Protección Infantil', '006': 'BI', '007': 'piweb', '008': 'Inversiones', '009': 'Cerebro IDC', '010': 'Vigía Social' });

/** Codigo de un proyecto: `[ddd]` o vacio (las filas INV y las sin codigo reconocido). El id: `ddd` o la letra de su area (i, c, v, x) y su numero de orden. */
export const RE_CODIGO_PROYECTO = /^(\[[0-9]{3}\])?$/;
export const RE_ID_PROYECTO = /^([0-9]{3}|[icvx][0-9]{1,3})$/;
/** `eventos[].id`: `e` y 2 o 3 cifras (monitor-eventos) o `ca` y de 3 a 9 caracteres base 36 (monitor-alertas); nada que escriba una sesion. */
export const RE_ID_EVENTO = /^(e[0-9]{2,3}|ca[0-9a-z]{3,9})$/;

/** Valor constante del campo `esquema`. */
export const MONITOR_VERSION = 'monitor-6';

/** monitor-5: tope de `contadores.trabajando_roles`, minutos de vigencia de una etapa, minutos de `tokens.ultimos_60_min` y forma de la versión corta de 008. */
export const MONITOR_TRABAJANDO_ROLES_MAX = 8;
export const ETAPA_VIGENTE_MIN = 60;
export const TOKENS_MINUTOS = 60;
export const RE_VERSION_CORTA = /^[0-9a-f]{12}$/;

/** Tamaño máximo de `monitor.json` en bytes UTF-8: el tope de los archivos que sirve el servidor (256 KiB). */
export const MONITOR_TAMANO_MAX_BYTES = 256 * 1024;

/** Tamaño máximo de un archivo del historial (un día) en bytes UTF-8 (512 KiB). */
export const HISTORIAL_TAMANO_MAX_BYTES = 512 * 1024;

/** Versión de la forma del archivo de un día del historial. */
export const HISTORIAL_VERSION = 1;

/** Máximos de `monitor.json` (contrato `monitor-6`): eventos de 24 h, filas de proyecto, programadas, y de un día del historial. */
export const MONITOR_EVENTOS_MAX = 300;
export const MONITOR_PROYECTOS_MAX = 100;
export const MONITOR_PROGRAMADAS_MAX = 100;
export const HISTORIAL_EVENTOS_MAX = 2000;

/** Largo exacto de `pulso` (eventos por intervalo de 30 s), minutos que cubre `hace_min` y tope de los enteros de conteo. */
export const MONITOR_PULSO_LARGO = 48;
export const MONITOR_HACE_MIN_MAX = 24 * 60;
export const MONITOR_ENTERO_MAX = 2 ** 20;

/** Tope de largo de los textos libres (título y objetivo) y de la herramienta, en unidades UTF-16. */
export const MONITOR_TOPE_TEXTO = 300;
export const MONITOR_TOPE_HERRAMIENTA = 80;

/** El proyecto que no muestra títulos, objetivos ni roles. */
export const PROYECTO_RESERVADO = '008';

/** Instantes en milisegundos desde la época: de 1 a 2 elevado a 50 (unos 35 mil años). */
export const MONITOR_RANGO_MS = Object.freeze([1, 2 ** 50]);

const PROYECTOS = ['002', '006', '007', '008', '009', '010'];

/**
 * monitor-6: el dueño de cada proyecto de desarrollo, de una lista cerrada y FIJA EN EL CÓDIGO (nunca sale del TABLERO ni de una ficha): el monitor se sirve sin login.
 * Las demás filas (las que no son de desarrollo) llevan `dueno` null.
 */
export const DUENO_DE_PROYECTO = Object.freeze({
  '002': 'Fábrica PI', '006': 'Fábrica PI', '007': 'Fábrica PI', '008': 'Fábrica Inv', '009': 'Fábrica Cerebro', '010': 'Fábrica Vigía',
});

/**
 * monitor-6: las únicas formas de `fase` y `siguiente` (filas de desarrollo): el recolector las REARMA con el código a partir del comienzo de la celda del TABLERO, nunca las copia;
 * el validador las exige tal cual (regex anclado y acotado) y los topes de largo las cubren antes de la regex. Fase: «Arranque», «Fase X», «Fase X en construcción», «Arranque · fase X»
 * y «Arranque · fase X en construcción», con X de A a F. Siguiente: «PR n» y «PR n de la fase X», n de 1 a 9999.
 */
export const RE_FASE = /^(?:Arranque(?: · fase [A-F](?: en construcción)?)?|Fase [A-F](?: en construcción)?)$/;
export const RE_SIGUIENTE = /^PR [1-9][0-9]{0,3}(?: de la fase [A-F])?$/;
export const MONITOR_TOPE_FASE = 40;
export const MONITOR_TOPE_SIGUIENTE = 24;

/** Proyectos de desarrollo con etapa: solo ellos pueden traer una etapa con valor; 002, 006 y 007 son SIEMPRE SIN_DATO (el recolector no tiene fuente de sus despliegues). */
export const PROYECTOS_CON_ETAPA = Object.freeze(['008', '009', '010']);

/** Los roles que el monitor puede nombrar: sin los de Inversiones. */
const ROLES = ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_cerebro', 'desarrollo_cerebro'];

/** Roles de `tokens.por_rol` (monitor-4): los del recolector (`recolector/constantes.mjs` `ROLES`, una prueba los cruza) y `otras`. */
export const ROLES_TOKENS = Object.freeze(['lider', 'ceo_idc', 'fabrica_pi', 'fabrica_inv', 'fabrica_cerebro', 'desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro', 'otras']);

/** Listas cerradas del monitor. `proyecto` es la del evento de `monitor.json` (008 incluido: sus eventos salen sin titulo); `proyecto_publico` es la del evento del HISTORIAL y la de las tareas: sin 008. */
export const LISTAS_MONITOR = Object.freeze({
  proyecto: Object.freeze(PROYECTOS),
  proyecto_publico: Object.freeze(PROYECTOS.filter((p) => p !== PROYECTO_RESERVADO)),
  // contrato monitor-6: el dueño de cada proyecto de desarrollo (los valores de `DUENO_DE_PROYECTO`, sin repetir)
  dueno: Object.freeze([...new Set(Object.values(DUENO_DE_PROYECTO))]),
  etapa: Object.freeze(['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE', 'SIN_DATO']),
  origen: Object.freeze(['dato', 'inferido', 'sin_dato']),
  estado: Object.freeze(['TRABAJANDO', 'ACTIVO', 'EN_PAUSA']),
  tipo_evento: Object.freeze(['ACTIVIDAD', 'COMMIT', 'MENSAJE', 'CIERRE', 'DESPLIEGUE']),
  rol: Object.freeze(ROLES),
  // contrato monitor-4 (MONITOR-CONTRATO.md)
  area: Object.freeze(['IDC', 'CGR', 'INV']),
  estado_proyecto: Object.freeze(['EN_CURSO', 'ESPERA', 'EN_PAUSA', 'CERRADO']),
  etapa_valor: Object.freeze(['PLAN', 'CONSTRUYE', 'REVISION', 'INTEGRA', 'DESPLIEGUE']),
  ceo_estado: Object.freeze(['ESPERANDO', 'TRABAJANDO', 'SIN_DATO']),
  tipo_evento_monitor: Object.freeze(['MENSAJE', 'COMMIT', 'DESPLIEGUE', 'CI', 'TAREA', 'DECISION', 'PROGRAMADA', 'SESION_MSG', 'CONSUMO_ANORMAL']),
  rol_tokens: ROLES_TOKENS,
  // los campos de rol que se sirven (`de`, `para`, `ahora.rol`) llevan el nombre del rol, nunca texto libre
  nombre_rol: NOMBRES_ROL,
  nombre_rol_monitor: NOMBRES_ROL_MONITOR,
  estado_programada: Object.freeze(['OK', 'FALLO', 'SIN_DATO']),
  // contrato monitor-4: lo único que cuentan los tokens es Claude Code de este Mac
  fuente_tokens: Object.freeze(['claude-code-mac']),
});

/** Etapas que son una señal INFERIDA de lo que hace una sesión y las que son un DATO. */
export const ETAPAS_INFERIDAS = Object.freeze(['PLAN', 'CONSTRUYE', 'REVISION']);
export const ETAPAS_DATO = Object.freeze(['INTEGRA', 'DESPLIEGUE']);

/** Rango [mínimo, máximo] de los instantes del historial. */
/** Tokens (monitor-4): un conteo llega a miles de millones, así que el tope es el entero seguro más cercano a 2 elevado a 50. */
export const MONITOR_TOKENS_MAX = 2 ** 50;
/** Horas de un día y días de un mes de `tokens`. */
export const TOKENS_HORAS = 24;
export const TOKENS_DIAS_MIN = 28;
export const TOKENS_DIAS_MAX = 31;
/** Las cuatro clases de tokens del `usage` de una respuesta, en el orden en que se dibujan. */
export const TOKENS_CLASES = Object.freeze(['salida', 'entrada', 'cache_escrita', 'cache_leida']);
/** Una zona fija de Bogotá (UTC-5, sin horario de verano), en minutos. */
export const BOGOTA_MINUTOS = -5 * 60;

/** `tokens.por_rol` (monitor-4): días de `dias`, mínimo del umbral de alerta, enteros por rol y días de la ventana de las alertas. */
export const TOKENS_POR_ROL_DIAS = 60;
export const TOKENS_UMBRAL_MIN = 2;
export const TOKENS_ALERTAS_DIAS = 7;

/** Tope de `tokens.sin_leer` (archivos y subcarpetas sin leer): mas que cualquier recorrido real (20 mil archivos, 200 mil entradas). */
export const MONITOR_TOKENS_SIN_LEER_MAX = 1000 * 1000;
export const RANGOS_MONITOR = Object.freeze({ ms: MONITOR_RANGO_MS, conteo: Object.freeze([0, MONITOR_ENTERO_MAX]), hace_min: Object.freeze([0, MONITOR_HACE_MIN_MAX]), tokens: Object.freeze([0, MONITOR_TOKENS_MAX]), tokens_sin_leer: Object.freeze([0, MONITOR_TOKENS_SIN_LEER_MAX]) });

/** Unica forma del titulo de una fila INV: categoria cerrada con numeral de 1 o 2 cifras (la comparten el recolector y el validador). */
export const RE_ETIQUETA_INV = /^(Ahorro|Acciones|Crédito|Inmueble|Impuestos|Inversiones)( [0-9]{1,2})?$/;

/** Servidores MCP conocidos -> su familia en la linea «ahora». Todo lo que no este aqui sale «MCP». */
const FAMILIAS_MCP = Object.freeze({
  Claude_Browser: 'Browser', 'claude-artifacts': 'claude-artifacts', ccd_session: 'ccd_session', ccd_session_mgmt: 'ccd_session_mgmt',
  ccd_view: 'ccd_view', ccd_window: 'ccd_window', ccd_pr: 'ccd_pr', ccd_settings: 'ccd_settings', ccd_host: 'ccd_host', ccd_sidebar: 'ccd_sidebar',
  ccd_directory: 'ccd_directory', ccd_connectors: 'ccd_connectors', 'computer-use': 'computer-use', 'scheduled-tasks': 'scheduled-tasks',
  terminal: 'terminal', visualize: 'visualize', easel: 'easel', headroom: 'headroom', 'mcp-registry': 'mcp-registry',
  'plugin_claude-platform_docs': 'claude-platform-docs',
});
const RE_HOSTINGER = /^hostinger-[a-z0-9-]{1,13}$/;
const RE_RESERVADA = /008|inv/i;

/** @returns {string} la familia de un servidor MCP (lista cerrada, `hostinger-*` aparte) o `MCP`; nunca nombra a 008 ni a Inversiones */
export function familiaMcp(servidor) {
  if (typeof servidor !== 'string' || RE_RESERVADA.test(servidor)) return 'MCP';
  if (Object.hasOwn(FAMILIAS_MCP, servidor)) return FAMILIAS_MCP[servidor];
  return RE_HOSTINGER.test(servidor) ? servidor : 'MCP';
}

/** Las familias MCP que la linea «ahora» puede nombrar: las de la tabla, `MCP` y `hostinger-*` (este ultimo lo cubre `esHerramientaAhora`). */
export const FAMILIAS_AHORA = Object.freeze(new Set([...Object.values(FAMILIAS_MCP), 'MCP']));

/** Plantilla fija del titulo de una alerta de consumo anormal (`monitor-alertas.mjs`): solo el multiplo, con coma decimal. */
export const RE_TITULO_ALERTA = /^Consumo anormal · [0-9]{1,16}(,[0-9])?× su promedio por hora$/;

/** Unico titulo de un evento DESPLIEGUE (plantilla fija del recolector). */
export const TITULO_DESPLIEGUE = 'Despliegue verificado';
