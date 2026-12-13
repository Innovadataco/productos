/**
 * La fila de riesgo de UNA especie en texto, ya formateada: peso, rendimiento a 1, 3, 6 y 12 meses, volatilidad, caída
 * máxima, dividendo sobre el precio (12 meses) y contribución al riesgo. Es el módulo común que antes vivía en la vista de /analisis (retirada): la hoja de vida de la acción
 * es hoy quien la usa, así que la fila no se calcula ni se escribe dos veces.
 * Puro: solo formato, sobre la fila que ya entregó `analizar()` (src/analisis/analizar.ts). Lo que el motor no calculó se
 * dice en palabras: nunca un 0 inventado.
 */
import type { AnalisisEspecie, VentanaRendimiento } from "@/analisis/tipos";
import { numero, pct } from "@/app/tablero/formato";

const CIEN = 100;

export const SIN_HISTORIA = "sin historia";
export const SIN_HISTORIA_SUFICIENTE = "sin historia suficiente";
export const SIN_CIERRE = "sin cierre";
export const SIN_RIESGO = "sin riesgo que repartir";
export const SIN_CAIDA = "sin caída";
/**
 * Rótulo de la volatilidad de la fila de riesgo: sale de la ventana COMÚN del portafolio (la de la especie más corta). No es
 * la de los rangos de la hoja (ROTULO_VOLATILIDAD_RANGO, historia propia de la acción): las dos cifras pueden diferir.
 */
export const ROTULO_VOLATILIDAD_PORTAFOLIO = "volatilidad en la ventana común del portafolio";

/** Una fracción como porcentaje sin signo, con un decimal: 0,2137 → «21,4 %». */
export const porcentaje = (fraccion: number, decimales = 1): string => `${numero(fraccion * CIEN, decimales)} %`;
/** Una fracción como porcentaje con signo: 0,0473 → «+4,7 %». */
export const conSigno = (fraccion: number): string => pct(fraccion * CIEN);

export interface FilaRiesgo {
  readonly peso: string;
  /** 1, 3, 6 y 12 meses: el rendimiento total (el precio más los dividendos del día del pago, reinvertidos). */
  readonly ventanas: readonly [string, string, string, string];
  readonly volatilidad: string;
  readonly caida: string;
  /** El dividendo de los últimos 12 meses sobre el precio de mercado (no sobre el costo); lo que no se midió, en palabras. */
  readonly dividendo: string;
  readonly contribucion: string;
}

const ventana = (v: VentanaRendimiento): string => (v.estado === "CALCULADA" ? conSigno(v.total) : SIN_HISTORIA);

function ventanas(e: AnalisisEspecie): FilaRiesgo["ventanas"] {
  if (e.historia.estado !== "CON_HISTORIA") return [SIN_HISTORIA, SIN_HISTORIA, SIN_HISTORIA, SIN_HISTORIA];
  const [a, b, c, d] = e.historia.ventanas;
  return [ventana(a), ventana(b), ventana(c), ventana(d)];
}

function caida(e: AnalisisEspecie): string {
  if (e.historia.estado !== "CON_HISTORIA") return SIN_HISTORIA;
  return e.historia.caidaMaxima.estado === "CAIDA" ? porcentaje(e.historia.caidaMaxima.fraccion) : SIN_CAIDA;
}

function dividendo(e: AnalisisEspecie): string {
  if (e.dividendo12m === null) return e.valor === null ? SIN_CIERRE : SIN_HISTORIA;
  const { fraccion, descartados } = e.dividendo12m;
  // Con pagos descartados el rendimiento queda por debajo (tipos.ts): se dice, no se pinta como un dato limpio.
  return descartados === 0 ? porcentaje(fraccion) : `${porcentaje(fraccion)} (${descartados === 1 ? "1 pago" : `${descartados} pagos`} sin tenencia clara)`;
}

function riesgoEspecie(e: AnalisisEspecie): Pick<FilaRiesgo, "volatilidad" | "contribucion"> {
  if (e.riesgo.estado === "SIN_VALOR") return { volatilidad: SIN_CIERRE, contribucion: SIN_CIERRE };
  if (e.riesgo.estado === "SIN_HISTORIA") return { volatilidad: SIN_HISTORIA_SUFICIENTE, contribucion: SIN_HISTORIA_SUFICIENTE };
  const contribucion = e.riesgo.contribucion === null ? SIN_RIESGO : porcentaje(e.riesgo.contribucion.contribucionPct);
  return { volatilidad: porcentaje(e.riesgo.volatilidadAnual), contribucion };
}

/** La fila de una especie VIVA del análisis. */
export function filaDeRiesgo(e: AnalisisEspecie): FilaRiesgo {
  return { peso: e.peso === null ? SIN_CIERRE : porcentaje(e.peso), ventanas: ventanas(e), caida: caida(e), dividendo: dividendo(e), ...riesgoEspecie(e) };
}
