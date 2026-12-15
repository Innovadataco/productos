/**
 * Direcciones de sesion e ids `local_`: el UNICO punto donde se reconocen y se validan. Quien muestra o guarda un
 * destinatario (el nombre del mensaje, la accion «SendMessage · …», `paraDireccion`) importa de aqui.
 */

/** La unica forma de direccion de sesion que se acepta (la de los sockets de las sesiones); otra cosa no se guarda. */
export const RE_DIRECCION = /^uds:\/tmp\/cc-socks\/[0-9]{1,7}\.sock$/;
/** El id de una sesion de la app (`local_...`): la unica forma que se guarda como destino de un envio; el id nunca se muestra. */
export const RE_SESION_LOCAL = /^local_[A-Za-z0-9_-]{1,58}$/;
const RE_DIRECCION_O_SESION = /(?:uds:|local_)/i;
/** Un UUID con o sin guiones, en mayusculas o minusculas, en cualquier posicion. */
const FORMA_UUID = '[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}';
const RE_UUID_EN_TEXTO = new RegExp(FORMA_UUID, 'i');
const RE_PREFIJO_MCP_UUID = new RegExp(`mcp__${FORMA_UUID}__`, 'gi');
const RE_UUID_TODOS = new RegExp(FORMA_UUID, 'gi');

/** @returns {boolean} si el texto es (o contiene) una direccion de sesion, un id `local_` o un UUID, en cualquier posicion */
export const esDireccionOSesion = (texto) => typeof texto === 'string' && (RE_DIRECCION_O_SESION.test(texto) || RE_UUID_EN_TEXTO.test(texto));

/** @returns {string} el texto sin el prefijo `mcp__<uuid>__` ni ningun UUID suelto, en cualquier posicion */
export const quitarUuid = (texto) => texto.replace(RE_PREFIJO_MCP_UUID, '').replace(RE_UUID_TODOS, '');

/** @returns {string|null} la direccion si cumple el formato exacto (sin recortar ni normalizar); si no, `null` (nunca el texto crudo) */
export const direccionValida = (v) => (typeof v === 'string' && RE_DIRECCION.test(v) ? v : null);

/** @returns {boolean} si el valor es un id `local_` con la forma exacta (sin recortar ni normalizar) */
export const sesionLocalValida = (v) => typeof v === 'string' && RE_SESION_LOCAL.test(v);

// Con `.sock`, o, si el tope de largo de la lectura cortó la ruta antes (`uds:/tmp/cc-socks/…`), hasta el fin de la palabra.
const RE_SOCKET_EN_TEXTO = /(?:uds:)?\/tmp\/cc-socks(?:\/[^\s"'`]*?\.sock|[^\s"'`]*)/gi;
const RE_SESION_EN_TEXTO = /local_[0-9a-z_-]{6,}/gi;
// Fragmentos que deja el tope de largo de la lectura: solo al FINAL del texto (antes de la marca de corte `…`, si hay).
const RE_SESION_CORTADA_AL_FINAL = /local_[0-9a-z_-]{1,5}(?=…?$)/i;
const RE_UUID_CORTADO_AL_FINAL = /(?<![0-9a-f-])[0-9a-f]{8}-[0-9a-f-]*(?=…?$)/i;
const RE_UUID_CON_GUIONES = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * El UNICO punto de las mascaras de la foto: en el texto libre, un socket (con o sin `uds:`) sale «[dirección]»,
 * un id `local_` de 6 o mas caracteres «[sesión]» y un UUID con guiones «[conector]». Se aplica al armar los eventos,
 * ANTES del tope de largo; un fragmento de id o de UUID que el tope de la lectura dejo al final del texto tambien se enmascara. Dominios, sha y hexadecimales sin guiones no se tocan.
 * @param {unknown} texto
 * @returns {unknown} el texto enmascarado; lo que no es texto pasa igual
 */
export const enmascararTexto = (texto) => (typeof texto !== 'string' ? texto : texto
  .replace(RE_SOCKET_EN_TEXTO, '[dirección]')
  .replace(RE_SESION_EN_TEXTO, '[sesión]')
  .replace(RE_UUID_CON_GUIONES, '[conector]')
  .replace(RE_SESION_CORTADA_AL_FINAL, '[sesión]')
  .replace(RE_UUID_CORTADO_AL_FINAL, '[conector]'));
