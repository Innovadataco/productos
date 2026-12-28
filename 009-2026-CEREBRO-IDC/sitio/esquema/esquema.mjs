// Esquema `cerebro-2` de la foto de Cerebro IDC (009): listas cerradas SOLO para los estados
// calculados, rangos, formatos, topes de largo del texto libre y tabla condicional de
// ESPECIFICACION v0.19 §4. Solo datos y formatos; el validador los usa.
// Portable: sin node:, sin estado de módulo.

/**
 * @typedef {Object} Foto
 * @property {string} esquema
 * @property {string} generada
 * @property {Object} cabecera
 * @property {Object} nodos
 * @property {Object[]} eventos
 */

/** Congela un valor y todo lo que contiene. */
function congelar(valor) {
  if (valor !== null && typeof valor === 'object') {
    for (const v of Object.values(valor)) congelar(v);
    Object.freeze(valor);
  }
  return valor;
}

/** Valor constante del campo `esquema`. */
export const ESQUEMA_VERSION = 'cerebro-2';

/** Máximo de eventos en la foto. */
export const EVENTOS_MAX = 200;

/** Tamaño máximo de la foto en bytes UTF-8 (1 MiB). */
export const TAMANO_MAX_BYTES = 1048576;

/** Topes de largo del texto libre (unidades UTF-16) y de las listas. */
export const TOPES = congelar({
  titulo: 300, // títulos de ítem, asuntos de commit, última acción y primera línea de un evento
  texto: 4000, // detalle de eventos (cuerpos de ítem, asuntos de commit); los mensajes entre sesiones no llevan texto
  fecha: 40, // la fecha que escribe el ítem de la BANDEJA
  bandeja: 99, // ítems abiertos con su texto
  nombre: 80, // herramienta de una llamada y nombre visible de un destino sin resolver
});

const ROLES = ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
  'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro'];
const PRODUCTOS = ['pi', 'bi', 'piweb', 'inversiones', 'cerebro'];
const REPOS = ['codigo', 'gestion', 'odin'];
const TAREAS = ['auditoria', 'parte_diario'];
const INTEGRACIONES = ['github', 'google_mcp', 'vps', 'cloudflare', 'telegram'];
/** Quien actúa: una sesión o una tarea programada. */
const ACTORES = [...ROLES, ...TAREAS];

/** Listas cerradas de §4.1. */
export const LISTAS = congelar({
  nodo: ['direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
    'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro', 'github', 'produccion',
    'google_mcp', 'vps', 'cloudflare', 'telegram', 'auditoria', 'parte_diario'],
  rol: ROLES,
  tarea: TAREAS,
  integracion: INTEGRACIONES,
  estado_integracion: ['USADA', 'SIN_USO'],
  estado_rol: ['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA', 'SIN_DATO'],
  estado_general: ['NOMINAL', 'ATENCION', 'FALLA'],
  estado_produccion: ['SANO', 'DEGRADADO', 'CAIDO'],
  tipo_evento: ['MENSAJE', 'CIERRE', 'COMMIT', 'ODIN_SYNC', 'CAIDA', 'RECUPERA', 'SESION_MSG', 'SESION', 'DESPLIEGUE', 'INTEGRACION'],
  repo: [...REPOS, 'cerebro'],
  producto: PRODUCTOS,
  tramo_pendientes: ['0', '1_9', '10_MAS'],
});

/** Rangos enteros [mínimo, máximo] de §4.2. */
export const RANGOS = congelar({
  bandeja_abiertos: [0, 99],
  commits_hoy: [0, 999],
  arriba: [0, 9],
  total: [1, 9],
  cantidad: [1, 99],
});

const DESARROLLOS = ['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro'];
const regla = (valores, nulo) => ({ valores, nulo });
const mensaje = () => ({
  de: regla(ROLES, true), para: regla(ROLES, false),
  repo: regla([], true), producto: regla([], true), cantidad: { nulo: true },
});
const sesion = () => ({
  de: regla(ROLES, false), para: regla([], true),
  repo: regla([], true), producto: regla([], true), cantidad: { nulo: true },
});
const caida = () => ({
  de: regla([], true), para: regla(['produccion'], false),
  repo: regla([], true), producto: regla(PRODUCTOS, false), cantidad: { nulo: true },
});

