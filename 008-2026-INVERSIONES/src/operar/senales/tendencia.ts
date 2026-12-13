/**
 * Señal 6 · tendencia y volatilidad (D-039 §1). Informativa, sin umbral.
 * - Tendencia: la media de los últimos 50 cierres frente a la de los últimos 200, en Decimal exacto.
 * - Volatilidad del mes: la σ anual de `analisis/volatilidad.ts` (retornos diarios de toda la serie) dividida por √12, en %.
 * Entra la serie de cierres de UNA especie, ya leída (día ascendente y precio > 0); el lector de la base es de otra fase. La ventana de la
 * serie (cuánta historia entra) y el filtro de eventos (escisiones, saltos) los fija quien llama: la σ promedia toda la serie que reciba.
 * Con menos de 250 cierres en total: SIN_DATO «HISTORIA_INSUFICIENTE». Una serie desordenada, con días repetidos o con un precio que
 * no es mayor que cero es un defecto de quien llama.
 */
import { Prisma } from "@prisma/client";
import { volatilidadAnual } from "@/analisis/volatilidad";
import type { Historia } from "@/proyecciones/tipos";
import { CIEN, senalInformativa, senalSinDato, texto } from "./construir";
import { MINIMO_CIERRES_TENDENCIA } from "./minimo-cierres";
import type { SenalTendencia, ValorTendencia } from "./tipos";

type Decimal = Prisma.Decimal;

/** Cierres mínimos de la serie: la constante vive en un módulo hoja (la pantalla del dueño no importa el dominio) y se reexporta aquí. */
export { MINIMO_CIERRES_TENDENCIA };
const VENTANA_CORTA = 50;
const VENTANA_LARGA = 200;
const MESES_POR_ANIO_RAIZ = Math.sqrt(12);
const DECIMALES_VOLATILIDAD = 6;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
/** Con formato AAAA-MM-DD Y que el día exista (no «2026-13-45» ni «2026-02-30»). */
const esDiaReal = (dia: string): boolean => DIA.test(dia) && new Date(`${dia}T00:00:00Z`).toISOString().startsWith(dia);

export interface CierreDelDia {
  /** «AAAA-MM-DD». */
  readonly dia: string;
  readonly precio: Decimal;
}
export interface EntradaTendencia {
  /** Día ascendente, sin repetir. */
  readonly cierres: readonly CierreDelDia[];
}

function exigirSerie(cierres: readonly CierreDelDia[]): void {
  cierres.forEach((c, i) => {
    if (!esDiaReal(c.dia) || (i > 0 && c.dia <= cierres[i - 1].dia)) throw new RangeError("Tendencia: los cierres deben venir por día ascendente y sin repetir.");
    if (!(c.precio instanceof Prisma.Decimal) || !c.precio.isFinite() || !c.precio.gt(0)) throw new RangeError("Tendencia: cada cierre debe ser mayor que cero.");
  });
}

const mediaDe = (cierres: readonly CierreDelDia[], n: number): Decimal => cierres.slice(-n).reduce((s, c) => s.add(c.precio), new Prisma.Decimal(0)).div(n);

function volatilidadMensualPct(cierres: readonly CierreDelDia[]): string {
  const T = cierres.length - 1;
  const factores = Float64Array.from({ length: T }, (_, t) => cierres[t + 1].precio.div(cierres[t].precio).toNumber());
  // Con precios extremos el cociente se sale de number (Infinity o 0) y la volatilidad saldría 0 o NaN sin avisar.
  if (!factores.every((f) => Number.isFinite(f) && f > 0)) throw new RangeError("Tendencia: la volatilidad no es finita (precios extremos).");
  const historia: Historia = {
    dias: cierres.map((c) => c.dia),
    T,
    K: 1,
    factores,
    rendimientos: new Float64Array(T),
    ruedasPorMes: 0,
  };
  const mensual = (volatilidadAnual(historia, 0, T) / MESES_POR_ANIO_RAIZ) * CIEN;
  if (!Number.isFinite(mensual)) throw new RangeError("Tendencia: la volatilidad no es finita (precios extremos).");
  return texto(new Prisma.Decimal(mensual).toDecimalPlaces(DECIMALES_VOLATILIDAD));
}

export function senalTendencia(entrada: EntradaTendencia): SenalTendencia {
  exigirSerie(entrada.cierres);
  if (entrada.cierres.length < MINIMO_CIERRES_TENDENCIA) return senalSinDato("tendencia", "HISTORIA_INSUFICIENTE");
  const media50 = mediaDe(entrada.cierres, VENTANA_CORTA);
  const media200 = mediaDe(entrada.cierres, VENTANA_LARGA);
  const valor: ValorTendencia = {
    tendencia: media50.gt(media200) ? "SUBE" : media50.lt(media200) ? "BAJA" : "IGUAL",
    media50: texto(media50),
    media200: texto(media200),
    diferenciaPct: texto(media50.sub(media200).mul(CIEN).div(media200)),
    volatilidadMensualPct: volatilidadMensualPct(entrada.cierres),
  };
  return senalInformativa("tendencia", valor);
}
