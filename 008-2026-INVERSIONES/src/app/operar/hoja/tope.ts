/**
 * Los topes de la vista de la hoja de vida (H10): lo que viaja al navegador no crece sin límite aunque la especie tenga una historia enorme.
 * - `TOPE_CIERRES_VISTA`: los cierres de la gráfica, los más recientes (unos 20 años de ruedas); la lectura (`TOPE_CIERRES_HOJA`, 15.000) es otro tope, el de la base.
 * - El historial ya se acota en `TOPE_FILAS_HISTORIAL` (500) y las notas de los decretos en `TOPE_NOTA_DECRETO`.
 * - `TOPE_ORDENES_VISTA` y `TOPE_FECHAS_EX_VISTA` (H10-REV MEDIO-3): las órdenes y las fechas ex que van a la gráfica, las MÁS RECIENTES; lo que queda fuera se cuenta y la gráfica dice «se omiten N».
 * - `TOPE_BYTES_VISTA_HOJA`: el peso máximo de la vista serializada; una prueba arma el peor caso y lo mide (tests/unit/operar/hoja/tope-vista.test.ts), y
 *   `cargarHoja` lo comprueba en cada carga: una vista que lo pasa no se entrega (el guardián, por si otra lista crece sin tope).
 * Puro.
 */
import type { VistaHoja } from "./vista";

export const TOPE_CIERRES_VISTA = 5_000;
export const TOPE_ORDENES_VISTA = 2_000;
export const TOPE_FECHAS_EX_VISTA = 1_000;
export const TOPE_NOTA_DECRETO = 500;
export const TOPE_BYTES_VISTA_HOJA = 768 * 1024;

const codificador = new TextEncoder();

/** Cuántos bytes pesa la vista al viajar (JSON en UTF-8: las tildes, la ▲ y la ▼ pesan más de uno). */
export const bytesDeLaVista = (vista: VistaHoja): number => codificador.encode(JSON.stringify(vista)).length;

/**
 * Las `tope` más recientes de una lista, en orden cronológico (por fecha y, a igual fecha, por id), y cuántas se dejaron fuera. Dentro del tope devuelve la lista tal cual.
 */
export function masRecientes<T>(items: readonly T[], fechaDe: (t: T) => Date, idDe: (t: T) => string, tope: number): { readonly vistas: readonly T[]; readonly omitidas: number } {
  if (items.length <= tope) return { vistas: items, omitidas: 0 };
  const ordenadas = [...items].sort((a, b) => fechaDe(a).getTime() - fechaDe(b).getTime() || (idDe(a) < idDe(b) ? -1 : idDe(a) > idDe(b) ? 1 : 0));
  return { vistas: ordenadas.slice(ordenadas.length - tope), omitidas: items.length - tope };
}
