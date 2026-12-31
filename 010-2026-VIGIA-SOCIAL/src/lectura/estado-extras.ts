/**
 * Si las cifras y los seguidores están al día. Sus fallas no suben al ciclo, así que sin esto nadie se entera.
 */
import type { EstadoRelectura } from "./almacen";
import { DIA_MS, diaUtc } from "./ventana";

export interface Intentos {
  /** Día del último intento. */
  readonly intentoDia: string | null;
  readonly aciertoEn: Date | null;
  readonly sinAciertoDesde: string | null;
}

export interface EstadoExtras {
  readonly cifrasAlDiaHasta: Date | null;
  readonly avisoCifras: boolean;
  readonly seguidoresAlDiaHasta: Date | null;
  readonly avisoSeguidores: boolean;
  /** X pidió esperar: hasta entonces no se leen cifras ni seguidores. `null`: no hay espera. */
  readonly extrasNoAntesDe: Date | null;
}

/** Lo más que esperan los extras: la ventana más larga de X. */
export const ESPERA_EXTRAS_MAXIMA_MS = DIA_MS;

/** La espera vigente, nunca más lejos que la máxima: ni un dato raro ni un reloj corrido los dejan parados. */
export function esperaDeExtras(guardada: Date | null, ahora: Date): Date | null {
  if (guardada === null || guardada <= ahora) return null;
  return new Date(Math.min(guardada.getTime(), ahora.getTime() + ESPERA_EXTRAS_MAXIMA_MS));
}

const ayerDe = (ahora: Date): string => diaUtc(new Date(ahora.getTime() - DIA_MS));

/** Desde qué día va la racha al anotar un intento. Un día que ya tuvo un acierto no cuenta. */
export function rachaAlIntentar(previo: Intentos, ahora: Date): string | null {
  const hoy = diaUtc(ahora);
  if (previo.aciertoEn !== null && diaUtc(previo.aciertoEn) === hoy) return null;
  const sigue = previo.intentoDia === hoy || previo.intentoDia === ayerDe(ahora);
  return sigue ? (previo.sinAciertoDesde ?? hoy) : hoy;
}

/** Dos días seguidos. Sin intentos desde antes de ayer se apaga: quizá ya no hay qué intentar. */
export function hayAviso({ intentoDia, sinAciertoDesde }: Omit<Intentos, "aciertoEn">, ahora: Date): boolean {
  if (intentoDia === null || sinAciertoDesde === null) return false;
  return sinAciertoDesde < intentoDia && intentoDia >= ayerDe(ahora);
}

const laUltima = (a: Date | null, b: Date | null): Date | null => (a !== null && (b === null || a > b) ? a : b);

export function estadoDeExtras(e: EstadoRelectura, ahora: Date): EstadoExtras {
  const hora = { intentoDia: e.horaDia, sinAciertoDesde: e.horaSinAciertoDesde };
  const diaria = { intentoDia: e.dia, sinAciertoDesde: e.diaSinAciertoDesde };
  const seguidores = { intentoDia: e.seguidoresDia, sinAciertoDesde: e.seguidoresSinAciertoDesde };
  return {
    cifrasAlDiaHasta: laUltima(e.horaAciertoEn, e.diaAciertoEn),
    avisoCifras: hayAviso(hora, ahora) || hayAviso(diaria, ahora),
    seguidoresAlDiaHasta: e.seguidoresAciertoEn,
    avisoSeguidores: hayAviso(seguidores, ahora),
    extrasNoAntesDe: esperaDeExtras(e.extrasNoAntesDe, ahora),
  };
}
