/** Cuánto se espera: entre intentos de una mención, entre vueltas con el modelo caído y lo que dura un turno. */
const PRIMER_REINTENTO_MS = 60_000;
const REINTENTO_MAXIMO_MS = 240_000;
const PRIMERA_PARADA_MS = 30_000;
const PARADA_MAXIMA_MS = 300_000;
const HOLGURA_DEL_TURNO_MS = 60_000;

function exigirEnteroPositivo(valor: number): void {
  if (!Number.isInteger(valor) || valor < 1) throw new RangeError("Se esperaba un entero positivo.");
}

export function proximoIntento(fallosPropios: number, ahora: Date): Date {
  exigirEnteroPositivo(fallosPropios);
  // Con un número enorme la potencia da infinito y manda el tope.
  const espera = Math.min(PRIMER_REINTENTO_MS * 4 ** (fallosPropios - 1), REINTENTO_MAXIMO_MS);
  return new Date(ahora.getTime() + espera);
}

export function esperaDelCiclo(paradasSeguidas: number): number {
  exigirEnteroPositivo(paradasSeguidas);
  return Math.min(PRIMERA_PARADA_MS * 2 ** (paradasSeguidas - 1), PARADA_MAXIMA_MS);
}

/** Dos plazos, la mención y la sonda, y holgura: así no hay que renovarlo. */
export function duracionDelTurno(plazoModeloMs: number): number {
  exigirEnteroPositivo(plazoModeloMs);
  return 2 * plazoModeloMs + HOLGURA_DEL_TURNO_MS;
}
