/**
 * Texto de publicaciones de X: separa la tanda de menciones que encabeza una respuesta.
 */

export interface TextoSeparado {
  readonly texto: string;
  /** Usuarios sin arroba, en el orden en que venían. */
  readonly destinatarios: readonly string[];
}

/** Con `y` solo se prueba en la posición actual: no hay reintentos en cada carácter, el coste es lineal. */
const MENCION_INICIAL = /\s*@([A-Za-z0-9_]{1,15})(?=\s|$)/y;

/** Solo en respuestas X antepone menciones; en el resto, una mención inicial es parte de lo que se dijo. */
export function separarDestinatarios(texto: string, esRespuesta: boolean): TextoSeparado {
  if (!esRespuesta) return { texto, destinatarios: [] };
  const patron = new RegExp(MENCION_INICIAL);
  const destinatarios: string[] = [];
  let fin = 0;
  for (let hallada = patron.exec(texto); hallada; hallada = patron.exec(texto)) {
    destinatarios.push(hallada[1]!);
    fin = patron.lastIndex;
  }
  return { texto: fin === 0 ? texto : texto.slice(fin).trimStart(), destinatarios };
}
