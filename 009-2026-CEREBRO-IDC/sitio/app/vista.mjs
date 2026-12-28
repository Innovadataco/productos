// @ts-check
/**
 * Modelo de pantalla puro: `armarVista(foto, ahoraMs)`.
 * No toca el DOM ni muta la foto. Un valor fuera de las tablas da `{ok: false}`
 * sin repetir el valor (FORMA §1, §8; ESPECIFICACION §6).
 */
import { leerGenerada, esVieja, esAdelantada } from './hora.mjs';
import {
  ESTADO_GENERAL, ESTADO_ROL, ESTADO_PRODUCCION, ODIN_PENDIENTES, FIJOS, TEXTOS_FIJOS,
} from './textos.mjs';
import { celda, esEntero, tieneClaves, buscar } from './util.mjs';
import { RANGOS } from '../esquema/esquema.mjs';
import { armarConsola, armarMensajes, armarBandeja } from './consola.mjs';
import { estadoBarra, SIN_DATOS_MS } from './barra.mjs';
import { armarGrafo } from './grafo-modelo.mjs';
import { cerrarFoto } from './sin-texto.mjs';

/** @typedef {Readonly<{texto: string, color: string}>} Celda */

const RECHAZO = Object.freeze({ ok: false });
const ESQUEMA = 'cerebro-2';
const FORMATO_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Roles con sesión, en el orden de la cuadrícula de FORMA §4. */
const ROLES = Object.freeze([
  'ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi',
  'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro',
]);

/** Orden de la cuadrícula, fila por fila (FORMA §4 y §9). */
const ORDEN_NODOS = Object.freeze([
  'direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi',
  'github', 'fabrica_inv', 'desarrollo_inv',
  'produccion', 'fabrica_cerebro', 'desarrollo_cerebro',
]);

/**
 * @param {Record<string, unknown>} cab
 * @returns {{estado: Celda, bandeja: Celda, odin: Celda} | null}
 */
function armarCabecera(cab) {
  const estado = buscar(ESTADO_GENERAL, cab.estado_general);
  const n = cab.bandeja_abiertos;
  if (estado === undefined || !esEntero(n, ...RANGOS.bandeja_abiertos)) return null;
  const odin = armarOdin(cab);
  if (odin === null) return null;
  const bandeja = n === 0 ? FIJOS.bandejaAlDia : celda(n === 1 ? '1 abierto' : `${n} abiertos`, 'c-ambar');
  return { estado, bandeja, odin };
}

/**
 * @param {Record<string, unknown>} cab
 * @returns {Celda | null}
 */
function armarOdin(cab) {
  const hora = cab.odin_ultima_sync;
  const horaValida = hora === null || (typeof hora === 'string' && FORMATO_HORA.test(hora));
  const pendiente = buscar(ODIN_PENDIENTES, cab.odin_pendientes);
  if (typeof cab.odin_sincronizado !== 'boolean' || pendiente === undefined || !horaValida) return null;
  if (!cab.odin_sincronizado) return pendiente;
  if (cab.odin_pendientes !== '0') return null;
  return celda(hora === null ? FIJOS.odinSincronizado : `${FIJOS.odinSincronizado} · ${hora}`, 'c-verde');
}

/**
 * @param {string} id
 * @param {Celda} linea
 * @param {boolean} [pausa]
 */
const nodoVista = (id, linea, pausa = false, accion = null) => Object.freeze({ id, linea, pausa, accion });

const FORMATO_ULTIMA = Object.freeze(['estado', 'ultima_hora', 'ultima_texto', 'rol_deducido']);
const FORMATO_INTEGRACION = Object.freeze(['estado', 'ultima_hora', 'ultima_texto']);
const TAREAS = Object.freeze(['auditoria', 'parte_diario']);
const INTEGRACIONES = Object.freeze(['google_mcp', 'vps', 'cloudflare', 'telegram']);

/**
 * La última actividad de un rol (hora y, si viniera, texto), o null si no hay; `undefined` si la forma es inválida.
 * El texto llega `null` desde la privacidad (foto sin texto de sesión): una hora sola es una actividad válida.
 * @param {Record<string, unknown>} nodo
 * @returns {Readonly<{hora: string, texto: string | null}> | null | undefined}
 */
