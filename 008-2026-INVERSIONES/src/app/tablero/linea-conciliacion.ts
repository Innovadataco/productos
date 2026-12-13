/**
 * La línea de la conciliación en el tablero: el corte más reciente, el resultado guardado de su última conciliación y si sigue al día.
 * Puro. (Antes vivía en la pantalla /conciliacion, ya retirada: el detalle está en /datos-oficiales.)
 */
import type { CorteDisponible, Frescura } from "@/conciliacion/leer";
import type { LineaConciliacionVista } from "./tipos";

/** Columnas DATE: el día UTC es el día del dato. */
export const dia = (d: Date): string => d.toISOString().slice(0, 10);

/** `frescura`: si lo guardado sigue al día (leerConciliacion); null si no se leyó. */
export const aLineaDelTablero = (c: CorteDisponible | null, frescura: Frescura | null): LineaConciliacionVista =>
  (c === null ? null : { fechaCorte: dia(c.fechaCorte), resultado: c.resultado, frescura });
