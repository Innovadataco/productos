/** El ciclo de las conexiones mira cada pocos segundos: lo que no se arregla solo se anota de hora en hora. */
const ENTRE_AVISOS_MS = 3_600_000;

export const SIN_CLAVE_COMPROBADA = "la clave maestra de su llave no está comprobada: no se toca nada suyo";

/** `true` si esa clave no se ha dicho en la última hora, y entonces la da por dicha. Si el reloj retrocede, se repite. */
export function crearLimiteDeAvisos(ahora: () => Date): (clave: string) => boolean {
  const dichas = new Map<string, number>();
  return (clave) => {
    const momento = ahora().getTime();
    const antes = dichas.get(clave);
    if (antes !== undefined && antes <= momento && momento - antes < ENTRE_AVISOS_MS) return false;
    dichas.set(clave, momento);
    return true;
  };
}
