// @ts-check
/**
 * Tabla propia de la página: los roles de la lista cerrada del contrato (en el orden en que se apilan), su nombre visible y su
 * clase de color, y los 4 tipos de token. Los nombres no vienen del archivo: la página decide cómo se llama cada rol.
 */

/** @typedef {Readonly<{id: string, nombre: string, clase: string}>} Rol */

/** @type {readonly Rol[]} */
export const ROLES = Object.freeze([
  ['lider', 'Líder de Fábrica'], ['ceo_idc', 'CEO IDC'], ['fabrica_pi', 'Fábrica PI'], ['fabrica_inv', 'Fábrica Inv'], ['fabrica_cerebro', 'Fábrica Cerebro'],
  ['desarrollo_pi', 'Desarrollo PI'], ['desarrollo_inv', 'Desarrollo Inv'], ['desarrollo_cerebro', 'Desarrollo Cerebro'], ['otras', 'Otras'],
].map(([id, nombre]) => Object.freeze({ id, nombre, clase: `rol-${id}` })));

/** Los ids de rol de la lista cerrada. */
export const IDS_ROL = Object.freeze(ROLES.map((r) => r.id));

/** Los 4 tipos de token, en el orden del contrato: salida, entrada, caché escrita, caché leída. */
export const TIPOS = Object.freeze([
  ['salida', 'Salida (escritos)'], ['entrada', 'Entrada nueva'], ['cache_escrita', 'Escritura de caché'], ['cache_leida', 'Lectura de caché'],
].map(([id, nombre]) => Object.freeze({ id, nombre, clase: `tk-c-${id}` })));

/** Posición de la caché leída entre los tipos (la que quita «Sin lectura de caché»). */
export const TIPO_CACHE_LEIDA = TIPOS.length - 1;

/** @param {string} id @returns {Rol | undefined} */
export const rolDe = (id) => ROLES.find((r) => r.id === id);

/** Orden en que se apila la barra de tipos: caché leída, escrita, salida y entrada (como el boceto). */
export const ORDEN_BARRA = Object.freeze([3, 2, 0, 1]);
