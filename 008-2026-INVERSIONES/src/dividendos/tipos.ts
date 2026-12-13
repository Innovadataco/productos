/**
 * Tipos del panel de dividendos (`/dividendos`). Puro: sin base ni servidor. Las entradas las arma `leer.ts` desde la base; los cálculos
 * (`pagado`, `rentabilidad`, `proyeccion`, `controles`, `dial`, `barras`) reciben todo por argumento, con `hoy: Date` inyectado, y no usan
 * reloj, azar, red ni base. Las cifras de dinero son `Prisma.Decimal` (nunca `Float`); los días, `AAAA-MM-DD`.
 * Solo informa.
 */
import type { Prisma } from "@prisma/client";

/** Día `AAAA-MM-DD` (de Colombia para los instantes; la fecha tal cual para las columnas DATE). */
export type Dia = string;
export type Decimal = Prisma.Decimal;

/** Lo que paga Trii por TODA la tenencia, neto de retención. La fracción de escisión NO es un dividendo en dinero y no cuenta en lo pagado. */
export const TIPO_FRACCION_ESCISION = "FRACCION_ESCISION";

export interface PagoCobrado {
  readonly instrumentoId: string;
  readonly tipo: string;
  readonly fechaPago: Date;
  readonly montoNeto: Decimal;
}

/** Un decreto de la fuente oficial que cuenta (vigente, no anulado): una cuota con su valor por acción (bruto) y sus fechas. */
export interface DecretoEntrada {
  readonly id: string;
  readonly instrumentoId: string;
  readonly cuota: number;
  readonly valorPorAccion: Decimal;
  readonly fechaAnuncio: Date;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
}

/** Un decreto de la fuente oficial EN USD que cuenta (DIV-USD): solo se muestra, en dólares y sin convertir; ninguna cuenta en pesos lo recibe. */
export interface DecretoEnUsdEntrada {
  readonly id: string;
  readonly instrumentoId: string;
  readonly cuota: number;
  readonly valorPorAccionUsd: Decimal;
  readonly fechaAnuncio: Date;
  readonly fechaEx: Date;
  readonly fechaPago: Date;
}

/** Una fila de dividendo_yahoo tal como está en la base (puede haber varias por evento si Yahoo corrigió el valor). */
export interface FilaYahoo {
  readonly instrumentoId: string;
  readonly instante: Date;
  readonly valor: Decimal;
  readonly traidoEn: Date;
}

export interface Especie {
  readonly instrumentoId: string;
  readonly nemotecnico: string;
}
