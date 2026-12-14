/**
 * Texto libre de la BANDEJA -> rol de la lista cerrada (ESPECIFICACION §4.3).
 * Sin nombres de personas: lo que no esta en la tabla da `null`.
 */
import { congelar } from './resultado.mjs';

const LARGO_MAXIMO = 120;

/** Tabla en forma normalizada: nombres actuales y anteriores de INICIO. */
const TABLA = congelar({
  'ceo idc': 'ceo_idc',
  'lider de fabrica': 'lider',
  'ceo proteccion infantil': 'lider',
  'ceo dev': 'lider',
  'ceo pi': 'lider',
  'fabrica pi': 'fabrica_pi',
  'desarrollo pi': 'desarrollo_pi',
  'fabrica inv': 'fabrica_inv',
  'ceo inversiones': 'fabrica_inv',
  'desarrollo inv': 'desarrollo_inv',
  'fabrica inversiones': 'desarrollo_inv',
  'fabrica cerebro': 'fabrica_cerebro',
  'desarrollo cerebro': 'desarrollo_cerebro',
});

/**
 * Forma normalizada: NFC, sin tildes, minusculas, sin lo que va entre
 * parentesis, solo letras y numeros separados por un espacio, sin articulo.
 * @param {unknown} texto
 * @returns {string} cadena vacia si no es texto
 */
export function limpiarTexto(texto) {
  if (typeof texto !== 'string') return '';
  return texto
    .normalize('NFC')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(el|la) /, '');
}

/**
 * @param {unknown} texto
 * @returns {string | null} un valor de la lista `rol`, o `null`
 */
export function normalizarRol(texto) {
  if (typeof texto !== 'string' || texto.length > LARGO_MAXIMO) return null;
  const clave = limpiarTexto(texto);
  return Object.hasOwn(TABLA, clave) ? TABLA[clave] : null;
}