/** Esquema condicional por tipo de evento (§4.2): valores admitidos y si admite `null`. */
export const CONDICIONAL = congelar({
  MENSAJE: mensaje(),
  CIERRE: mensaje(),
  COMMIT: {
    de: regla(DESARROLLOS, true), para: regla(['github'], false),
    repo: regla(REPOS, false), producto: regla(PRODUCTOS, true), cantidad: { nulo: false },
  },
  ODIN_SYNC: {
    de: regla(['bandeja'], false), para: regla(['github'], false),
    repo: regla([], true), producto: regla([], true), cantidad: { nulo: true },
  },
  CAIDA: caida(),
  RECUPERA: caida(),
  SESION_MSG: { ...sesion(), de: regla(ROLES, true), para: regla(ROLES, true) },
  SESION: { ...sesion(), de: regla(ACTORES, false) },
  INTEGRACION: {
    de: regla(ACTORES, false), para: regla(INTEGRACIONES, false),
    repo: regla([], true), producto: regla(PRODUCTOS, true), cantidad: { nulo: true },
  },
  DESPLIEGUE: {
    de: regla([], true), para: regla([], true),
    repo: regla(['cerebro'], false), producto: regla(['cerebro'], false), cantidad: { nulo: true },
  },
});

const sinTexto = { texto: 'no', detalle: 'no' };

/**
 * Texto libre de cada tipo: `texto` (una linea) y `detalle` (completo). `no`: debe ser null; `opcional`: puede ser null;
 * `requerido`: no puede ser null. PRIVACIDAD (la foto se sirve sin login): ningun texto escrito por una sesion viaja; solo
 * el sha de DESPLIEGUE (patron fijo) lleva `texto`. `herramienta` es de una lista cerrada, `objetivo` solo un numero
 * (PR o issue) y `para_nombre` solo el nombre de un rol.
 */
export const TEXTOS_EVENTO = congelar({
  MENSAJE: sinTexto,
  CIERRE: sinTexto,
  COMMIT: sinTexto,
  ODIN_SYNC: sinTexto,
  CAIDA: sinTexto,
  RECUPERA: sinTexto,
  // mensaje entre sesiones: solo flecha, hora y tipo; el texto NO viaja
  SESION_MSG: { ...sinTexto, para_nombre: 'opcional' },
  // llamada de herramienta de un agente: herramienta de la lista cerrada y, si es un numero, su objetivo
  INTEGRACION: { ...sinTexto, herramienta: 'requerido', objetivo: 'opcional' },
  SESION: sinTexto,
  // sha corto de 12 hex en minuscula, con « · EN PRODUCCIÓN» si es la copia que corre
  DESPLIEGUE: { texto: 'requerido', detalle: 'no', patron: /^[0-9a-f]{12}( · EN PRODUCCIÓN)?$/ },
});

const RE_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
/** La fecha que escribe la BANDEJA: `dd-mm` o `aaaa-mm-dd`, con ` hh:mm` opcional; ningun otro texto. */
const DIA_MES = '(0[1-9]|[12][0-9]|3[01])-(0[1-9]|1[0-2])';
const RE_FECHA_BANDEJA = new RegExp(`^(?:[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])|${DIA_MES})(?: ([01][0-9]|2[0-3]):[0-5][0-9])?$`);
const RE_GENERADA = /^([0-9]{4})-(0[1-9]|1[0-2])-([0-9]{2})T([01][0-9]|2[0-3]):[0-5][0-9]-05:00$/;
const DIAS_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/**
 * ¿Es una hora `HH:MM` válida (00:00 a 23:59)?
 * @param {unknown} valor
 * @returns {boolean}
 */
export function esHora(valor) {
  return typeof valor === 'string' && RE_HORA.test(valor);
}

/**
 * ¿Es la fecha de un ítem de la BANDEJA en uno de sus formatos reales (`dd-mm`, `dd-mm hh:mm`, `aaaa-mm-dd`, `aaaa-mm-dd hh:mm`)?
 * @param {unknown} valor
 * @returns {boolean}
 */
export function esFechaBandeja(valor) {
  return typeof valor === 'string' && RE_FECHA_BANDEJA.test(valor);
}

const esBisiesto = (a) => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;

/**
 * ¿Es una fecha y hora `AAAA-MM-DDTHH:MM-05:00` que existe en el calendario?
 * @param {unknown} valor
 * @returns {boolean}
 */
export function esGenerada(valor) {
  if (typeof valor !== 'string') return false;
  const m = RE_GENERADA.exec(valor);
  if (m === null) return false;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const tope = mes === 2 && esBisiesto(anio) ? 29 : DIAS_MES[mes - 1];
  return dia >= 1 && dia <= tope;
}
