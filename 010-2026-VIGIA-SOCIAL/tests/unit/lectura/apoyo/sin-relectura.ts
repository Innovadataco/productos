/** El estado de relectura de quien no ha releído nada. */
import type { EstadoRelectura } from "@/lectura/almacen";

export const SIN_RELECTURA: EstadoRelectura = Object.freeze({
  horaHasta: null,
  horaNoAntesDe: null,
  horaDia: null,
  horaAciertoEn: null,
  horaSinAciertoDesde: null,
  dia: null,
  diaAciertoEn: null,
  diaSinAciertoDesde: null,
  seguidoresDia: null,
  seguidoresAciertoEn: null,
  seguidoresSinAciertoDesde: null,
  propioFallas: 0,
  propioHasta: null,
  propioMotivo: null,
  propioSinLeerDesde: null,
  extrasNoAntesDe: null,
});
