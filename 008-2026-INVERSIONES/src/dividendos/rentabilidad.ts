/**
 * Rentabilidad por dividendo = dividendos netos pagados en los últimos 12 meses ÷ costo de las acciones. Por especie y del portafolio (la suma de
 * netos ÷ la suma de costos). El costo es el MISMO que usa el tablero: `costoVivo` de `posiciones()` (src/lotes/posiciones.ts: lo que queda de
 * cada lote, sin comisiones); aquí solo llega por argumento. Costo cero o negativo: null (ni 0 ni infinito). Decimal exacto. Puro.
 * Una especie sin posición (costo 0) que cobró en la ventana no entra en la rentabilidad del portafolio (su neto no tiene costo contra el cual
 * medirse): se cuenta en `sinPosicion` y la pantalla lo dice.
 */
import { Prisma } from "@prisma/client";
import type { Pagado } from "./pagado";

const DECIMALES_PCT = 2;
const CIEN = new Prisma.Decimal(100);

export interface RentabilidadEspecie {
  readonly instrumentoId: string;
  readonly neto: Prisma.Decimal;
  readonly costo: Prisma.Decimal;
  /** neto ÷ costo, exacta; null si no hay costo positivo. */
  readonly fraccion: Prisma.Decimal | null;
  /** En %, con 2 decimales (la mitad hacia arriba); null si no hay costo positivo. */
  readonly pct: Prisma.Decimal | null;
}

export interface RentabilidadPortafolio {
  /** Suma de netos de las especies con posición. */
  readonly neto: Prisma.Decimal;
  /** Suma de costos de las especies con posición. */
  readonly costo: Prisma.Decimal;
  readonly fraccion: Prisma.Decimal | null;
  readonly pct: Prisma.Decimal | null;
  /** Especies con posición (costo positivo) que entran. */
  readonly especies: number;
  /** Especies que cobraron en la ventana y ya no tienen posición: no entran. */
  readonly sinPosicion: number;
}

export interface Rentabilidades {
  readonly porEspecie: RentabilidadEspecie[];
  readonly portafolio: RentabilidadPortafolio;
}

const aPct = (fraccion: Prisma.Decimal): Prisma.Decimal => fraccion.mul(CIEN).toDecimalPlaces(DECIMALES_PCT, Prisma.Decimal.ROUND_HALF_UP);

export function rentabilidades(pagado: Pagado, costos: ReadonlyMap<string, Prisma.Decimal>): Rentabilidades {
  const cero = new Prisma.Decimal(0);
  const netos = new Map(pagado.porEspecie.map((e) => [e.instrumentoId, e.neto] as const));
  const ids = [...new Set([...netos.keys(), ...[...costos].filter(([, c]) => c.gt(0)).map(([id]) => id)])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const porEspecie = ids.map((instrumentoId): RentabilidadEspecie => {
    const neto = netos.get(instrumentoId) ?? cero;
    const costo = costos.get(instrumentoId) ?? cero;
    const fraccion = costo.gt(0) ? neto.div(costo) : null;
    return { instrumentoId, neto, costo, fraccion, pct: fraccion === null ? null : aPct(fraccion) };
  });
  const conPosicion = porEspecie.filter((e) => e.costo.gt(0));
  const neto = conPosicion.reduce((s, e) => s.add(e.neto), cero);
  const costo = conPosicion.reduce((s, e) => s.add(e.costo), cero);
  const fraccion = costo.gt(0) ? neto.div(costo) : null;
  return {
    porEspecie,
    portafolio: { neto, costo, fraccion, pct: fraccion === null ? null : aPct(fraccion), especies: conPosicion.length, sinPosicion: porEspecie.filter((e) => !e.costo.gt(0) && e.neto.gt(0)).length },
  };
}
