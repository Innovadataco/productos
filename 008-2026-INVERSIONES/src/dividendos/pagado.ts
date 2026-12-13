/**
 * Lo pagado (neto de retención, lo que cobró el dueño de Trii) por especie en una ventana de 12 meses: (hoy − 12 meses, hoy]. Puro; `hoy` entra
 * por argumento. La fracción de escisión NO es un dividendo en dinero y no cuenta (decisión de la Fábrica). Decimal exacto, nunca Float.
 */
import { Prisma } from "@prisma/client";
import { fechaADia, sumarMeses } from "./fechas";
import { TIPO_FRACCION_ESCISION, type Dia, type PagoCobrado } from "./tipos";

export const MESES_PAGADO = 12;

export interface PagadoEspecie {
  readonly instrumentoId: string;
  readonly pagos: number;
  readonly ultimoPago: Dia | null;
  readonly neto: Prisma.Decimal;
}

export interface Pagado {
  /** Por especie con pagos en la ventana, ordenadas por id. */
  readonly porEspecie: PagadoEspecie[];
  readonly netoTotal: Prisma.Decimal;
  readonly pagosTotal: number;
}

export function pagadoNeto(pagos: readonly PagoCobrado[], hoy: Date, meses: number = MESES_PAGADO): Pagado {
  const hasta = fechaADia(hoy);
  const desde = sumarMeses(hasta, -meses);
  const grupos = new Map<string, { pagos: number; ultimo: Dia | null; neto: Prisma.Decimal }>();
  for (const p of pagos) {
    const dia = fechaADia(p.fechaPago);
    if (p.tipo === TIPO_FRACCION_ESCISION || dia <= desde || dia > hasta) continue;
    const g = grupos.get(p.instrumentoId) ?? { pagos: 0, ultimo: null, neto: new Prisma.Decimal(0) };
    grupos.set(p.instrumentoId, { pagos: g.pagos + 1, ultimo: g.ultimo === null || dia > g.ultimo ? dia : g.ultimo, neto: g.neto.add(p.montoNeto) });
  }
  const porEspecie = [...grupos].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([instrumentoId, g]): PagadoEspecie => ({ instrumentoId, pagos: g.pagos, ultimoPago: g.ultimo, neto: g.neto }));
  return {
    porEspecie,
    netoTotal: porEspecie.reduce((s, e) => s.add(e.neto), new Prisma.Decimal(0)),
    pagosTotal: porEspecie.reduce((s, e) => s + e.pagos, 0),
  };
}
