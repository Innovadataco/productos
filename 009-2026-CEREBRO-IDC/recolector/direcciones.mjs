/**
 * Direcciones de sesion e ids `local_`: el UNICO punto donde se reconocen y se validan. Quien muestra o guarda un
 * destinatario (el nombre del mensaje, la accion «SendMessage · …», `paraDireccion`) importa de aqui.
 */

/** La unica forma de direccion de sesion que se acepta (la de los sockets de las sesiones); otra cosa no se guarda. */
export const RE_DIRECCION = /^uds:\/tmp\/cc-socks\/[0-9]{1,7}\.sock$/;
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
