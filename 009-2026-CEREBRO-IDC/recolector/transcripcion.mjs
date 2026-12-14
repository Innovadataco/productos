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
const RE_ENTRANTE = /<cross-session-message([^>]*)>([\s\S]*?)<\/cross-session-message>/g;
const RE_TAREA = /^\s*<scheduled-task\b([^>]*)>/;
const RE_NOMBRE_TAREA = /^[A-Za-z0-9._-]{1,80}$/;
const TIPOS_ACTIVIDAD = new Set(['user', 'assistant']);
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;
export const MAXIMO_LINEA = 8 * 1024 * 1024;
const TOPE_NOMBRE = 120;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textoNoVacio = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const atributo = (atributos, nombre) => new RegExp(`(?:^|\\s)${nombre}="([^"]*)"`).exec(atributos)?.[1] ?? null;

/** @param {object} bloque @param {number} ms @returns {object|null} mensaje saliente de un `SendMessage` */
function mensajeSaliente(bloque, ms) {
  const entrada = esObjeto(bloque.input) ? bloque.input : {};
  const para = textoNoVacio(entrada.to);
  const texto = textoNoVacio(entrada.message);
  if (bloque.type !== 'tool_use' || bloque.name !== 'SendMessage' || para === null || texto === null) return null;
  const resumen = textoNoVacio(entrada.summary);
  return {
    ms, entrante: false, de: null, para: cortar(para, TOPE_TITULO), texto: cortar(texto, TOPE_TEXTO), resumen: resumen === null ? null : cortar(resumen, TOPE_TITULO),
  };
}

/** @param {unknown} contenido `message.content` @returns {object[]} bloques (una cadena es un bloque de texto) */
function bloquesDe(contenido) {
  if (typeof contenido === 'string') return [{ type: 'text', text: contenido }];
  return Array.isArray(contenido) ? contenido : [];
}

/** @param {string} texto @param {number} ms @returns {object[]} mensajes entrantes dentro de un texto */
function mensajesEntrantes(texto, ms) {
  const salida = [];
  for (const m of texto.matchAll(RE_ENTRANTE)) {
    const cuerpo = textoNoVacio(m[2].trim());
    if (cuerpo === null) continue;
    const nombre = atributo(m[1], 'from-name');
    const sesion = atributo(m[1], 'from-session');
    salida.push({
      ms, entrante: true, de: nombre === null ? null : normalizarRol(nombre), para: null, texto: cortar(cuerpo, TOPE_TEXTO),
      deNombre: nombre === null ? null : cortar(nombre, TOPE_NOMBRE), deSesion: sesion !== null && RE_ID.test(sesion) ? sesion : null,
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
function contenidoDeLinea(objeto, ms, detalle) {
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
      const integracion = clasificarLlamada(llamada, { detalle });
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
 * @param {{detalle?: boolean}} [opciones] `detalle`: el interruptor `--integracion-detalle`
 * @returns {{id: string, ms: number|null, accion: string|null, mensajes: object[], llamadas: object[], tarea: string|null, nombre?: string}|null}
 *   `null` si no es una linea util
 */
export function leerLinea(crudo, ahoraMs, { detalle = false } = {}) {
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
  return { id: sessionId, ms, ...contenidoDeLinea(objeto, ms, detalle) };
}
