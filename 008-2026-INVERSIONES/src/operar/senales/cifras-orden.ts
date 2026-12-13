/**
 * Módulo HOJA (sin imports): las cifras que admite una orden (cantidad y precio). UNA sola fuente: `exigirOrden` y `exigirMagnitudDeCantidad` (construir.ts) y la forma de las cantidades de la especie en la fila
 * (`esCantidadDeEspecie`, guardadas/fila.ts) la importan de aquí, para que una orden legítima nunca falle cerrada al guardarse. Está aparte para que `fila.ts` no arrastre Prisma (construir.ts la trae).
 */
export const CIFRAS_ORDEN = 20;
