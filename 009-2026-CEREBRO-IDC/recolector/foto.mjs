/**
 * Arma la foto con todas las claves en orden fijo (ESPECIFICACION §4.2, FORMA
 * §10) y la serializa a un solo `Buffer`: los mismos bytes se validan, pasan por
 * los detectores y se entregan (la entrega relee y compara su sha256). Los valores salen de las
 * listas cerradas; ningun texto de una fuente se asigna a un campo.
 */
import { ROLES, TOPE_BANDEJA_ABIERTOS, MAXIMO_EVENTOS_FOTO } from './constantes.mjs';
import { estadoGeneral, saturar } from './derivar.mjs';
import { generada, horaBogota } from './tiempo.mjs';
import { congelar, ok, falla } from './resultado.mjs';

const ESQUEMA = 'cerebro-1';
/** Solo ASCII imprimible: sin barra invertida (ningun escape) ni comillas dentro de un texto. */
const RE_BYTES_PERMITIDOS = /^[\x20-\x7e]*$/;

/**
 * @param {object} e evento interno (con `ms`)
 * @returns {object} evento de la foto (con `hora`)
 */
function eventoDeFoto(e) {
  return {
    hora: horaBogota(e.ms), tipo: e.tipo, de: e.de, para: e.para,
    repo: e.repo, producto: e.producto, cantidad: e.cantidad,
  };
}

/**
 * @param {Record<string, string>} roles
 * @param {number} commitsHoy
 * @param {{estado: string, arriba: number, total: number}} prod
 * @returns {object}
 */
function armarNodos(roles, commitsHoy, prod) {
  const nodos = {};
  for (const rol of ROLES) nodos[rol] = { estado: roles[rol] };
  nodos.github = { commits_hoy: commitsHoy };
  nodos.produccion = { estado: prod.estado, arriba: prod.arriba, total: prod.total };
  return nodos;
}

/**
 * @param {{
 *   ahoraMs: number, bandejaAbiertos: number, roles: Record<string, string>,
 *   odin: {sincronizado: boolean, pendientes: string, ultimaSyncMs: number|null, masViejoSinSubirMs: number|null},
 *   commitsHoy: number, produccion: {estado: string, arriba: number, total: number},
 *   eventos: ReadonlyArray<object>
 * }} entrada
 * @returns {object} foto congelada
 */
export function armarFoto({ ahoraMs, bandejaAbiertos, roles, odin, commitsHoy, produccion, eventos }) {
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
    nodos: armarNodos(roles, commitsHoy, produccion),
    eventos: eventos.slice(0, MAXIMO_EVENTOS_FOTO).map(eventoDeFoto),
  });
}

/**
 * Los bytes de la foto: JSON compacto, ASCII imprimible, sin ningun escape y con
 * salto de linea final. Si saliera algo distinto (un texto con comillas, barra
 * invertida o fuera de ASCII) no se emite.
 * @param {unknown} foto
 * @returns {Readonly<{ok: true, valor: Buffer}|{ok: false, codigo: string}>}
 */
export function serializar(foto) {
  if (foto === null || typeof foto !== 'object') return falla('ESQUEMA');
  const texto = JSON.stringify(foto);
  const limpio = typeof texto === 'string' && RE_BYTES_PERMITIDOS.test(texto) && !texto.includes('\\');
  return limpio ? ok(Buffer.from(`${texto}\n`, 'latin1')) : falla('ESQUEMA');
}
