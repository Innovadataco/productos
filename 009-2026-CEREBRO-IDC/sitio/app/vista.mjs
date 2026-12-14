// @ts-check
/**
 * Modelo de pantalla puro: `armarVista(foto, ahoraMs)`.
 * No toca el DOM ni muta la foto. Un valor fuera de las tablas da `{ok: false}`
 * sin repetir el valor (FORMA §1, §8; ESPECIFICACION §6).
 */
import { leerGenerada, esVieja, esAdelantada } from './hora.mjs';
import {
  tablaCongelada, ESTADO_GENERAL, ESTADO_ROL, ESTADO_PRODUCCION, ODIN_PENDIENTES, FIJOS,
  NOMBRE_ROL, FRASE_REPO, NOMBRE_PRODUCTO, ETIQUETA_EVENTO, TEXTOS_FIJOS,
} from './textos.mjs';

/** @typedef {Readonly<{texto: string, color: string}>} Celda */

const RECHAZO = Object.freeze({ ok: false });
const ESQUEMA = 'cerebro-1';
const MAX_FILAS_CONSOLA = 8;
const MAX_EVENTOS = 50;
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
 * @param {string} texto
 * @param {string} color
 * @returns {Celda}
 */
const celda = (texto, color) => Object.freeze({ texto, color });

/**
 * @param {unknown} v
 * @param {number} min
 * @param {number} max
 * @returns {v is number}
 */
const esEntero = (v, min, max) => Number.isInteger(v) && /** @type {number} */ (v) >= min && /** @type {number} */ (v) <= max;

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * El objeto tiene exactamente estas claves propias, ni una más ni una menos.
 * @param {unknown} obj
 * @param {readonly string[]} claves
 * @returns {obj is Record<string, unknown>}
 */
function tieneClaves(obj, claves) {
  if (!esObjeto(obj)) return false;
  const propias = Object.keys(obj);
  return propias.length === claves.length && claves.every((c) => Object.hasOwn(obj, c));
}

/**
 * @template V
 * @param {ReadonlyMap<string, V>} tabla
 * @param {unknown} clave
 * @returns {V | undefined}
 */
const buscar = (tabla, clave) => (typeof clave === 'string' ? tabla.get(clave) : undefined);

/**
 * @param {Record<string, unknown>} cab
 * @returns {{estado: Celda, bandeja: Celda, odin: Celda} | null}
 */
function armarCabecera(cab) {
  const estado = buscar(ESTADO_GENERAL, cab.estado_general);
  const n = cab.bandeja_abiertos;
  if (estado === undefined || !esEntero(n, 0, 99)) return null;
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
const nodoVista = (id, linea, pausa = false) => Object.freeze({ id, linea, pausa });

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
  for (const rol of ROLES) {
    const nodo = nodos[rol];
    if (!tieneClaves(nodo, ['estado'])) return null;
    const linea = buscar(ESTADO_ROL, nodo.estado);
    if (linea === undefined) return null;
    porId.set(rol, nodoVista(rol, linea, nodo.estado === 'EN_PAUSA'));
  }
  const github = armarGithub(nodos.github);
  const produccion = armarProduccion(nodos.produccion);
  if (github === null || produccion === null) return null;
  porId.set('github', github);
  porId.set('produccion', produccion);
  return Object.freeze(ORDEN_NODOS.map((id) => porId.get(id)));
}

/** @param {unknown} nodo */
function armarGithub(nodo) {
  if (!tieneClaves(nodo, ['commits_hoy']) || !esEntero(nodo.commits_hoy, 0, 999)) return null;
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
  if (plantilla === undefined || !esEntero(nodo.arriba, 0, 9) || !esEntero(nodo.total, 1, 9)) return null;
  if (nodo.arriba > nodo.total || nodo.estado !== estadoEsperado(nodo.arriba, nodo.total)) return null;
  const texto = plantilla.texto.replace('{a}', String(nodo.arriba)).replace('{t}', String(nodo.total));
  return nodoVista('produccion', celda(texto, plantilla.color));
}

