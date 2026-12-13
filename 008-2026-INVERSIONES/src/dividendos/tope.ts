/**
 * El tope de filas de las lecturas de /dividendos: se pide TOPE + 1 y, si llega la de más, se corta en el tope y se AVISA (nunca en silencio: unas
 * cifras calculadas con filas de menos, sin decirlo, serían un dato falso). Puro.
 */
export const TOPE_FILAS = 50_000;

export function acotar<T>(filas: readonly T[], tope: number): { readonly filas: T[]; readonly pasoElTope: boolean } {
  return { filas: filas.slice(0, tope), pasoElTope: filas.length > tope };
}

export const avisoDeTope = (nombre: string, tope: number): string => `Hay más de ${tope} filas de ${nombre}: se muestran las primeras ${tope}; el resultado puede estar incompleto.`;
