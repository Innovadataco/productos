/**
 * «Contenido cambio»: huella sha256 de la foto SIN el campo `generada`, calculada sobre los mismos
 * bytes que recibe `entregar`. Asi el residente no reescribe `foto.json` por el solo paso del
 * minuto. Los estados que dependen del reloj (TRABAJANDO -> EN PAUSA) SI cuentan: son visibles.
 * Funcion pura: nunca lanza y el resultado no lleva texto de la entrada.
 */
import crypto from 'node:crypto';
import { ok, falla } from './resultado.mjs';

/** El campo de la foto que cambia en cada minuto y no cuenta como contenido. */
const CAMPO_EXCLUIDO = 'generada';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {unknown} bytes la foto serializada: `Buffer` o texto UTF-8
 * @returns {Readonly<{ok: true, valor: string}|{ok: false, codigo: 'HUELLA'}>} sha256 hexadecimal, o
 *   `HUELLA` si no es un JSON de objeto (el llamador lo trata como «cambio» y escribe)
 */
export function huellaDeFoto(bytes) {
  if (!Buffer.isBuffer(bytes) && typeof bytes !== 'string') return falla('HUELLA');
  let foto;
  try {
    foto = JSON.parse(bytes.toString('utf8'));
  } catch {
    return falla('HUELLA');
  }
  if (!esObjeto(foto)) return falla('HUELLA');
  const { [CAMPO_EXCLUIDO]: _omitido, ...resto } = foto;
  return ok(crypto.createHash('sha256').update(JSON.stringify(resto)).digest('hex'));
}
