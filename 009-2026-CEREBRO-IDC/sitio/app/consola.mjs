// @ts-check
/**
 * Consola de eventos y listas con texto real (FORMA §6 y §6.1): el modelo de pantalla puro de los
 * eventos, de los mensajes entre sesiones y de los ítems de la BANDEJA. Un valor de una lista cerrada
 * fuera de las tablas da `null` (la foto no se pinta); el texto libre pasa tal cual.
 */
import {
  tablaCongelada, NOMBRE_ROL, NOMBRE_ACTOR, NOMBRE_INTEGRACION, FRASE_REPO, NOMBRE_PRODUCTO, ETIQUETA_EVENTO, TEXTOS_FIJOS,
} from './textos.mjs';
import { esEntero, tieneClaves, buscar, aUnaLinea } from './util.mjs';
import { EVENTOS_MAX, RANGOS, TOPES } from '../esquema/esquema.mjs';

const FORMATO_HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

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
const cantidad = (v) => esEntero(v, ...RANGOS.cantidad);

const DESARROLLOS = new Set(['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro']);
/** @type {Regla} */
const esDesarrollo = (v) => typeof v === 'string' && DESARROLLOS.has(v);
const rolONulo = o(nulo, en(NOMBRE_ROL));
const actor = en(NOMBRE_ACTOR);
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
  ['SESION_MSG', Object.freeze([rolONulo, rolONulo, nulo, nulo, nulo])],
  ['SESION', Object.freeze([actor, nulo, nulo, nulo, nulo])],
  ['INTEGRACION', Object.freeze([actor, en(NOMBRE_INTEGRACION), nulo, o(nulo, en(NOMBRE_PRODUCTO)), nulo])],
  ['DESPLIEGUE', Object.freeze([nulo, nulo, igual('cerebro'), igual('cerebro'), nulo])],
]);

/** Texto de un DESPLIEGUE: sha corto de 12 hex y, si es la copia que corre, « · EN PRODUCCIÓN». */
const RE_DESPLIEGUE = /^([0-9a-f]{12})( · EN PRODUCCIÓN)?$/;
const EN_PRODUCCION = 'EN PRODUCCIÓN';

const CLAVES_EVENTO = Object.freeze(['hora', 'tipo', 'de', 'para', 'repo', 'producto', 'cantidad', 'texto', 'detalle',
  'herramienta', 'objetivo', 'para_nombre']);
/** Campos de texto que un SESION_MSG debe traer en `null`. */
const SIN_CONTENIDO = Object.freeze(['texto', 'detalle', 'herramienta', 'objetivo']);
const textoONulo = (/** @type {unknown} */ v) => v === null || typeof v === 'string';

/**
 * El evento tiene todas sus claves y la combinación de su tipo es admitida.
 * @param {unknown} ev
 * @returns {ev is Record<string, unknown>}
 */
function eventoValido(ev) {
  if (!tieneClaves(ev, CLAVES_EVENTO)) return false;
  if (typeof ev.hora !== 'string' || !FORMATO_HORA.test(ev.hora)) return false;
  if (![ev.texto, ev.detalle, ev.herramienta, ev.objetivo, ev.para_nombre].every(textoONulo)) return false;
  const reglas = buscar(REGLAS_EVENTO, ev.tipo);
  if (reglas === undefined) return false;
  // Privacidad: un mensaje entre sesiones es solo la flecha; con texto o detalle no es un evento valido.
  // `para_nombre` puede ser null (el destino no es un rol y su nombre no viaja): armarFrase dice «Sesión sin rol».
  if (ev.tipo === 'SESION_MSG' && !SIN_CONTENIDO.every((campo) => ev[campo] === null)) return false;
  if (ev.tipo === 'INTEGRACION' && ev.texto !== null) return false;
  if (ev.tipo === 'DESPLIEGUE' && (ev.detalle !== null || typeof ev.texto !== 'string' || !RE_DESPLIEGUE.test(ev.texto))) return false;
  return [ev.de, ev.para, ev.repo, ev.producto, ev.cantidad].every((valor, i) => reglas[i](valor));
}

/**
 * @param {Record<string, unknown>} ev
 * @param {string | undefined} producto
 * @returns {string | null}
 */
function fraseCommit(ev, producto) {
  const repo = buscar(FRASE_REPO, ev.repo);
  const n = ev.cantidad;
  if (repo === undefined || !esEntero(n, ...RANGOS.cantidad)) return null;
  const base = n === 1 ? `1 commit nuevo en ${repo}` : `${n} commits nuevos en ${repo}`;
  return producto === undefined ? base : `${base} · ${producto}`;
}

/** Nombre visible de un destino sin resolver; sin nombre no se inventa uno. @param {unknown} nombre */
const nombreSinResolver = (nombre) => (typeof nombre === 'string' && nombre !== '' ? nombre : TEXTOS_FIJOS.sesionDesconocida);

/**
 * Frase de un evento, o null si algún valor no está en las tablas.
 * @param {Record<string, unknown>} ev
 * @returns {string | null}
 */
function armarFrase(ev) {
  const de = ev.de === null ? null : buscar(NOMBRE_ACTOR, ev.de);
  const para = typeof ev.para === 'string' ? buscar(NOMBRE_ROL, ev.para) : undefined;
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
    case 'SESION_MSG': return `${de ?? TEXTOS_FIJOS.sesionDesconocida} → ${para ?? nombreSinResolver(ev.para_nombre)}`;
    case 'INTEGRACION': return `${de} → ${buscar(NOMBRE_INTEGRACION, ev.para)}${typeof ev.herramienta === 'string' ? ` · ${ev.herramienta}` : ''}`;
    case 'SESION': return de ?? null;
    case 'DESPLIEGUE': return `Despliegue ${RE_DESPLIEGUE.exec(String(ev.texto))?.[1]}`;
    default: return null;
  }
}

