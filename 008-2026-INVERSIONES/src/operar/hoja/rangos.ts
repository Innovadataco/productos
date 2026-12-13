/**
 * Comportamiento del rango elegido en la hoja de vida de la acción: la variación, el máximo, el mínimo, la volatilidad y la
 * caída máxima en 1M · 3M · 6M · 1A · Todo. Puro: sin pantalla, sin base y sin reloj. Nada se calcula aparte:
 * - la variación de 1M, 3M, 6M y 1A es la de `rendimientosEnVentanas` (src/analisis/ventanas.ts), con su misma base;
 * - la caída es `caidaMaxima` (src/analisis/caida.ts) y la volatilidad, `volatilidadAnual` (src/analisis/volatilidad.ts,
 *   la fórmula del motor);
 * - la historia es la de `armarHistoriaPropia` (src/analisis/historia-propia.ts): ajustada por escisiones y saltos.
 * Todas las métricas van en PRECIO AJUSTADO (sin dividendos). El máximo y el mínimo se llevan a la escala del último
 * cierre: sin eventos son los cierres guardados; con un evento, no.
 * Tipos locales: los del contrato de la hoja los define otra rebanada (tipos.ts).
 */
import { caidaMaxima } from "@/analisis/caida";
import { armarHistoriaPropia } from "@/analisis/historia-propia";
import { redondear } from "@/analisis/numeros";
import type { CaidaMaxima, VentanaMeses } from "@/analisis/tipos";
import { indicePrecio, rendimientosEnVentanas } from "@/analisis/ventanas";
import { volatilidadAnual } from "@/analisis/volatilidad";
import { fecha } from "@/app/tablero/formato";
import { primerIndiceDesde } from "@/proyecciones/ajustes";
import type { AccionEntrada, Dia, EntradasProyeccion, Historia } from "@/proyecciones/tipos";
import { hayEvento } from "../practico/especie";
import { ESPECIE_CERRADA } from "./riesgo";
import { diaIso } from "./dia";

export const RANGOS = ["1M", "3M", "6M", "1A", "TODO"] as const;
export type Rango = (typeof RANGOS)[number];

/** Meses de cada rango con ventana propia; «Todo» no tiene. */
const MESES: Readonly<Record<Exclude<Rango, "TODO">, VentanaMeses>> = { "1M": 1, "3M": 3, "6M": 6, "1A": 12 };

/**
 * Ruedas (retornos) mínimas en el rango para medir su comportamiento. Son 15 y no 20 porque un mes de la BVC puede tener
 * solo 19 ruedas por los festivos: con 20 el rango 1M quedaría en «datos insuficientes» con un mes completo.
 */
export const MINIMO_RUEDAS = 15;

/**
 * Rótulo de la volatilidad de los rangos: sale de la historia PROPIA de la acción. No es la de la fila de riesgo
 * (ROTULO_VOLATILIDAD_PORTAFOLIO, de la ventana común del portafolio): las dos cifras pueden diferir.
 */
export const ROTULO_VOLATILIDAD_RANGO = "volatilidad de la acción en el rango";

export const NOTA_PRECIO_AJUSTADO = "Las cifras van en precio ajustado por escisiones y saltos, sin dividendos.";
export const TEXTO_DATOS_INSUFICIENTES = "Datos insuficientes";
export const AVISO_EVENTO = "Hay una escisión o un salto de precio dentro de este rango: las cifras van ajustadas y pueden no coincidir con los cierres guardados.";

export const textoNoAlcanza = (empiezaEl: Dia): string => `La historia empieza el ${fecha(empiezaEl)}: no alcanza.`;

export interface PuntoPrecio {
  readonly precio: number;
  readonly dia: Dia;
}

/**
 * Por qué no hay cifras: SIN_POSICION (la acción ya no está en las posiciones: cerrada), SIN_CIERRES (está, pero sin un solo
 * cierre), SIN_CIERRE_FINAL (el último día de la historia no tiene cierre propio: no se puede anclar la escala),
 * HISTORIA_CORTA (menos de MINIMO_DIAS cierres en total) o POCAS_RUEDAS (menos de MINIMO_RUEDAS en el rango).
 */
export type MotivoInsuficiente = "SIN_POSICION" | "SIN_CIERRES" | "SIN_CIERRE_FINAL" | "HISTORIA_CORTA" | "POCAS_RUEDAS";

export type ComportamientoRango =
  | {
      readonly estado: "CALCULADO";
      readonly rango: Rango;
      readonly desde: Dia;
      readonly hasta: Dia;
      /** Retornos diarios dentro del rango. */
      readonly ruedas: number;
      /** Variación del precio ajustado (fracción: −0,04 es −4 %). */
      readonly variacion: number;
      /** El mayor (su último día) y el menor (su primer día) precio ajustado del rango. */
      readonly maximo: PuntoPrecio;
      readonly minimo: PuntoPrecio;
      /** Anual, de los retornos diarios del rango, sobre la historia propia de la acción. */
      readonly volatilidadAnual: number;
      /** Cómo se llama esa cifra en pantalla: no es la volatilidad de la fila de riesgo. */
      readonly rotuloVolatilidad: typeof ROTULO_VOLATILIDAD_RANGO;
      readonly caidaMaxima: CaidaMaxima;
      readonly evento: boolean;
      readonly avisoEvento: string | null;
      readonly nota: string;
    }
  /**
   * Fuera de las posiciones, sin cierres, con historia corta (menos de MINIMO_DIAS en total) o con menos de MINIMO_RUEDAS en
   * el rango. En todos los motivos `ruedas` son retornos (cierres − 1).
   */
  | { readonly estado: "DATOS_INSUFICIENTES"; readonly rango: Rango; readonly motivo: MotivoInsuficiente; readonly ruedas: number; readonly texto: string }
  | { readonly estado: "HISTORIA_NO_ALCANZA"; readonly rango: Rango; readonly empiezaEl: Dia; readonly texto: string };

