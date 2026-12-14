/**
 * Una linea de transcripcion de sesion (JSONL), en puro: la actividad, lo ultimo que hizo el asistente
 * (la herramienta y su objetivo, o su ultima frase), los mensajes entre sesiones (llamadas `SendMessage`
 * con `to`, `summary` y `message`, y mensajes entrantes `cross-session-message`), las llamadas a
 * integraciones (`integraciones.mjs`), si la sesion es una corrida de tarea programada
 * (`<scheduled-task name="...">` al empezar su primer mensaje de usuario) y el nombre que la sesion
 * se puso (`customTitle` o `agentName`). El texto sale tal cual, solo con tope de largo.
 * Una linea corrupta, de otro tipo o fuera de tiempo es `null` y la corrida sigue.
 */
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';
import { normalizarRol } from './roles.mjs';
import { clasificarLlamada, accionDeLlamada } from './integraciones.mjs';

const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const RE_ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
const APERTURA = '<cross-session-message';
const CIERRE = '</cross-session-message>';
const RE_TAREA = /^\s*<scheduled-task\b([^>]*)>/;
const RE_NOMBRE_TAREA = /^[A-Za-z0-9._-]{1,80}$/;
const TIPOS_ACTIVIDAD = new Set(['user', 'assistant']);
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;
/** Tope por linea de transcripcion: 1 MiB (antes 8). Una linea mayor se descarta sin leerla. */
export const MAXIMO_LINEA = 1024 * 1024;
/** Tope del texto que se examina en busca de mensajes entrantes: 64 KiB. */
const MAXIMO_TEXTO_ENTRANTE = 64 * 1024;
const TOPE_NOMBRE = 120;
/** La unica forma de direccion de sesion que se acepta (la de los sockets de las sesiones); otra cosa no se guarda. */
export const RE_DIRECCION = /^uds:\/tmp\/cc-socks\/[0-9]{1,7}\.sock$/;
const RE_CONTROL = /[\x00-\x1f\x7f]/;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textoNoVacio = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const atributo = (atributos, nombre) => new RegExp(`(?:^|\\s)${nombre}="([^"]*)"`).exec(atributos)?.[1] ?? null;
/** @returns {string|null} la direccion si cumple el formato exacto; si no, `null` (nunca el texto crudo) */
const direccionValida = (v) => (typeof v === 'string' && RE_DIRECCION.test(v) ? v : null);
/** @returns {string|null} el nombre visible si cabe en el tope y no tiene saltos ni caracteres de control */
const nombreValido = (v) => (typeof v === 'string' && v.length <= TOPE_NOMBRE && !RE_CONTROL.test(v) ? v : null);

/** @param {object} bloque @param {number} ms @returns {object|null} mensaje saliente de un `SendMessage` */
function mensajeSaliente(bloque, ms) {
  const entrada = esObjeto(bloque.input) ? bloque.input : {};
  const para = textoNoVacio(entrada.to);
  const texto = textoNoVacio(entrada.message);
  if (bloque.type !== 'tool_use' || bloque.name !== 'SendMessage' || para === null || texto === null) return null;
  const resumen = textoNoVacio(entrada.summary);
  // Una direccion no se guarda como nombre: va aparte y solo si cumple el formato; si no, el destino queda sin dato.
  const esDireccion = para.startsWith('uds:');
  const destino = esDireccion ? { para: null, ...(direccionValida(para) === null ? {} : { paraDireccion: para }) } : { para: cortar(para, TOPE_TITULO) };
  return {
    ms, entrante: false, de: null, ...destino, texto: cortar(texto, TOPE_TEXTO), resumen: resumen === null ? null : cortar(resumen, TOPE_TITULO),
  };
}

/** @param {unknown} contenido `message.content` @returns {object[]} bloques (una cadena es un bloque de texto) */
function bloquesDe(contenido) {
  if (typeof contenido === 'string') return [{ type: 'text', text: contenido }];
  return Array.isArray(contenido) ? contenido : [];
}

/**
 * Los mensajes entrantes de un texto, con un recorrido lineal por `indexOf` (sin regex con retroceso) sobre
 * los primeros 64 KiB: una apertura sin cierre corta el recorrido.
 * @param {string} texto @param {number} ms @returns {object[]}
 */
