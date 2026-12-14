// @ts-check
/**
 * La `fecha` de un ítem de la BANDEJA llega tal como la escribe el ítem, sin año: `dd-mm hh:mm` o `dd-mm`.
 * El año se infiere de `generada` (hora de Bogotá); si con ese año la fecha queda en el futuro, es del año anterior.
 */

const FORMATO = /^(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/;
const DESFASE_BOGOTA_H = 5;
const MS_HORA = 60 * 60 * 1000;

/**
 * El instante de la fecha en ese año, o null si el día no existe en él.
 * @param {number} anio
 * @param {number} mes
 * @param {number} dia
 * @param {number} hora
 * @param {number} minuto
 * @returns {number | null}
 */
function instante(anio, mes, dia, hora, minuto) {
  const solo = new Date(Date.UTC(anio, mes - 1, dia));
  if (solo.getUTCMonth() !== mes - 1 || solo.getUTCDate() !== dia) return null;
  return Date.UTC(anio, mes - 1, dia, hora + DESFASE_BOGOTA_H, minuto);
}

/**
 * @param {unknown} fecha
 * @param {number} generadaMs instante de la foto, ms UTC
 * @returns {number | null} instante (ms UTC) o null si no es una fecha válida
 */
export function tsDeFecha(fecha, generadaMs) {
  const m = typeof fecha === 'string' ? FORMATO.exec(fecha) : null;
  if (m === null) return null;
  const [dia, mes, hora = 0, minuto = 0] = m.slice(1).map((v) => (v === undefined ? undefined : Number(v)));
  if (hora > 23 || minuto > 59) return null;
  const anioFoto = new Date(generadaMs - DESFASE_BOGOTA_H * MS_HORA).getUTCFullYear();
  for (const anio of [anioFoto, anioFoto - 1]) {
    const ts = instante(anio, /** @type {number} */ (mes), /** @type {number} */ (dia), hora, minuto);
    if (ts !== null && ts <= generadaMs) return ts;
  }
  return null;
}