function armarAccion(nodo) {
  const { ultima_hora: hora, ultima_texto: texto } = nodo;
  if (hora === null && texto === null) return null;
  if (typeof hora !== 'string' || !FORMATO_HORA.test(hora) || (texto !== null && typeof texto !== 'string')) return undefined;
  return Object.freeze({ hora, texto });
}

/**
 * @param {Record<string, unknown>} nodos
 * @param {number} bandejaAbiertos
 * @returns {ReadonlyArray<ReturnType<typeof nodoVista>> | null}
 */
function armarNodos(nodos, bandejaAbiertos) {
  const porId = new Map();
  porId.set('direccion', nodoVista('direccion', FIJOS.direccion));
  const bandeja = bandejaAbiertos === 0
    ? FIJOS.bandejaNodoAlDia
    : celda(`${bandejaAbiertos} ABIERTO${bandejaAbiertos === 1 ? '' : 'S'}`, 'c-ambar');
  porId.set('bandeja', nodoVista('bandeja', bandeja));
  if (!extrasValidos(nodos)) return null;
  for (const rol of ROLES) {
    const nodo = nodos[rol];
    if (!tieneClaves(nodo, FORMATO_ULTIMA) || typeof nodo.rol_deducido !== 'boolean') return null;
    const linea = buscar(ESTADO_ROL, nodo.estado);
    const accion = armarAccion(nodo);
    if (linea === undefined || accion === undefined) return null;
    porId.set(rol, nodoVista(rol, linea, nodo.estado === 'EN_PAUSA', accion));
  }
  const github = armarGithub(nodos.github);
  const produccion = armarProduccion(nodos.produccion);
  if (github === null || produccion === null) return null;
  porId.set('github', github);
  porId.set('produccion', produccion);
  return Object.freeze(ORDEN_NODOS.map((id) => porId.get(id)));
}

/**
 * Tareas programadas e integraciones: su forma se valida; el mapa las pinta (FORMA §9b).
 * @param {Record<string, unknown>} nodos
 */
function extrasValidos(nodos) {
  const tareas = TAREAS.every((id) => tieneClaves(nodos[id], FORMATO_ULTIMA)
    && typeof nodos[id].rol_deducido === 'boolean' && buscar(ESTADO_ROL, nodos[id].estado) !== undefined
    && armarAccion(nodos[id]) !== undefined);
  const integraciones = INTEGRACIONES.every((id) => tieneClaves(nodos[id], FORMATO_INTEGRACION)
    && ['USADA', 'SIN_USO'].includes(String(nodos[id].estado)) && armarAccion(nodos[id]) !== undefined);
  return tareas && integraciones;
}

/** @param {unknown} nodo */
function armarGithub(nodo) {
  if (!tieneClaves(nodo, ['commits_hoy', 'estado', 'ultima_hora', 'ultima_texto']) || !esEntero(nodo.commits_hoy, ...RANGOS.commits_hoy)) return null;
  const n = nodo.commits_hoy;
  const linea = n === 0 ? FIJOS.githubSin : celda(n === 1 ? '1 COMMIT HOY' : `${n} COMMITS HOY`, 'c-verde');
  return nodoVista('github', linea);
}

/**
 * Regla de ESPECIFICACION §4.2: SANO si arriba = total, CAIDO si arriba = 0, DEGRADADO en otro caso.
 * @param {number} arriba
 * @param {number} total
 * @returns {string}
 */
function estadoEsperado(arriba, total) {
  if (arriba === total) return 'SANO';
  return arriba === 0 ? 'CAIDO' : 'DEGRADADO';
}

/** @param {unknown} nodo */
function armarProduccion(nodo) {
  if (!tieneClaves(nodo, ['estado', 'arriba', 'total'])) return null;
  const plantilla = buscar(ESTADO_PRODUCCION, nodo.estado);
  if (plantilla === undefined || !esEntero(nodo.arriba, ...RANGOS.arriba) || !esEntero(nodo.total, ...RANGOS.total)) return null;
  if (nodo.arriba > nodo.total || nodo.estado !== estadoEsperado(nodo.arriba, nodo.total)) return null;
  const texto = plantilla.texto.replace('{a}', String(nodo.arriba)).replace('{t}', String(nodo.total));
  return nodoVista('produccion', celda(texto, plantilla.color));
}

/**
 * @param {string} dia `dd-mm`
 * @param {string} hora `hh:mm`
 */
