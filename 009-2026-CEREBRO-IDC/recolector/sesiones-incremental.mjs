/**
 * Lector incremental de transcripciones de sesion, para el residente. Todo el estado entra y sale por
 * parametro (nada global): `estadoInicial()` -> `leerArchivos(...)` devuelve un estado nuevo.
 * - Lleva el desplazamiento por archivo y lee solo los bytes nuevos con `fh.read`.
 * - Si el archivo se acorta, lo relee entero; una linea partida espera a la siguiente lectura.
 * - Guarda, por sessionId, la ultima actividad y la ultima accion; y los mensajes entre sesiones de 24 h,
 *   sin duplicar (misma huella del cuerpo, mismo destino y hora a menos de un minuto). Del cuerpo solo se guarda la huella.
 * Funcion pura: `leerLinea`, `aplicarLineas`, `contenidoDe`. Con disco: `leerArchivos`.
 */
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { leerLinea } from './transcripcion.mjs';
import { congelar } from './resultado.mjs';
import { crearResolvedor } from './roles.mjs';
import { unirEnviadoYRecibido, fichaDeCuerpo, claveNormal, CLAVE_EFIMERA } from './mensajes-sesion.mjs';
import { nodoDeTarea } from './tareas.mjs';
import { ultimaPorNodo } from './integraciones.mjs';
import { TOPE_SESIONES_LOG_BYTES, TOPE_CORRIDA_BYTES, VENTANA_EVENTOS_MS } from './constantes.mjs';

export { leerLinea };

const MAXIMO_MENSAJES = 500;
const MAXIMO_LLAMADAS = 1000;
/** Tope de la linea partida que espera a la siguiente lectura: 1 MiB (antes 8), igual al tope por linea. */
const MAXIMO_PENDIENTE = 1024 * 1024;
const AVISO_LECTURA = 'aviso: no se pudo leer una transcripcion de sesion';
const SIN_BYTES = Buffer.alloc(0);

/** @returns {{archivos: object, sesiones: object, mensajes: object[], llamadas: object[], nombres: object}} estado vacio */
export function estadoInicial() {
  return congelar({ archivos: {}, sesiones: {}, mensajes: [], llamadas: [], nombres: {} });
}

/** Un mismo mensaje leido dos veces (el archivo se acorto y se releyo, o el mismo `tool_use` en dos lineas) no se guarda dos veces. */
const claveMensaje = (m) => (m.idUso == null
  ? JSON.stringify([m.sesion, m.entrante, m.ms, m.clave])
  // El mismo `tool_use` (mismo id, destino y cuerpo) visto en otra linea o archivo es el mismo envio, aunque cambie la hora o la sesion.
  : JSON.stringify(['uso', m.idUso, m.clave, m.para ?? null, m.paraDireccion ?? null, m.paraSesion ?? null]));

/** Una llamada leida dos veces (mismo instante, sesion, nodo, herramienta y objetivo) no se guarda dos veces. */
const claveLlamada = (l) => JSON.stringify([l.sesion, l.ms, l.para, l.herramienta, l.objetivo]);

/**
 * El mensaje tal como se guarda: sin su cuerpo (`texto`), solo con su ficha de union (huella, largo y, si es
 * recibido, huellas de prefijos). El cuerpo vive aqui lo que dura esta llamada.
 * @param {object} m mensaje recien leido, con `texto`
 */
export function sinCuerpo({ texto, ...resto }, clave = CLAVE_EFIMERA) {
  return { ...resto, ...fichaDeCuerpo(texto, { entrante: resto.entrante, clave }) };
}

export function unirMensajes(previos, nuevos, desde) {
  const lista = [...previos];
  const vistas = new Set(lista.map(claveMensaje));
  for (const n of nuevos) {
    const clave = claveMensaje(n);
    if (!vistas.has(clave)) { vistas.add(clave); lista.push(n); }
  }
  return lista.filter((m) => m.ms >= desde).sort((a, b) => b.ms - a.ms).slice(0, MAXIMO_MENSAJES);
}