/** @typedef {(valor: unknown) => boolean} Regla */

/** @type {Regla} */
const nulo = (v) => v === null;
/** @param {string} x @returns {Regla} */
const igual = (x) => (v) => v === x;
/** @param {ReadonlyMap<string, unknown>} tabla @returns {Regla} */
const en = (tabla) => (v) => typeof v === 'string' && tabla.has(v);
/** @param {Regla} a @param {Regla} b @returns {Regla} */
const o = (a, b) => (v) => a(v) || b(v);
/** @type {Regla} */
const cantidad = (v) => esEntero(v, 1, 99);

const DESARROLLOS = new Set(['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro']);
/** @type {Regla} */
const esDesarrollo = (v) => typeof v === 'string' && DESARROLLOS.has(v);
const rolONulo = o(nulo, en(NOMBRE_ROL));
const rolReglas = Object.freeze([rolONulo, en(NOMBRE_ROL), nulo, nulo, nulo]);
const caidaReglas = Object.freeze([nulo, igual('produccion'), nulo, en(NOMBRE_PRODUCTO), nulo]);

/**
 * Esquema condicional por tipo (ESPECIFICACION §4.2): reglas de `de`, `para`, `repo`, `producto`, `cantidad`.
 * @type {ReadonlyMap<string, ReadonlyArray<Regla>>}
 */
const REGLAS_EVENTO = tablaCongelada([
  ['MENSAJE', rolReglas],
  ['CIERRE', rolReglas],
  ['COMMIT', Object.freeze([o(nulo, esDesarrollo), igual('github'), en(FRASE_REPO), o(nulo, en(NOMBRE_PRODUCTO)), cantidad])],
  ['ODIN_SYNC', Object.freeze([igual('bandeja'), igual('github'), nulo, nulo, nulo])],
  ['CAIDA', caidaReglas],
  ['RECUPERA', caidaReglas],
]);

const CLAVES_EVENTO = Object.freeze(['hora', 'tipo', 'de', 'para', 'repo', 'producto', 'cantidad']);

/**
 * El evento tiene todas sus claves y la combinación de su tipo es admitida.
 * @param {unknown} ev
 * @returns {ev is Record<string, unknown>}
 */
function eventoValido(ev) {
  if (!tieneClaves(ev, CLAVES_EVENTO)) return false;
  if (typeof ev.hora !== 'string' || !FORMATO_HORA.test(ev.hora)) return false;
  const reglas = buscar(REGLAS_EVENTO, ev.tipo);
  if (reglas === undefined) return false;
  return [ev.de, ev.para, ev.repo, ev.producto, ev.cantidad].every((valor, i) => reglas[i](valor));
}

/**
 * Frase de un evento, o null si algún valor no está en las tablas.
 * @param {Record<string, unknown>} ev
 * @returns {string | null}
 */
function armarFrase(ev) {
  const de = ev.de === null ? null : buscar(NOMBRE_ROL, ev.de);
  const para = buscar(NOMBRE_ROL, ev.para);
  const producto = buscar(NOMBRE_PRODUCTO, ev.producto);
  switch (ev.tipo) {
    case 'MENSAJE':
      if (de === undefined || para === undefined) return null;
      return de === null ? `Mensaje nuevo para ${para} en la BANDEJA` : `${de} → ${para} · mensaje nuevo en la BANDEJA`;
    case 'CIERRE':
      if (de === undefined || para === undefined) return null;
      return de === null ? `Se cierra un mensaje para ${para}` : `Se cierra un mensaje de ${de} para ${para}`;
    case 'COMMIT': return fraseCommit(ev, producto);
    case 'ODIN_SYNC': return TEXTOS_FIJOS.odinSync;
    case 'CAIDA': return producto === undefined ? null : `${producto} · no responde`;
    case 'RECUPERA': return producto === undefined ? null : `${producto} · responde de nuevo`;
    default: return null;
  }
}

