/**
 * Los rangos de las gráficas de tiempo y la resta de meses de calendario. Puro y sin Prisma: lo comparten la evolución
 * del tablero (src/tablero/evolucion.ts, que los vuelve a exportar) y la gráfica de la hoja de vida, que llega al
 * navegador y no puede traer @prisma/client.
 */

/** Rangos de la evolución, contados hacia atrás desde el último punto (en meses de calendario; Todo = desde el inicio). */
export const RANGOS = [["1M", 1], ["3M", 3], ["6M", 6], ["1A", 12], ["TODO", null]] as const;
export type ClaveRango = (typeof RANGOS)[number][0];

/** Resta meses de calendario y ajusta el día al último del mes si no existe (31-mar − 1 = 28-feb). */
export function restarMeses(d: Date, meses: number): Date {
  const anio = d.getUTCFullYear();
  const mes = d.getUTCMonth() - meses;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(d.getUTCDate(), ultimo)));
}
