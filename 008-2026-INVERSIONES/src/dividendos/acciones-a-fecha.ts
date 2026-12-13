/**
 * Acciones de una especie en un día, por operación: la regla de `src/plan/tenencia.ts` (las órdenes aprobadas de ingreso y los lotes de escisión
 * suman; las de salida restan). Se reutiliza esa función; aquí solo se le pasa un día `AAAA-MM-DD`. Puro.
 */
import { tenenciaAntesDeLaEx, tenenciaEn, type MovimientoTenencia } from "../plan/tenencia";
import { diaAFecha } from "./fechas";
import type { Dia } from "./tipos";

/** Las acciones al cierre de `dia`: la operación del mismo día ya cuenta. Negativa si faltan ingresos cargados (quien la usa decide). */
export const accionesAFecha = (movimientos: readonly MovimientoTenencia[], dia: Dia): bigint => tenenciaEn(movimientos, diaAFecha(dia));

/**
 * Las acciones que cobran un evento de ese día (la fecha del evento de Yahoo suele ser la fecha ex): las del cierre del día ANTERIOR, la regla
 * de la fecha ex de 008 (`tenenciaAntesDeLaEx`; por verificar con la norma vigente, P12). La operación de ingreso del mismo día no cobra.
 */
export const accionesAntesDelEvento = (movimientos: readonly MovimientoTenencia[], dia: Dia): bigint => tenenciaAntesDeLaEx(movimientos, diaAFecha(dia));
