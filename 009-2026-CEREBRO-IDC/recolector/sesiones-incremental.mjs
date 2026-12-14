/**
 * Lector incremental de transcripciones de sesion, para el residente. Todo el estado entra y sale por
 * parametro (nada global): `estadoInicial()` -> `leerArchivos(...)` devuelve un estado nuevo.
 * - Lleva el desplazamiento por archivo y lee solo los bytes nuevos con `fh.read`.
 * - Si el archivo se acorta, lo relee entero; una linea partida espera a la siguiente lectura.
 * - Guarda, por sessionId, la ultima actividad y la ultima accion; y los mensajes entre sesiones de 24 h,
 *   sin duplicar (mismo texto, mismo destino y hora a menos de un minuto).
 * Funcion pura: `leerLinea`, `aplicarLineas`, `contenidoDe`. Con disco: `leerArchivos`.
 */
import { abrirRegular } from './lectura.mjs';
import { leerLinea } from './transcripcion.mjs';
import { congelar } from './resultado.mjs';
import { normalizarRol, limpiarTexto } from './roles.mjs';
import { NOMBRE_ROL, TOPE_SESIONES_LOG_BYTES, VENTANA_EVENTOS_MS } from './constantes.mjs';

export { leerLinea };

const MAXIMO_MENSAJES = 500;
const MAXIMO_PENDIENTE = 8 * 1024 * 1024;
const MISMO_MENSAJE_MS = 60 * 1000;
const SIN_BYTES = Buffer.alloc(0);

/** @returns {{archivos: object, sesiones: object, mensajes: object[]}} estado vacio */
export function estadoInicial() {
  return congelar({ archivos: {}, sesiones: {}, mensajes: [] });
}

const claveDestino = (para) => normalizarRol(para) ?? limpiarTexto(para);

/** Dos mensajes son el mismo si dicen lo mismo, al mismo destino, con la hora a menos de un minuto. */
const mismo = (a, b) => a.texto === b.texto && claveDestino(a.para) === claveDestino(b.para)
  && Math.abs(a.ms - b.ms) <= MISMO_MENSAJE_MS;

/** Al unir dos copias del mismo mensaje se conserva la que sabe quien lo envia. */
const fusionar = (a, b) => (a.de !== null || b.de === null ? a : { ...a, de: b.de });

/**
 * @param {object} mensaje con `entrante`
 * @param {string} rol rol de la sesion cuyo archivo lo contiene
 * @returns {{ms: number, de: string|null, para: string, texto: string}}
 */
function completar({ ms, de, para, texto, entrante }, rol) {
  return entrante ? { ms, de, para: NOMBRE_ROL[rol], texto } : { ms, de: rol, para, texto };
}

function unirMensajes(previos, nuevos, desde) {
  const lista = [...previos];
  for (const n of nuevos) {
    const i = lista.findIndex((m) => mismo(m, n));
    if (i === -1) lista.push(n);
    else lista[i] = fusionar(lista[i], n);
  }
  return lista.filter((m) => m.ms >= desde).sort((a, b) => b.ms - a.ms).slice(0, MAXIMO_MENSAJES);
}

/** Actualiza una sesion con una linea leida: la actividad mas nueva y la accion mas nueva. */
function sesionActualizada(previa, linea) {
  const accion = linea.accion !== null && linea.ms >= (previa?.accion?.ms ?? 0) ? { ms: linea.ms, texto: linea.accion } : (previa?.accion ?? null);
  return { ms: Math.max(previa?.ms ?? 0, linea.ms), accion };
}

/**
 * Aplica lineas ya cortadas a un estado y devuelve otro nuevo. Las sesiones sin rol se ignoran.
 * @param {object} estado
 * @param {string[]} lineas
 * @param {{roles: Map<string, string>, ahoraMs: number}} opciones
 * @returns {object} estado nuevo (congelado)
 */
export function aplicarLineas(estado, lineas, { roles, ahoraMs }) {
  const sesiones = { ...estado.sesiones };
  const nuevos = [];
  for (const crudo of lineas) {
    const linea = leerLinea(crudo, ahoraMs);
    const rol = linea === null ? undefined : roles.get(linea.id);
    if (linea === null || rol === undefined) continue;
    sesiones[linea.id] = sesionActualizada(sesiones[linea.id], linea);
    nuevos.push(...linea.mensajes.map((m) => completar(m, rol)));
  }
  const mensajes = unirMensajes(estado.mensajes, nuevos, ahoraMs - VENTANA_EVENTOS_MS);
  return congelar({ archivos: estado.archivos, sesiones, mensajes });
}

