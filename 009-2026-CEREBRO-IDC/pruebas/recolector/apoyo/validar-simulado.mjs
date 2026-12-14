/**
 * Validador simulado de la foto: misma interfaz que el de F2
 * (`validarFoto(texto)` -> `{ok:true, foto}` | `{ok:false, codigo}`, nunca lanza).
 * Solo para las pruebas de esta tanda; ninguna prueba importa `sitio/esquema/`.
 */

export const CODIGOS = Object.freeze([
  'TAMANO', 'NO_ASCII', 'JSON', 'DUPLICADA', 'ESQUEMA', 'CAMPO', 'TIPO',
  'LISTA', 'FORMATO', 'RANGO', 'CONDICION', 'COHERENCIA',
]);

const MAXIMO = 64 * 1024;

/**
 * @param {unknown} texto
 * @returns {{ok: true, foto: object} | {ok: false, codigo: string}}
 */
export function validarFoto(texto) {
  if (typeof texto !== 'string') return { ok: false, codigo: 'TIPO' };
  if (Buffer.byteLength(texto, 'utf8') > MAXIMO) return { ok: false, codigo: 'TAMANO' };
  if (/[^\x00-\x7f]/.test(texto)) return { ok: false, codigo: 'NO_ASCII' };
  let foto;
  try {
    foto = JSON.parse(texto);
  } catch {
    return { ok: false, codigo: 'JSON' };
  }
  const esObjeto = foto !== null && typeof foto === 'object' && !Array.isArray(foto);
  if (!esObjeto || foto.esquema !== 'cerebro-1') return { ok: false, codigo: 'ESQUEMA' };
  return { ok: true, foto };
}
