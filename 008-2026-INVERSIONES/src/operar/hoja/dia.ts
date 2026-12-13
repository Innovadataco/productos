/**
 * El día «AAAA-MM-DD» de una fecha de negocio (medianoche UTC), puro. Un solo lugar para la hoja de vida (serie, proyección, rangos y su vista):
 * `toISOString().slice(0, 10)` no se copia en cada módulo.
 */
export const diaIso = (d: Date): string => d.toISOString().slice(0, 10);
