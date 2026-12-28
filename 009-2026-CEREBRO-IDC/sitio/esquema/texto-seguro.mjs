// Defensa en profundidad de un texto libre de `monitor.json`: ¿trae una ruta absoluta, un commit o una palabra reservada?
// Solo decide (true = inseguro); el validador (`validar-monitor.mjs`) lo convierte en CONDICION. Portable: sin node:, sin estado de módulo.

const TIENE_008 = /(^|[^0-9])008([^0-9]|$)/;
const RE_RUTA = /(~|\/(Users|private|home|var|tmp|opt|etc|Volumes))\//;
const RE_HEX = /^[0-9a-f]{7,40}$/;

const esPalabraReservada = (t) => t === '008' || t === 'inv' || t.startsWith('inversi');
const esCommit = (t) => RE_HEX.test(t) && /[0-9]/.test(t) && /[a-f]/.test(t);

/**
 * @param {unknown} texto un texto libre (lo que no es texto no se revisa)
 * @param {boolean} [exentoPalabras] la fila de [008] y las de INV (van con su categoría cerrada) quedan exentas de 008, Inv e Inversiones
 * @returns {boolean} true si hay una ruta absoluta, un commit (7 a 40 hex con cifra y letra) o, sin exención, 008, Inv o Inversiones
 */
export function textoInseguro(texto, exentoPalabras = false) {
  if (typeof texto !== 'string') return false;
  if (RE_RUTA.test(texto)) return true;
  const tokens = texto.toLowerCase().normalize('NFD').split(/[^a-z0-9]+/);
  if (tokens.some(esCommit)) return true;
  return !exentoPalabras && (TIENE_008.test(texto) || tokens.some(esPalabraReservada));
}