/**
 * El texto completo de una fila al abrirla (FORMA §6.1): título y cuerpo, el mensaje entero, la lista de asuntos.
 * @param {Record<string, unknown>} ev
 * @returns {string | null}
 */
function textoCompleto(ev) {
  const texto = /** @type {string | null} */ (ev.texto);
  const detalle = /** @type {string | null} */ (ev.detalle);
  if (ev.tipo === 'INTEGRACION') return detalle ?? /** @type {string | null} */ (ev.objetivo);
  if (texto === null) return null;
  if (ev.tipo === 'MENSAJE' || ev.tipo === 'CIERRE') return detalle === null ? texto : `${texto}\n\n${detalle}`;
  return detalle ?? texto;
}

/** Texto de una línea de una llamada: su objetivo, si lo hay. @param {Record<string, unknown>} ev */
const textoDeIntegracion = (ev) => (typeof ev.objetivo === 'string' ? aUnaLinea(ev.objetivo) : null);

/**
 * @param {Record<string, unknown>} ev evento válido
 * @returns {Readonly<object> | null} la fila de la consola
 */
function armarFila(ev) {
  const etiqueta = buscar(ETIQUETA_EVENTO, ev.tipo);
  const frase = armarFrase(ev);
  if (etiqueta === undefined || frase === null) return null;
  const enProduccion = ev.tipo === 'DESPLIEGUE' && String(ev.texto).endsWith(EN_PRODUCCION);
  const despliegue = ev.tipo === 'DESPLIEGUE';
  const esVigia = ev.tipo === 'CAIDA' || ev.tipo === 'RECUPERA';
  const texto = despliegue ? (enProduccion ? EN_PRODUCCION : null) : esVigia ? TEXTOS_FIJOS.vigia : (typeof ev.texto === 'string' ? aUnaLinea(ev.texto) : textoDeIntegracion(ev));
  return Object.freeze({
    hora: ev.hora, etiqueta: etiqueta.texto, color: etiqueta.color, frase, texto, enProduccion,
    completo: despliegue ? null : textoCompleto(ev),
    clave: `${ev.hora}|${ev.tipo}|${frase}|${texto ?? ''}`,
  });
}

/**
 * Las filas de la consola, con todos los eventos de la foto (la página muestra 8 y desplaza el resto).
 * @param {unknown} eventos
 * @returns {Readonly<{filas: ReadonlyArray<object>, sinEventos: string | null}> | null}
 */
export function armarConsola(eventos) {
  if (!Array.isArray(eventos) || eventos.length > EVENTOS_MAX || !eventos.every(eventoValido)) return null;
  const filas = eventos.map(armarFila);
  if (filas.includes(null)) return null;
  const sinEventos = eventos.length === 0 ? TEXTOS_FIJOS.sinEventos : null;
  return Object.freeze({ filas: Object.freeze(filas), sinEventos });
}

/**
 * Mensajes entre sesiones: los eventos `SESION_MSG`, solo la flecha y la hora (el texto no viaja ni se muestra).
 * @param {ReadonlyArray<Record<string, any>>} eventos eventos ya validados
 * @returns {ReadonlyArray<Readonly<{hora: string, de: string, para: string}>>}
 */
export function armarMensajes(eventos) {
  return Object.freeze(eventos.filter((e) => e.tipo === 'SESION_MSG').map((e) => Object.freeze({
    hora: e.hora,
    de: e.de === null ? TEXTOS_FIJOS.sesionDesconocida : (buscar(NOMBRE_ACTOR, e.de) ?? ''),
    para: buscar(NOMBRE_ROL, e.para) ?? nombreSinResolver(e.para_nombre),
  })));
}

const CLAVES_ITEM = Object.freeze(['de', 'para', 'fecha', 'titulo', 'cuerpo']);

/**
 * @param {unknown} item
 * @returns {boolean}
 */
function itemValido(item) {
  if (!tieneClaves(item, CLAVES_ITEM)) return false;
  const rolONuloReg = o(nulo, en(NOMBRE_ROL));
  return rolONuloReg(item.de) && rolONuloReg(item.para)
    && (item.fecha === null || typeof item.fecha === 'string') && [item.titulo, item.cuerpo].every(textoONulo);
}

/**
 * Ítems abiertos de la BANDEJA con su texto.
 * @param {unknown} items
 * @returns {ReadonlyArray<Readonly<{cabecera: string, titulo: string | null, cuerpo: string | null}>> | null}
 */
export function armarBandeja(items) {
  if (!Array.isArray(items) || items.length > TOPES.bandeja || !items.every(itemValido)) return null;
  return Object.freeze(items.map((i) => {
    const de = i.de === null ? null : buscar(NOMBRE_ROL, i.de);
    const para = i.para === null ? TEXTOS_FIJOS.sinDestino : buscar(NOMBRE_ROL, i.para);
    const ruta = de === null ? `Para ${para}` : `${de} → ${para}`;
    return Object.freeze({ cabecera: i.fecha === '' || i.fecha === null ? ruta : `${ruta} · ${i.fecha}`, titulo: i.titulo, cuerpo: i.cuerpo });
  }));
}
