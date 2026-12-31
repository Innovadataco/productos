/**
 * Plazo de las pruebas que analizan todo `src/`: crecen con él y en el CI, con cobertura y las demás pruebas a la vez,
 * tardan unas diez veces más que solas. Con el plazo de omisión (5 s) vencerían sin que nada esté mal.
 */
export const PLAZO_DE_TODO_SRC_MS = 30_000;
