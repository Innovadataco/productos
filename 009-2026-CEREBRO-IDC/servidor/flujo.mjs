// Formato de los mensajes del flujo de eventos (SSE): puro, sin estado. Cada mensaje es un solo búfer
// que el canal arma una vez y escribe a todos los clientes.
const ID_VALIDO = /^(0|[1-9][0-9]{0,14})$/;
/** Último id: 15 dígitos. Al pasarlo la secuencia vuelve a 0 y el canal manda una foto completa. */
export const ID_MAX = 10 ** 15 - 1;
const SALTO_REAL = /[\r\n]/;

/** Ping de mantenimiento: sin `id`, para que no mueva el `Last-Event-ID` del cliente. */
export const PING = Buffer.from('event: ping\ndata: 0\n\n');

/**
 * El mensaje `evento` con su id y el JSON en UNA línea `data`. Un salto de línea real en el JSON
 * (que partiría el mensaje y dejaría inyectar otro evento) o un id fuera de lista cerrada lanzan un
 * error fijo, sin el valor que lo causó.
 */
function mensaje(evento, id, json) {
  if (typeof id !== 'number' || !ID_VALIDO.test(String(id))) throw new Error('id inválido');
  if (typeof json !== 'string' || json === '' || SALTO_REAL.test(json)) throw new Error('json inválido');
  return Buffer.from(`event: ${evento}\nid: ${id}\ndata: ${json}\n\n`);
}

export const mensajeFoto = (id, json) => mensaje('foto', id, json);
export const mensajeDelta = (id, json) => mensaje('delta', id, json);

/** Escribe el búfer; false si hay contrapresión (o la respuesta ya no se puede escribir): quien llama decide. */
export function escribir(res, buffer) {
  if (res.destroyed || res.writableEnded) return false;
  return res.write(buffer);
}
