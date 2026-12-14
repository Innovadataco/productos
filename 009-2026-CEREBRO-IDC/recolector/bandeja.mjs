/**
 * BANDEJA abierta (puro, sin disco ni git). De los items `- [ ] **De X para Y · f` y
 * `- [ ] **Para Y · f` se leen la cabecera, el titulo (lo que sigue en la linea) y el cuerpo (las
 * lineas con sangria que siguen), con tope de largo y sin filtro (cerebro-2). La clave (de, para,
 * fecha y hora escritas) identifica al item para diferenciar y no se publica.
 */
import { normalizarRol, limpiarTexto } from './roles.mjs';
import { congelar } from './resultado.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';

const FECHA = String.raw`(\S{1,12})(?: ([0-9]{2}:[0-9]{2}))?`;
const RE_DE = new RegExp(String.raw`^- \[ \] \*\*De (.{1,120}?) para (.{1,120}?) · ${FECHA}`);
const RE_PARA = new RegExp(String.raw`^- \[ \] \*\*Para (.{1,120}?) · ${FECHA}`);

/**
 * @typedef {{de: string|null, para: string|null, clave: string, fecha: string, titulo: string, cuerpo: string}} ItemAbierto
 */

const RE_SANGRIA = /^[ \t]+/;
const RE_INICIO_TITULO = /^\s*(?:·\s*)?/;

/**
 * @param {string} linea
 * @returns {{m: RegExpExecArray, de: boolean} | null}
 */
function cabecera(linea) {
  const conDe = RE_DE.exec(linea);
  if (conDe) return { m: conDe, de: true };
  const soloPara = RE_PARA.exec(linea);
  return soloPara ? { m: soloPara, de: false } : null;
}

/**
 * @param {string} linea
 * @returns {ItemAbierto | null} el item con su cabecera y su titulo; el cuerpo, vacio
 */
function leerLinea(linea) {
  const c = cabecera(linea);
  if (c === null) return null;
  const { m } = c;
  const [de, para, fecha, hora] = c.de ? [m[1], m[2], m[3], m[4]] : [null, m[1], m[2], m[3]];
  const resto = linea.slice(m[0].length).replace(RE_INICIO_TITULO, '').replaceAll('**', '').trim();
  return { ...armar(de, para, fecha, hora), titulo: cortar(resto, TOPE_TITULO), cuerpo: '' };
}

/**
 * @param {string|null} de
 * @param {string} para
 * @param {string} fecha
 * @param {string|undefined} hora
 */
function armar(de, para, fecha, hora) {
  const clave = [de === null ? '' : limpiarTexto(de), limpiarTexto(para), fecha, hora ?? ''].join('|');
  const escrita = hora === undefined ? fecha : `${fecha} ${hora}`;
  return { de: de === null ? null : normalizarRol(de), para: normalizarRol(para), clave, fecha: escrita };
}

/**
 * Cuerpo: las lineas con sangria que siguen a la cabecera, sin su sangria de dos espacios.
 * @param {string[]} lineas
 * @returns {string}
 */
function cuerpoDe(lineas) {
  const quitar = (l) => l.replace(/^ {1,2}/, '').replace(/^\t/, '').trimEnd();
  return cortar(lineas.map(quitar).join('\n').trim(), TOPE_TEXTO);
}

/**
 * Items abiertos de la BANDEJA, en el orden del archivo.
 * @param {unknown} texto
 * @returns {ReadonlyArray<Readonly<ItemAbierto>>}
 */
export function parsearAbiertos(texto) {
  if (typeof texto !== 'string') return congelar([]);
  const items = [];
  let actual = null;
  let cuerpo = [];
  const cerrar = () => {
    if (actual !== null) items.push({ ...actual, cuerpo: cuerpoDe(cuerpo) });
    actual = null;
    cuerpo = [];
  };
  for (const linea of texto.split(/\r?\n/)) {
    if (RE_SANGRIA.test(linea) && actual !== null) {
      cuerpo.push(linea);
      continue;
    }
    cerrar();
    if (linea.startsWith('- [ ] **')) actual = leerLinea(linea);
  }
  cerrar();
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
 * MENSAJE por cada item que entra y CIERRE por cada uno que sale, con el titulo como `texto` y el
 * cuerpo como `detalle`. Un item con destino desconocido cuenta en la BANDEJA pero no genera evento.
 * @param {{entran: ItemAbierto[], salen: ItemAbierto[]}} cambio
 * @returns {ReadonlyArray<Readonly<{tipo: string, de: string|null, para: string, texto: string|null, detalle: string|null}>>}
 */
export function eventosDeCambio(cambio) {
  const crear = (tipo) => (i) => ({
    tipo, de: i.de, para: i.para, texto: i.titulo === '' ? null : i.titulo, detalle: i.cuerpo === '' ? null : i.cuerpo,
  });
  const conDestino = (i) => i.para !== null;
  return congelar([
    ...cambio.entran.filter(conDestino).map(crear('MENSAJE')),
    ...cambio.salen.filter(conDestino).map(crear('CIERRE')),
  ]);
}
