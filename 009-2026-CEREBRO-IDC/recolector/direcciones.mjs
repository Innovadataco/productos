/**
 * Direcciones de sesion e ids `local_`: el UNICO punto donde se reconocen y se validan. Quien muestra o guarda un
 * destinatario (el nombre del mensaje, la accion «SendMessage · …», `paraDireccion`) importa de aqui.
 */

/** La unica forma de direccion de sesion que se acepta (la de los sockets de las sesiones); otra cosa no se guarda. */
export const RE_DIRECCION = /^uds:\/tmp\/cc-socks\/[0-9]{1,7}\.sock$/;
const RE_DIRECCION_O_SESION = /^\s*(?:uds:|local_)/i;

/** @returns {boolean} si el texto es (o parece) una direccion de sesion o un id `local_`: mayusculas, espacios y saltos al inicio incluidos */
export const esDireccionOSesion = (texto) => typeof texto === 'string' && RE_DIRECCION_O_SESION.test(texto);

/** @returns {string|null} la direccion si cumple el formato exacto (sin recortar ni normalizar); si no, `null` (nunca el texto crudo) */
export const direccionValida = (v) => (typeof v === 'string' && RE_DIRECCION.test(v) ? v : null);
