// Ayudas de las pruebas de src/bolsa (reloj de la bolsa). Calendario ficticio de 2027. No es una prueba.
import type { CalendarioBvc } from "@/precios/negociacion";

/** Un instante a partir de una hora de Colombia (UTC−5). */
export const cot = (anio: number, mes: number, dia: number, hora = 0, minuto = 0, segundo = 0): Date =>
  new Date(Date.UTC(anio, mes - 1, dia, hora + 5, minuto, segundo));

/** Un día de calendario a medianoche UTC. */
export const dia = (anio: number, mes: number, d: number): Date => new Date(Date.UTC(anio, mes - 1, d));

/** Festivo ficticio el lunes 22-mar-2027 y un puente ficticio el jueves 6 y viernes 7 de mayo; solo 2027 sembrado. */
export const CALENDARIO_2027: CalendarioBvc = {
  noHabiles: new Set(["2027-03-22", "2027-05-06", "2027-05-07"]),
  aniosCubiertos: new Set([2027]),
};

export const SIN_FESTIVOS_2027: CalendarioBvc = { noHabiles: new Set(), aniosCubiertos: new Set([2027]) };

/** Calendario ficticio de 2026 sin festivos, para las pruebas con la fecha del día de hoy del plan. */
export const CALENDARIO_2026: CalendarioBvc = { noHabiles: new Set(), aniosCubiertos: new Set([2026]) };
