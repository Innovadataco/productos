/**
 * Arma la foto `cerebro-2` con todas las claves en orden fijo (ESPECIFICACION v0.19 §4.2) y la
 * serializa a un solo `Buffer` UTF-8: los mismos bytes se validan y se entregan (la entrega relee y
 * compara su sha256). Los estados salen de las listas cerradas; el texto de las fuentes (titulos y
 * cuerpos de la BANDEJA, asuntos de commit, mensajes entre sesiones, ultima accion de cada rol) va
 * tal cual, solo con tope de largo.
 */
import {
  ROLES, TOPE_BANDEJA_ABIERTOS, MAXIMO_EVENTOS_FOTO,
} from './constantes.mjs';
import { estadoGeneral, saturar } from './derivar.mjs';
import { generada, horaBogota } from './tiempo.mjs';
import { congelar, ok, falla } from './resultado.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';

const ESQUEMA = 'cerebro-2';
const TOPE_FECHA = 40;

/** Texto o null: un texto vacio o que no es texto sale como null. */
const textoONulo = (texto, max) => {
  const t = cortar(texto, max);
  return t === '' ? null : t;
};

/**
 * @param {object} e evento interno (con `ms`)
 * @returns {object} evento de la foto (con `hora`)
 */
function eventoDeFoto(e) {
  return {
    hora: horaBogota(e.ms), tipo: e.tipo, de: e.de, para: e.para,
    repo: e.repo, producto: e.producto, cantidad: e.cantidad,
    texto: textoONulo(e.texto, TOPE_TITULO), detalle: textoONulo(e.detalle, TOPE_TEXTO),
  };
}

/**
 * @param {Record<string, string>} roles
 * @param {Record<string, {ms: number, texto: string}>} acciones ultima accion de cada rol
 * @param {number} commitsHoy
 * @param {{estado: string, arriba: number, total: number}} prod
 * @returns {object}
 */
function armarNodos(roles, acciones, commitsHoy, prod) {
  const nodos = {};
  for (const rol of ROLES) {
    const a = acciones[rol];
    const texto = a === undefined ? null : textoONulo(a.texto, TOPE_TITULO);
    nodos[rol] = { estado: roles[rol], ultima_hora: texto === null ? null : horaBogota(a.ms), ultima_texto: texto };
  }
  nodos.github = { commits_hoy: commitsHoy };
  nodos.produccion = { estado: prod.estado, arriba: prod.arriba, total: prod.total };
  return nodos;
}

/**
 * @param {{de: string|null, para: string|null, fecha: string, titulo: string, cuerpo: string}} i item abierto
 * @returns {object} el item de la foto, sin la clave interna
 */
const itemDeFoto = (i) => ({
  de: i.de, para: i.para, fecha: cortar(i.fecha, TOPE_FECHA), titulo: cortar(i.titulo, TOPE_TITULO), cuerpo: cortar(i.cuerpo, TOPE_TEXTO),
});

/**
 * @param {{
 *   ahoraMs: number, bandeja?: ReadonlyArray<object>, bandejaAbiertos?: number, roles: Record<string, string>,
 *   acciones?: Record<string, {ms: number, texto: string}>,
 *   odin: {sincronizado: boolean, pendientes: string, ultimaSyncMs: number|null, masViejoSinSubirMs: number|null},
 *   commitsHoy: number, produccion: {estado: string, arriba: number, total: number},
 *   eventos: ReadonlyArray<object>
 * }} entrada `bandejaAbiertos` (si viene) manda sobre el largo de `bandeja`
 * @returns {object} foto congelada
 */
export function armarFoto({
  ahoraMs, bandeja = [], bandejaAbiertos = bandeja.length, roles, acciones = {}, odin, commitsHoy, produccion, eventos,
}) {
  const cabecera = {
    estado_general: estadoGeneral({ produccion, masViejoSinSubirMs: odin.masViejoSinSubirMs, ahoraMs }),
    bandeja_abiertos: saturar(bandejaAbiertos, TOPE_BANDEJA_ABIERTOS),
    odin_sincronizado: odin.sincronizado,
    odin_pendientes: odin.pendientes,
    odin_ultima_sync: odin.ultimaSyncMs === null ? null : horaBogota(odin.ultimaSyncMs),
  };
  return congelar({
    esquema: ESQUEMA,
    generada: generada(ahoraMs),
    cabecera,
    nodos: armarNodos(roles, acciones, commitsHoy, produccion),
    bandeja: bandeja.slice(0, TOPE_BANDEJA_ABIERTOS).map(itemDeFoto),
    eventos: eventos.slice(0, MAXIMO_EVENTOS_FOTO).map(eventoDeFoto),
  });
}

/**
 * Los bytes de la foto: JSON compacto en UTF-8 real (tildes y letras fuera de ASCII tal cual; solo las
 * comillas, la barra invertida y los controles van con su escape de JSON) y salto de linea final.
 * @param {unknown} foto
 * @returns {Readonly<{ok: true, valor: Buffer}|{ok: false, codigo: string}>}
 */
export function serializar(foto) {
  if (foto === null || typeof foto !== 'object') return falla('ESQUEMA');
  const texto = JSON.stringify(foto);
  return typeof texto === 'string' ? ok(Buffer.from(`${texto}\n`, 'utf8')) : falla('ESQUEMA');
}
