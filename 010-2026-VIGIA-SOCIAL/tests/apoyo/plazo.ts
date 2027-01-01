/**
 * Plazo de las pruebas que analizan todo `src/`: crecen con él y en el CI, con cobertura y las demás pruebas a la vez,
 * tardan muchas veces más que solas (la de cabeceras, 0,2 s sola y 5 s allí). Con el plazo de omisión, de 5 s, una
 * puede vencer sin que nada esté mal.
 */
export const PLAZO_DE_TODO_SRC_MS = 30_000;
