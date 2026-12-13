export const TEXTO_RED_PROHIBIDA: string;
/** Instala el bloqueo de red del proceso; devuelve quien lo deshace. */
export function bloquearRed(): () => void;
