/**
 * Una historia (`.jsonl`) que termina SIN salto de linea (cortada a mitad de una escritura o editada a mano) pegaria la fila nueva a la ultima:
 * las dos quedarian en una linea corrupta y se perderian. Quien agrega al final llama a esto con el archivo ya abierto (lectura y escritura) y
 * antepone lo que devuelve a lo que escribe. Solo lee el ultimo byte.
 * @param {import('node:fs/promises').FileHandle} manejador abierto con `O_RDWR`
 * @param {number} tamano bytes que tiene el archivo (`stat().size`)
 * @returns {Promise<string>} `'\n'` si el archivo no esta vacio y su ultimo byte no es un salto de linea; si no, `''`
 */
export async function saltoPendiente(manejador, tamano) {
  if (!Number.isSafeInteger(tamano) || tamano <= 0) return '';
  const ultimo = Buffer.alloc(1);
  const { bytesRead } = await manejador.read(ultimo, 0, 1, tamano - 1);
  return bytesRead === 1 && ultimo[0] !== 0x0a ? '\n' : '';
}