const armarPie = (dia, hora, tiempoReal) => Object.freeze({
  linea1: (tiempoReal ? TEXTOS_FIJOS.pieTiempoReal : TEXTOS_FIJOS.pie1).replace('{fecha}', `${dia} ${hora}`),
});

const TEXTO_BARRA = Object.freeze({
  EN_VIVO: celda(TEXTOS_FIJOS.barraEnVivo, 'c-cian'),
  RECONECTANDO: celda(TEXTOS_FIJOS.barraReconectando, 'c-ambar'),
  SIN_DATOS: celda(TEXTOS_FIJOS.barraSinDatos, 'c-rojo'),
});

/**
 * La barra del mapa: la de siempre (EN VIVO por foto reciente, o SIN DATOS a los 15 min) o, con el tiempo
 * real, la que decide `estadoBarra` (EN VIVO, RECONECTANDO o SIN DATOS a los 3 min).
 * @param {{abierta: boolean, latidoMs: number} | null} tiempoReal
 * @param {number} edadMs
 * @param {boolean} vieja
 * @param {string} hora
 */
function armarBarra(tiempoReal, edadMs, vieja, hora) {
  if (tiempoReal === null) {
    return vieja ? celda(`SIN DATOS DESDE ${hora}`, 'c-rojo') : celda(`EN VIVO · foto ${hora}`, 'c-cian');
  }
  const { texto, color } = TEXTO_BARRA[estadoBarra({ abierta: tiempoReal.abierta, ultimoLatidoMs: tiempoReal.latidoMs, edadMs })];
  return celda(texto.replace('{hora}', hora), color);
}

/**
 * @param {unknown} fotoLeida foto ya validada por el esquema (segunda revisión aquí); su texto de sesión se descarta
 * @param {number} ahoraMs instante actual, ms UTC
 * @param {{abierta: boolean, latidoMs: number} | null} [tiempoReal] estado de la conexión en vivo; sin ella, rige la lectura cada minuto
 * @param {ReadonlyArray<object> | null} [programadas] `programadas` del último monitor.json leído (null = sin dato): de ahí salen las cajas de las tareas programadas
 * @returns {Readonly<{ok: false}> | Readonly<Record<string, any>>}
 */
export function armarVista(fotoLeida, ahoraMs, tiempoReal = null, programadas = null) {
  if (!Number.isFinite(ahoraMs)) return RECHAZO;
  const foto = /** @type {any} */ (cerrarFoto(fotoLeida));
  if (!tieneClaves(foto, ['esquema', 'generada', 'cabecera', 'nodos', 'bandeja', 'eventos'])) return RECHAZO;
  if (foto.esquema !== ESQUEMA) return RECHAZO;
  const generada = leerGenerada(foto.generada);
  if (!generada.ok || esAdelantada(generada.epocaMs, ahoraMs)) return RECHAZO;
  const { cabecera, nodos } = foto;
  if (!tieneClaves(cabecera, ['estado_general', 'bandeja_abiertos', 'odin_sincronizado', 'odin_pendientes', 'odin_ultima_sync'])) return RECHAZO;
  if (!tieneClaves(nodos, [...ROLES, ...TAREAS, 'github', ...INTEGRACIONES, 'produccion'])) return RECHAZO;
  const cab = armarCabecera(cabecera);
  const lista = cab === null ? null : armarNodos(nodos, /** @type {number} */ (cabecera.bandeja_abiertos));
  const consola = armarConsola(foto.eventos);
  const bandeja = armarBandeja(foto.bandeja);
  if (cab === null || lista === null || consola === null || bandeja === null) return RECHAZO;
  const edadMs = ahoraMs - generada.epocaMs;
  const vieja = tiempoReal === null ? esVieja(generada.epocaMs, ahoraMs) : edadMs > SIN_DATOS_MS;
  return Object.freeze({
    ok: true,
    vieja,
    cabecera: Object.freeze({ ...cab, estado: vieja ? FIJOS.sinDatos : cab.estado }),
    barra: armarBarra(tiempoReal, edadMs, vieja, generada.hora),
    nodos: lista,
    grafo: armarGrafo({ foto: /** @type {any} */ (foto), ahoraMs, generadaMs: generada.epocaMs, apagado: vieja, programadas }),
    consola,
    mensajes: armarMensajes(/** @type {any[]} */ (foto.eventos)),
    bandeja,
    pie: armarPie(generada.dia, generada.hora, tiempoReal !== null),
  });
}
