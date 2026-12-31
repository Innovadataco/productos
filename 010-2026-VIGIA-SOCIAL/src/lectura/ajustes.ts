/** Las omisiones documentadas de la lectura (ADR_004). La retención del texto es un parámetro del cliente. */
import type { AjustesLectura } from "./tipos";

/** Cuánto se espera cuando la cuenta de X no deja leer: sin créditos o sin permiso. */
export const ESPERA_DE_CUENTA_MIN = 30;

export const AJUSTES_DE_LECTURA: Omit<AjustesLectura, "retencionTextoHoras"> = Object.freeze({
  ventanaMencionesDias: 7,
  margenVentanaMin: 15,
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
  borradoPorLote: 500,
  borradoLotesPorPasada: 20,
});
