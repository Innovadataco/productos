/**
 * Una linea de transcripcion de sesion (JSONL), en puro: la actividad, lo ultimo que hizo el asistente
 * (su ultimo texto o su ultima herramienta, con su descripcion) y los mensajes entre sesiones
 * (llamadas `SendMessage` y mensajes entrantes con la etiqueta `cross-session-message`).
 * Cerebro-2: el texto sale tal cual, solo con tope de largo.
 */
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';
import { normalizarRol } from './roles.mjs';

const RE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const RE_ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
const RE_ENTRANTE = /<cross-session-message([^>]*)>([\s\S]*?)<\/cross-session-message>/g;
const RE_REMITENTE = /\bfrom-name="([^"]*)"/;
const TIPOS_ACTIVIDAD = new Set(['user', 'assistant']);
const TOLERANCIA_FUTURO_MS = 5 * 60 * 1000;
const MAXIMO_LINEA = 8 * 1024 * 1024;
const CAMPOS_DESCRIPCION = ['description', 'summary', 'command', 'file_path', 'path', 'pattern', 'query', 'url', 'to', 'prompt'];

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textoNoVacio = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** @param {object} bloque `tool_use` @returns {string} `Herramienta · descripcion` (o solo el nombre) */
function accionDeHerramienta(bloque) {
  const entrada = esObjeto(bloque.input) ? bloque.input : {};
  const campo = CAMPOS_DESCRIPCION.find((c) => textoNoVacio(entrada[c]) !== null);
  const nombre = typeof bloque.name === 'string' ? bloque.name : 'herramienta';
  return cortar(campo === undefined ? nombre : `${nombre} · ${entrada[campo]}`, TOPE_TITULO);
}

/** @param {object} bloque @returns {string|null} la accion que representa un bloque del asistente */
function accionDeBloque(bloque) {
  if (!esObjeto(bloque)) return null;
  if (bloque.type === 'text') return textoNoVacio(bloque.text) === null ? null : cortar(bloque.text, TOPE_TITULO);
  return bloque.type === 'tool_use' ? accionDeHerramienta(bloque) : null;
}

/** @param {object} bloque @param {number} ms @returns {object|null} mensaje saliente de un `SendMessage` */
function mensajeSaliente(bloque, ms) {
  const entrada = esObjeto(bloque.input) ? bloque.input : {};
  const para = textoNoVacio(entrada.to);
  const texto = textoNoVacio(entrada.message);
  if (bloque.type !== 'tool_use' || bloque.name !== 'SendMessage' || para === null || texto === null) return null;
  return { ms, de: null, para: cortar(para, TOPE_TITULO), texto: cortar(texto, TOPE_TEXTO), entrante: false };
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
    const remitente = RE_REMITENTE.exec(m[1]);
    salida.push({ ms, de: remitente === null ? null : normalizarRol(remitente[1]), para: null, texto: cortar(cuerpo, TOPE_TEXTO), entrante: true });
  }
  return salida;
}

/** @returns {{accion: string|null, mensajes: object[]}} lo que aporta el contenido de la linea */
function contenidoDeLinea(objeto, ms) {
  if (objeto.isSidechain === true) return { accion: null, mensajes: [] };
  const bloques = bloquesDe(objeto.message?.content);
  if (objeto.type === 'user') {
    const textos = bloques.filter((b) => esObjeto(b) && b.type === 'text' && typeof b.text === 'string');
    return { accion: null, mensajes: textos.flatMap((b) => mensajesEntrantes(b.text, ms)) };
  }
  const acciones = bloques.map(accionDeBloque).filter((a) => a !== null);
  return { accion: acciones.at(-1) ?? null, mensajes: bloques.map((b) => mensajeSaliente(b, ms)).filter((m) => m !== null) };
}

/**
 * @param {string} crudo una linea del JSONL
 * @param {number} ahoraMs
 * @returns {{id: string, ms: number, accion: string|null, mensajes: object[]}|null} `null` si no es actividad valida
 */
export function leerLinea(crudo, ahoraMs) {
  if (typeof crudo !== 'string' || crudo.length === 0 || crudo.length > MAXIMO_LINEA) return null;
  let objeto;
  try {
    objeto = JSON.parse(crudo);
  } catch {
    return null;
  }
  if (!esObjeto(objeto) || !TIPOS_ACTIVIDAD.has(objeto.type)) return null;
  const { sessionId, timestamp } = objeto;
  if (typeof sessionId !== 'string' || !RE_ID.test(sessionId)) return null;
  if (typeof timestamp !== 'string' || !RE_ISO.test(timestamp)) return null;
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms) || ms > ahoraMs + TOLERANCIA_FUTURO_MS) return null;
  return { id: sessionId, ms, ...contenidoDeLinea(objeto, ms) };
}
