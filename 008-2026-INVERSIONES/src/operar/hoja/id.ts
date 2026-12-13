/**
 * El formato del id de una especie en la hoja de vida (HOJA-SEC M1), puro. Los ids de `instrumento` son cuid de Prisma (25
 * caracteres: minúsculas y dígitos); se acepta de 20 a 32, con un tope de largo para que un parámetro de la URL gigante no llegue
 * a ninguna comparación ni a la base. Lo que no encaja es «no encontrada», sin consultar nada.
 */
export const LARGO_MINIMO_ID = 20;
export const LARGO_MAXIMO_ID = 32;
const FORMATO_ID = /^[a-z0-9]+$/;

export const esIdDeInstrumento = (id: unknown): id is string =>
  typeof id === "string" && id.length >= LARGO_MINIMO_ID && id.length <= LARGO_MAXIMO_ID && FORMATO_ID.test(id);
