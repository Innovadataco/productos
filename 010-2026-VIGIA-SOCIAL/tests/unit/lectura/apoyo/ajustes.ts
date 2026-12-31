/** Ajustes inventados para las pruebas, con las cifras del plan. */
import type { AjustesRecorrido, EstadoFuente, Fuente } from "@/lectura/tipos";

export const AJUSTES: AjustesRecorrido = Object.freeze({
  ventanaMencionesDias: 7,
  margenVentanaMin: 15,
  retencionTextoHoras: 72,
  porPagina: 20,
  porPaginaHistoria: 50,
  porPaginaSondeo: 5,
  maximoMenciones: 800,
  vueltasParaFalla: 3,
  primeraLecturaMaxPropias: 3_200,
  primeraLecturaTopeMicroUsd: 5_000_000,
  relecturaPropiasDias: 8,
  relecturaHoraMin: 60,
  relecturaHoraAtrasMaxHoras: 24,
  porPaginaRelecturaHora: 20,
  relecturaHoraEsperaMin: 360,
  relecturaHoraMargenMin: 15,
  porPaginaRelecturaDia: 80,
  huellaPropiaBorradaDias: 30,
  borradoPorLote: 500,
  borradoLotesPorPasada: 20,
  maximoPrimeraLectura: 1_000,
});

export const HORA = 3_600_000;
export const DIA = 24 * HORA;
export const AHORA = new Date("2030-01-10T12:00:00.000Z");
export const hace = (ms: number): Date => new Date(AHORA.getTime() - ms);

export const fuenteCon = (fuente: Fuente, cambios: Partial<EstadoFuente> = {}): EstadoFuente => ({
  fuente,
  marca: null,
  marcaEn: null,
  recorrido: null,
  vueltas: 0,
  descartadas: 0,
  apartadas: 0,
  posibleHueco: false,
  historiaParcial: false,
  ...cambios,
});