/**
 * Lo que la foto necesita del estado.
 * @param {object} estado
 * @param {{roles: Map<string, string>, ahoraMs: number}} opciones
 * @returns {{actividad: Record<string, number>, acciones: Record<string, {ms: number, texto: string}>, mensajes: object[]}}
 */
export function contenidoDe(estado, { roles, ahoraMs }) {
  const actividad = {};
  const acciones = {};
  for (const [id, s] of Object.entries(estado.sesiones)) {
    const rol = roles.get(id);
    if (rol === undefined) continue;
    if (s.ms > (actividad[rol] ?? 0)) actividad[rol] = s.ms;
    if (s.accion !== null && s.accion.ms > (acciones[rol]?.ms ?? 0)) acciones[rol] = s.accion;
  }
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  return congelar({ actividad, acciones, mensajes: estado.mensajes.filter((m) => m.ms >= desde) });
}

/** Lee `largo` bytes desde `desde`, hasta el fin de lo que haya. */
async function leerRango(manejador, desde, largo) {
  const buffer = Buffer.alloc(largo);
  let total = 0;
  while (total < largo) {
    const { bytesRead } = await manejador.read(buffer, total, largo - total, desde + total);
    if (bytesRead === 0) break;
    total += bytesRead;
  }
  return buffer.subarray(0, total);
}

/**
 * Lo nuevo de un archivo: desde su desplazamiento, o desde cero si se acorto; solo la cola si es enorme.
 * @returns {Promise<{ok: boolean, lineas?: string[], archivo?: object, leidos?: number}>}
 */
async function leerNuevo(ruta, previo, maximoBytes) {
  const abierto = await abrirRegular(ruta);
  if (!abierto.ok) return { ok: false };
  const { manejador, st } = abierto.valor;
  try {
    const acortado = previo === undefined || st.size < previo.desplazamiento;
    let desde = acortado ? 0 : previo.desplazamiento;
    let pendiente = acortado ? SIN_BYTES : previo.pendiente;
    const cola = st.size - desde > maximoBytes;
    if (cola) { desde = st.size - maximoBytes; pendiente = SIN_BYTES; }
    const nuevo = await leerRango(manejador, desde, st.size - desde);
    return { ok: true, leidos: nuevo.length, ...partir(Buffer.concat([pendiente, nuevo]), cola, desde + nuevo.length) };
  } catch {
    return { ok: false };
  } finally {
    await manejador.close().catch(() => {});
  }
}

/** Parte los bytes en lineas completas; lo que queda tras el ultimo salto espera a la proxima lectura. */
function partir(datos, saltarPrimera, desplazamiento) {
  const inicio = saltarPrimera ? datos.indexOf(0x0a) + 1 : 0;
  const util = saltarPrimera && inicio === 0 ? SIN_BYTES : datos.subarray(inicio);
  const ultimo = util.lastIndexOf(0x0a);
  const completas = ultimo === -1 ? SIN_BYTES : util.subarray(0, ultimo);
  const resto = ultimo === -1 ? util : util.subarray(ultimo + 1);
  return {
    lineas: completas.length === 0 ? [] : completas.toString('utf8').split('\n'),
    archivo: { desplazamiento, pendiente: resto.length > MAXIMO_PENDIENTE ? SIN_BYTES : Buffer.from(resto) },
  };
}

/**
 * Lee lo nuevo de cada archivo y devuelve el estado nuevo. Un archivo que no se puede leer cuenta como
 * fallido y no detiene a los demas.
 * @param {{estado: object, archivos: string[], roles: Map<string, string>, ahoraMs: number, maximoBytes?: number}} datos
 * @returns {Promise<{estado: object, fallidas: number, leidos: number}>}
 */
export async function leerArchivos({ estado, archivos, roles, ahoraMs, maximoBytes = TOPE_SESIONES_LOG_BYTES }) {
  let actual = estado;
  const registro = { ...estado.archivos };
  let fallidas = 0;
  let leidos = 0;
  for (const ruta of archivos) {
    const r = await leerNuevo(ruta, registro[ruta], maximoBytes);
    if (!r.ok) { fallidas += 1; continue; }
    leidos += r.leidos;
    registro[ruta] = r.archivo;
    actual = aplicarLineas(actual, r.lineas, { roles, ahoraMs });
  }
  return { estado: congelar({ archivos: registro, sesiones: actual.sesiones, mensajes: actual.mensajes }), fallidas, leidos };
}