/**
 * @param {Record<string, unknown>} ev
 * @param {string | undefined} producto
 * @returns {string | null}
 */
function fraseCommit(ev, producto) {
  const repo = buscar(FRASE_REPO, ev.repo);
  const n = ev.cantidad;
  if (repo === undefined || !esEntero(n, 1, 99)) return null;
  const base = n === 1 ? `1 commit nuevo en ${repo}` : `${n} commits nuevos en ${repo}`;
  return producto === undefined ? base : `${base} · ${producto}`;
}

/**
 * @param {unknown} eventos
 * @returns {Readonly<{filas: ReadonlyArray<object>, sinEventos: string | null}> | null}
 */
function armarConsola(eventos) {
  if (!Array.isArray(eventos) || eventos.length > MAX_EVENTOS || !eventos.every(eventoValido)) return null;
  const filas = [];
  for (const ev of eventos.slice(0, MAX_FILAS_CONSOLA)) {
    const etiqueta = buscar(ETIQUETA_EVENTO, ev.tipo);
    const frase = armarFrase(ev);
    if (etiqueta === undefined || frase === null) return null;
    filas.push(Object.freeze({ hora: ev.hora, etiqueta: etiqueta.texto, color: etiqueta.color, frase }));
  }
  const sinEventos = eventos.length === 0 ? TEXTOS_FIJOS.sinEventos : null;
  return Object.freeze({ filas: Object.freeze(filas), sinEventos });
}

/**
 * @param {string} dia `dd-mm`
 * @param {string} hora `hh:mm`
 */
const armarPie = (dia, hora) => Object.freeze({
  linea1: TEXTOS_FIJOS.pie1.replace('{fecha}', `${dia} ${hora}`),
  linea2: TEXTOS_FIJOS.pie2,
});

/**
 * @param {unknown} foto foto ya validada por el esquema (segunda revisión aquí)
 * @param {number} ahoraMs instante actual, ms UTC
 * @returns {Readonly<{ok: false}> | Readonly<Record<string, any>>}
 */
export function armarVista(foto, ahoraMs) {
  if (!Number.isFinite(ahoraMs)) return RECHAZO;
  if (!tieneClaves(foto, ['esquema', 'generada', 'cabecera', 'nodos', 'eventos'])) return RECHAZO;
  if (foto.esquema !== ESQUEMA) return RECHAZO;
  const generada = leerGenerada(foto.generada);
  if (!generada.ok || esAdelantada(generada.epocaMs, ahoraMs)) return RECHAZO;
  const { cabecera, nodos } = foto;
  if (!tieneClaves(cabecera, ['estado_general', 'bandeja_abiertos', 'odin_sincronizado', 'odin_pendientes', 'odin_ultima_sync'])) return RECHAZO;
  if (!tieneClaves(nodos, [...ROLES, 'github', 'produccion'])) return RECHAZO;
  const cab = armarCabecera(cabecera);
  const lista = cab === null ? null : armarNodos(nodos, /** @type {number} */ (cabecera.bandeja_abiertos));
  const consola = armarConsola(foto.eventos);
  if (cab === null || lista === null || consola === null) return RECHAZO;
  const vieja = esVieja(generada.epocaMs, ahoraMs);
  return Object.freeze({
    ok: true,
    vieja,
    cabecera: Object.freeze({ ...cab, estado: vieja ? FIJOS.sinDatos : cab.estado }),
    barra: vieja
      ? celda(`SIN DATOS DESDE ${generada.hora}`, 'c-rojo')
      : celda(`EN VIVO · foto ${generada.hora}`, 'c-cian'),
    nodos: lista,
    consola,
    pie: armarPie(generada.dia, generada.hora),
  });
}
