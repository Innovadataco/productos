// Esquema cerrado de la foto de Cerebro IDC (009): listas, rangos, formatos y tabla
// condicional de ESPECIFICACION §4. Solo datos y formatos; el validador los usa.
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
export const ESQUEMA_VERSION = 'cerebro-1';

/** Máximo de eventos en la foto. */
export const EVENTOS_MAX = 50;

const ROLES = ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
  'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro'];
const PRODUCTOS = ['pi', 'bi', 'piweb', 'inversiones', 'cerebro'];
const REPOS = ['codigo', 'gestion', 'odin'];

/** Listas cerradas de §4.1. */
export const LISTAS = congelar({
  nodo: ['direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv',
    'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro', 'github', 'produccion'],
  rol: ROLES,
  estado_rol: ['TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN_PAUSA', 'SIN_DATO'],
  estado_general: ['NOMINAL', 'ATENCION', 'FALLA'],
  estado_produccion: ['SANO', 'DEGRADADO', 'CAIDO'],
  tipo_evento: ['MENSAJE', 'CIERRE', 'COMMIT', 'ODIN_SYNC', 'CAIDA', 'RECUPERA'],
  repo: REPOS,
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
});

const RE_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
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
