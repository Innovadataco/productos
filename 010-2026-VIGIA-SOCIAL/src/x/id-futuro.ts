/**
 * Los ids de X llevan la hora dentro. Uno del futuro, tomado como marca, callaría la fuente para siempre:
 * la marca nunca retrocede y X no entrega nada desde ahí.
 */

/** La época pública de los ids de X, en milisegundos desde 1970. */
const EPOCA_IDS_X_MS = BigInt("1288834974657");
/** Los bits bajos del id no son hora. */
const BITS_BAJO_LA_HORA = BigInt(22);
/** Lo que se tolera entre el reloj de X y el nuestro. */
const MARGEN_RELOJ_ID_MS = 5 * 60_000;

/** `id` ya validado como id de X. */
export function idEnElFuturo(id: string, ahora: Date): boolean {
  const fechaMs = (BigInt(id) >> BITS_BAJO_LA_HORA) + EPOCA_IDS_X_MS;
  return fechaMs > BigInt(ahora.getTime() + MARGEN_RELOJ_ID_MS);
}