/** Las senales de etapa de la sesion (`etapa|proyecto` -> ultima hora), con las de una linea nueva. */
function etapasActualizadas(previas, senales, ms) {
  if (senales === undefined) return previas;
  const etapas = { ...previas };
  for (const { etapa, proyecto } of senales) {
    const clave = `${etapa}|${proyecto ?? '-'}`;
    etapas[clave] = Math.max(etapas[clave] ?? 0, ms);
  }
  return etapas;
}

/** La ultima llamada de la sesion: la de la linea si no es mas vieja que la guardada. */
function ultimaActualizada(previa, ultima, ms) {
  return ultima !== undefined && ms >= (previa?.ms ?? 0) ? { ms, ...ultima } : previa;
}

/** Actualiza una sesion con una linea leida: la actividad mas nueva, la accion mas nueva, su carpeta, su tarea y su nombre. */
function sesionActualizada(previa, linea, carpeta) {
  const ms = linea.ms ?? 0;
  const accion = linea.accion !== null && ms >= (previa?.accion?.ms ?? 0) ? { ms, texto: linea.accion } : (previa?.accion ?? null);
  const etapas = etapasActualizadas(previa?.etapas, linea.senales, ms);
  const ultima = ultimaActualizada(previa?.ultima, linea.ultima, ms);
  return {
    ms: Math.max(previa?.ms ?? 0, ms),
    accion,
    carpeta: previa?.carpeta ?? carpeta ?? null,
    tarea: previa?.tarea ?? linea.tarea ?? null,
    titulo: linea.nombre ?? previa?.titulo ?? null,
    ...(etapas === undefined ? {} : { etapas }),
    ...(ultima === undefined ? {} : { ultima }),
  };
}

/**
 * Aplica lineas ya cortadas a un estado y devuelve otro nuevo. Se guardan todas las sesiones, tengan rol
 * o no: el rol se resuelve al leer (`contenidoDe`), con las lineas ROL o deduciendolo.
 * @param {object} estado
 * @param {string[]} lineas
 * @param {{ahoraMs: number, carpeta?: string|null, detalle?: boolean, dominio?: string|null}} opciones
 * @returns {object} estado nuevo (congelado)
 */
export function aplicarLineas(estado, lineas, { ahoraMs, carpeta = null, detalle = false, dominio = null }) {
  const sesiones = { ...estado.sesiones };
  const nombres = { ...estado.nombres };
  const mensajes = [];
  const llamadas = [];
  for (const crudo of lineas) {
    const linea = leerLinea(crudo, ahoraMs, { detalle, dominio });
    if (linea === null) continue;
    sesiones[linea.id] = sesionActualizada(sesiones[linea.id], linea, carpeta);
    for (const m of linea.mensajes) {
      mensajes.push(sinCuerpo({ ...m, sesion: linea.id }, estado.claveUnion));
      if (m.entrante && m.deSesion !== null && m.deNombre !== null) nombres[m.deSesion] = m.deNombre;
    }
    for (const l of linea.llamadas) llamadas.push({ ...l, sesion: linea.id });
  }
  const previasLlamadas = new Set(estado.llamadas.map(claveLlamada));
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  return congelar({
    ...(estado.claveUnion === undefined ? {} : { claveUnion: estado.claveUnion }),
    archivos: estado.archivos,
    sesiones,
    mensajes: unirMensajes(estado.mensajes, mensajes, desde),
    llamadas: [...estado.llamadas, ...llamadas.filter((l) => !previasLlamadas.has(claveLlamada(l)))].filter((l) => l.ms >= desde).sort((a, b) => b.ms - a.ms).slice(0, MAXIMO_LLAMADAS),
    nombres,
  });
}

/**
 * Lo que la foto necesita del estado: por rol, la actividad, la ultima accion y si el rol se dedujo;
 * los mensajes entre sesiones (el enviado y el recibido, unidos una sola vez); las llamadas a
 * integraciones; y las tareas programadas.
 * @param {object} estado
 * @param {{roles: Map<string, string>, ahoraMs: number}} opciones `roles`: sesion -> rol de las lineas ROL
 */