export interface EntradaRango {
  /** Una columna: la historia propia de la especie. */
  readonly historia: Historia;
  /** El último cierre real de la especie (SIN ajustar): ancla la escala del precio ajustado. */
  readonly precioFinal: number;
  /** Si una escisión o un salto de la especie cae entre las dos fechas. */
  readonly hayEvento: (desde: Dia, hasta: Dia) => boolean;
}

const insuficiente = (rango: Rango, motivo: MotivoInsuficiente, ruedas: number): ComportamientoRango => ({
  estado: "DATOS_INSUFICIENTES", rango, motivo, ruedas, texto: motivo === "SIN_POSICION" ? ESPECIE_CERRADA : TEXTO_DATOS_INSUFICIENTES,
});

/** El índice de la rueda de la que se mide el rango, o la fecha en que empieza la historia si no alcanza. */
function baseDe(h: Historia, rango: Rango): { readonly base: number; readonly precio: number | null } | null {
  if (rango === "TODO") return { base: 0, precio: null };
  const meses = MESES[rango];
  const v = rendimientosEnVentanas(h).find((x) => x.meses === meses)!;
  return v.estado === "CALCULADA" ? { base: primerIndiceDesde(h.dias, v.desde), precio: v.precio } : null;
}

/** Precio ajustado de cada rueda de `base` a `fin`, a la escala del último cierre. */
const preciosAjustados = (indice: readonly number[], base: number, fin: number, precioFinal: number): number[] =>
  indice.slice(base, fin + 1).map((x) => redondear((precioFinal * x) / indice[fin]!));

function extremos(dias: readonly Dia[], precios: readonly number[]): { readonly maximo: PuntoPrecio; readonly minimo: PuntoPrecio } {
  let min = 0;
  let max = 0;
  precios.forEach((p, j) => {
    if (p < precios[min]!) min = j;
    if (p >= precios[max]!) max = j;
  });
  return { maximo: { precio: precios[max]!, dia: dias[max]! }, minimo: { precio: precios[min]!, dia: dias[min]! } };
}

/** El comportamiento de UN rango sobre una historia de una columna. */
export function comportamientoEnHistoria(e: EntradaRango, rango: Rango): ComportamientoRango {
  const h = e.historia;
  const fin = h.dias.length - 1;
  const medido = baseDe(h, rango);
  if (medido === null) return { estado: "HISTORIA_NO_ALCANZA", rango, empiezaEl: h.dias[0]!, texto: textoNoAlcanza(h.dias[0]!) };
  const { base } = medido;
  const ruedas = fin - base;
  if (ruedas < MINIMO_RUEDAS) return insuficiente(rango, "POCAS_RUEDAS", ruedas);
  const indice = indicePrecio(h);
  const dias = h.dias.slice(base, fin + 1);
  const desde = h.dias[base]!;
  const hasta = h.dias[fin]!;
  const evento = e.hayEvento(desde, hasta);
  return {
    estado: "CALCULADO", rango, desde, hasta, ruedas,
    variacion: medido.precio ?? redondear(indice[fin]! / indice[base]! - 1),
    ...extremos(dias, preciosAjustados(indice, base, fin, e.precioFinal)),
    volatilidadAnual: volatilidadAnual(h, base, fin), rotuloVolatilidad: ROTULO_VOLATILIDAD_RANGO,
    caidaMaxima: caidaMaxima(dias, indice.slice(base, fin + 1)),
    evento, avisoEvento: evento ? AVISO_EVENTO : null, nota: NOTA_PRECIO_AJUSTADO,
  };
}

/** Los cinco rangos de una acción: la historia se arma una sola vez. */
export function comportamientoDeRangos(e: EntradasProyeccion, accion: AccionEntrada | undefined): Readonly<Record<Rango, ComportamientoRango>> {
  const todos = (hacer: (r: Rango) => ComportamientoRango): Record<Rango, ComportamientoRango> =>
    Object.fromEntries(RANGOS.map((r) => [r, hacer(r)])) as Record<Rango, ComportamientoRango>;
  if (accion === undefined) return todos((r) => insuficiente(r, "SIN_POSICION", 0));
  const armado = armarHistoriaPropia(e, accion);
  const posicion = armado.posiciones[0]!;
  if (posicion.estado === "EXCLUIDA_SIN_VALOR") return todos((r) => insuficiente(r, "SIN_CIERRES", 0));
  // `diasTotales` cuenta cierres; `ruedas` son retornos (cierres − 1), la misma unidad que en POCAS_RUEDAS.
  if (posicion.estado === "FIJA_HISTORIA_CORTA") return todos((r) => insuficiente(r, "HISTORIA_CORTA", Math.max(posicion.diasTotales - 1, 0)));
  const ultimo = armado.historia.dias.at(-1)!;
  const cierre = accion.cierres.find((c) => diaIso(c.dia) === ultimo);
  if (cierre === undefined) return todos((r) => insuficiente(r, "SIN_CIERRE_FINAL", armado.historia.dias.length - 1));
  const evento = (desde: Dia, hasta: Dia): boolean => hayEvento({ instrumentoId: accion.instrumentoId, avisos: armado.avisos, escisiones: e.escisiones }, desde, hasta);
  return todos((r) => comportamientoEnHistoria({ historia: armado.historia, precioFinal: cierre.precio, hayEvento: evento }, r));
}
