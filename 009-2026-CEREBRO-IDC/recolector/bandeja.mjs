/**
 * BANDEJA abierta (puro, sin disco ni git). Solo se leen la cabecera de los
 * items `- [ ] **De X para Y · f` y `- [ ] **Para Y · f`: el titulo y el cuerpo
 * no se capturan nunca. La clave (de, para, fecha y hora escritas) vive solo en
 * memoria y no se publica (ESPECIFICACION §3 y §4.3).
 */
import { normalizarRol, limpiarTexto } from './roles.mjs';
import { congelar } from './resultado.mjs';

const FECHA = String.raw`(\S{1,12})(?: ([0-9]{2}:[0-9]{2}))?`;
const RE_DE = new RegExp(String.raw`^- \[ \] \*\*De (.{1,120}?) para (.{1,120}?) · ${FECHA}`);
const RE_PARA = new RegExp(String.raw`^- \[ \] \*\*Para (.{1,120}?) · ${FECHA}`);

/**
 * @typedef {{de: string|null, para: string|null, clave: string}} ItemAbierto
 */

/**
 * @param {string} linea
 * @returns {ItemAbierto | null}
 */
function leerLinea(linea) {
  const conDe = RE_DE.exec(linea);
  if (conDe) return armar(conDe[1], conDe[2], conDe[3], conDe[4]);
  const soloPara = RE_PARA.exec(linea);
  return soloPara ? armar(null, soloPara[1], soloPara[2], soloPara[3]) : null;
}

/**
 * @param {string|null} de
 * @param {string} para
 * @param {string} fecha
 * @param {string|undefined} hora
 * @returns {ItemAbierto}
 */
function armar(de, para, fecha, hora) {
  const clave = [de === null ? '' : limpiarTexto(de), limpiarTexto(para), fecha, hora ?? ''].join('|');
  return { de: de === null ? null : normalizarRol(de), para: normalizarRol(para), clave };
}

/**
 * Items abiertos de la BANDEJA, en el orden del archivo.
 * @param {unknown} texto
 * @returns {ReadonlyArray<Readonly<ItemAbierto>>}
 */
export function parsearAbiertos(texto) {
  if (typeof texto !== 'string') return congelar([]);
  const items = [];
  for (const linea of texto.split(/\r?\n/)) {
    const item = linea.startsWith('- [ ] **') ? leerLinea(linea) : null;
    if (item) items.push(item);
  }
  return congelar(items);
}

/**
 * @param {ReadonlyArray<ItemAbierto>} items
 * @returns {Map<string, number>}
 */
function contar(items) {
  const cuenta = new Map();
  for (const { clave } of items) cuenta.set(clave, (cuenta.get(clave) ?? 0) + 1);
  return cuenta;
}

/**
 * Los de `grupo` que sobran frente a `otro`, como multiconjunto.
 * @param {ReadonlyArray<ItemAbierto>} grupo
 * @param {ReadonlyArray<ItemAbierto>} otro
 * @returns {ItemAbierto[]}
 */
function sobrantes(grupo, otro) {
  const disponibles = contar(otro);
  const resto = [];
  for (const item of grupo) {
    const n = disponibles.get(item.clave) ?? 0;
    if (n > 0) disponibles.set(item.clave, n - 1);
    else resto.push(item);
  }
  return resto;
}

/**
 * Diferencia por clave como multiconjunto: editar o mover un item no la altera.
 * @param {ReadonlyArray<ItemAbierto>} antes
 * @param {ReadonlyArray<ItemAbierto>} despues
 * @returns {Readonly<{entran: ItemAbierto[], salen: ItemAbierto[]}>}
 */
export function diferenciar(antes, despues) {
  return congelar({ entran: sobrantes(despues, antes), salen: sobrantes(antes, despues) });
}

/**
 * MENSAJE por cada item que entra y CIERRE por cada uno que sale. Un item con
 * destino desconocido cuenta en la BANDEJA pero no genera evento.
 * @param {{entran: ItemAbierto[], salen: ItemAbierto[]}} cambio
 * @returns {ReadonlyArray<Readonly<{tipo: string, de: string|null, para: string}>>}
 */
export function eventosDeCambio(cambio) {
  const crear = (tipo) => (i) => ({ tipo, de: i.de, para: i.para });
  const conDestino = (i) => i.para !== null;
  return congelar([
    ...cambio.entran.filter(conDestino).map(crear('MENSAJE')),
    ...cambio.salen.filter(conDestino).map(crear('CIERRE')),
  ]);
}