export function contenidoDe(estado, { roles, ahoraMs }) {
  const resolver = crearResolvedor(estado, roles);
  const actividad = {};
  const acciones = {};
  const deducidos = {};
  const tareas = {};
  for (const [id, s] of Object.entries(estado.sesiones)) {
    const tarea = nodoDeTarea(s.tarea);
    if (s.tarea != null) {
      if (tarea !== null && s.ms > (tareas[tarea]?.ms ?? 0)) tareas[tarea] = { ms: s.ms, accion: s.accion };
      continue;
    }
    const { rol, deducido } = resolver(id);
    if (rol === null || s.ms === 0) continue;
    if (s.ms > (actividad[rol] ?? 0)) { actividad[rol] = s.ms; deducidos[rol] = deducido; }
    if (s.accion !== null && s.accion.ms > (acciones[rol]?.ms ?? 0)) acciones[rol] = s.accion;
  }
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  const llamadas = estado.llamadas.filter((l) => l.ms >= desde).map((l) => ({ ...l, de: resolver(l.sesion).rol }));
  return congelar({
    actividad, acciones, deducidos, tareas, llamadas, integraciones: ultimaPorNodo(llamadas),
    mensajes: unirEnviadoYRecibido(estado.mensajes.filter((m) => m.ms >= desde), resolver, claveNormal, estado.claveUnion ?? CLAVE_EFIMERA),
  });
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

/** Otro inodo, o el mismo tamano con otra hora de modificacion: el archivo se reescribio y no se puede seguir por desplazamiento. */
function reescrito(previo, st) {
  if (previo.ino === undefined || previo.ino === null) return false;
  return st.ino !== previo.ino || (st.size === previo.desplazamiento && st.mtimeMs !== previo.mtimeMs);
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
    const acortado = previo === undefined || st.size < previo.desplazamiento || reescrito(previo, st);
    let desde = acortado ? 0 : previo.desplazamiento;
    let pendiente = acortado ? SIN_BYTES : previo.pendiente;
    const cola = st.size - desde > maximoBytes;
    if (cola) { desde = st.size - maximoBytes; pendiente = SIN_BYTES; }
    const nuevo = await leerRango(manejador, desde, st.size - desde);
    const partido = partir(Buffer.concat([pendiente, nuevo]), cola, desde + nuevo.length);
    return { ok: true, leidos: nuevo.length, lineas: partido.lineas, archivo: { ...partido.archivo, ino: st.ino, mtimeMs: st.mtimeMs } };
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
 * fallido y no detiene a los demas. Tres topes: por archivo (`maximoBytes`, solo la cola de uno enorme),
 * por linea (`MAXIMO_LINEA`, la que se pasa se descarta) y por corrida (`maximoCorrida`: al pasarlo, los
 * archivos que faltan quedan para la corrida siguiente, con su desplazamiento intacto).
 * @param {{estado: object, archivos: string[], ahoraMs: number, maximoBytes?: number, maximoCorrida?: number, detalle?: boolean, dominio?: string|null, registrar?: (linea: string) => void}} datos
 *   `registrar` recibe la linea fija de una transcripcion ilegible (por omision, stderr).
 * @returns {Promise<{estado: object, fallidas: number, leidos: number, pendientes: number}>}
 */
export async function leerArchivos({
  estado, archivos, ahoraMs, maximoBytes = TOPE_SESIONES_LOG_BYTES, maximoCorrida = TOPE_CORRIDA_BYTES, detalle = false, dominio = null,
  registrar = (linea) => { process.stderr.write(`${linea}\n`); },
}) {
  let actual = estado;
  const registro = { ...estado.archivos };
  let fallidas = 0;
  let leidos = 0;
  let pendientes = 0;
  for (const ruta of archivos) {
    if (leidos >= maximoCorrida) { pendientes += 1; continue; }
    const r = await leerNuevo(ruta, registro[ruta], maximoBytes);
    if (!r.ok) {
      fallidas += 1;
      registrar(AVISO_LECTURA);
      continue;
    }
    leidos += r.leidos;
    registro[ruta] = r.archivo;
    actual = aplicarLineas(actual, r.lineas, { ahoraMs, carpeta: path.basename(path.dirname(ruta)), detalle, dominio });
  }
  return { estado: congelar({ ...actual, archivos: registro }), fallidas, leidos, pendientes };
}