function mensajesEntrantes(texto, ms) {
  const acotado = texto.length > MAXIMO_TEXTO_ENTRANTE ? texto.slice(0, MAXIMO_TEXTO_ENTRANTE) : texto;
  const salida = [];
  let pos = 0;
  for (;;) {
    const ini = acotado.indexOf(APERTURA, pos);
    if (ini === -1) break;
    const finApertura = acotado.indexOf('>', ini + APERTURA.length);
    if (finApertura === -1) break;
    const fin = acotado.indexOf(CIERRE, finApertura + 1);
    if (fin === -1) break;
    pos = fin + CIERRE.length;
    const cuerpo = textoNoVacio(acotado.slice(finApertura + 1, fin).trim());
    if (cuerpo === null) continue;
    const atributos = acotado.slice(ini + APERTURA.length, finApertura);
    const nombre = nombreValido(atributo(atributos, 'from-name'));
    const sesion = atributo(atributos, 'from-session');
    salida.push({
      ms, entrante: true, de: nombre === null ? null : normalizarRol(nombre), para: null, texto: cortar(cuerpo, TOPE_TEXTO),
      deNombre: nombre === null ? null : cortar(nombre, TOPE_NOMBRE), deSesion: sesion !== null && RE_ID.test(sesion) ? sesion : null,
      deDireccion: direccionValida(atributo(atributos, 'from')),
    });
  }
  return salida;
}

/** @returns {string|null} el nombre de la tarea programada si el mensaje de usuario empieza con su etiqueta */
function tareaDe(bloques) {
  const primero = bloques.find((b) => esObjeto(b) && b.type === 'text' && typeof b.text === 'string');
  const m = primero === undefined ? null : RE_TAREA.exec(primero.text);
  const nombre = m === null ? null : atributo(m[1], 'name');
  return nombre !== null && RE_NOMBRE_TAREA.test(nombre) ? nombre : null;
}

const VACIO = Object.freeze({ accion: null, mensajes: [], llamadas: [], tarea: null });

/** @returns {{accion: string|null, mensajes: object[], llamadas: object[], tarea: string|null}} lo que aporta el contenido de la linea */
function contenidoDeLinea(objeto, ms, detalle, dominio) {
  if (objeto.isSidechain === true) return VACIO;
  const bloques = bloquesDe(objeto.message?.content);
  if (objeto.type === 'user') {
    const textos = bloques.filter((b) => esObjeto(b) && b.type === 'text' && typeof b.text === 'string');
    return { ...VACIO, mensajes: textos.flatMap((b) => mensajesEntrantes(b.text, ms)), tarea: tareaDe(bloques) };
  }
  const acciones = [];
  const llamadas = [];
  for (const b of bloques) {
    if (!esObjeto(b)) continue;
    if (b.type === 'text' && textoNoVacio(b.text) !== null) acciones.push(cortar(b.text, TOPE_TITULO));
    if (b.type === 'tool_use') {
      const llamada = { nombre: b.name, entrada: b.input };
      const accion = accionDeLlamada(llamada);
      if (accion !== null) acciones.push(cortar(accion, TOPE_TITULO));
      const integracion = clasificarLlamada(llamada, { detalle, dominio });
      if (integracion !== null) llamadas.push({ ms, ...integracion });
    }
  }
  return {
    ...VACIO, accion: acciones.at(-1) ?? null, llamadas, mensajes: bloques.map((b) => (esObjeto(b) ? mensajeSaliente(b, ms) : null)).filter((m) => m !== null),
  };
}

/** Linea sin actividad que solo trae el nombre de la sesion (`customTitle` o `agentName`). */
function lineaDeNombre(objeto) {
  const nombre = textoNoVacio(objeto.customTitle) ?? textoNoVacio(objeto.agentName);
  const id = objeto.sessionId;
  if (nombre === null || typeof id !== 'string' || !RE_ID.test(id)) return null;
  return { id, ms: null, ...VACIO, nombre: cortar(nombre.trim(), TOPE_NOMBRE) };
}

/**
 * @param {string} crudo una linea del JSONL
 * @param {number} ahoraMs
 * @param {{detalle?: boolean, dominio?: string|null}} [opciones] `detalle`: el interruptor `--integracion-detalle`; `dominio`: el dominio propio de la config
 * @returns {{id: string, ms: number|null, accion: string|null, mensajes: object[], llamadas: object[], tarea: string|null, nombre?: string}|null}
 *   `null` si no es una linea util
 */
export function leerLinea(crudo, ahoraMs, { detalle = false, dominio = null } = {}) {
  if (typeof crudo !== 'string' || crudo.length === 0 || crudo.length > MAXIMO_LINEA) return null;
  let objeto;
  try {
    objeto = JSON.parse(crudo);
  } catch {
    return null;
  }
  if (!esObjeto(objeto)) return null;
  if (!TIPOS_ACTIVIDAD.has(objeto.type)) return lineaDeNombre(objeto);
  const { sessionId, timestamp } = objeto;
  if (typeof sessionId !== 'string' || !RE_ID.test(sessionId)) return null;
  if (typeof timestamp !== 'string' || !RE_ISO.test(timestamp)) return null;
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms) || ms > ahoraMs + TOLERANCIA_FUTURO_MS) return null;
  return { id: sessionId, ms, ...contenidoDeLinea(objeto, ms, detalle, dominio) };
}
