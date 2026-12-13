/**
 * S4 · escenarios por horizonte y plazo mínimo (frente R, D-035). Puro, en Decimal; sin texto de pantalla.
 * Por horizonte (1, 3, 6 y 12 meses) toma de S2 la ganancia neta mediana y la del p5 (el escenario malo; negativa = pérdida).
 * El dividendo de la próxima ex se suma a la mediana SOLO si es seguro (COMPRA, cobra CUMPLE, calendario cubierto) y su ex cae
 * a más tardar en la fecha del horizonte; el p5 no lo suma. La fecha del horizonte es la de la orden más los meses, sin fechas
 * intermedias. Impuestos por confirmar: se cuenta el bruto.
 * Plazo mínimo: el PRIMER horizonte cuya mediana con dividendo supera el equilibrio (> 0; cero no lo supera). Si ninguno,
 * NO_VALE_LA_PENA hasta el último horizonte. Una venta no tiene plazo; sin escenarios (datos insuficientes) tampoco.
 */
import { Prisma } from "@prisma/client";
import type { LadoSimulado } from "../simulador/tipos";
import type { EfectoDelDividendo } from "./dividendo";
import type { DecisionProbabilidad } from "./probabilidad";

type Decimal = Prisma.Decimal;
const CERO = new Prisma.Decimal(0);

export interface EscenarioHorizonte {
  readonly mes: number;
  readonly fecha: Date;
  readonly gananciaMediana: Decimal;
  /** El escenario malo: la ganancia neta en el p5 (negativa = pérdida), sin dividendo. */
  readonly gananciaP5: Decimal;
  readonly dividendo: Decimal;
  readonly gananciaMedianaConDividendo: Decimal;
}
export type PlazoMinimo =
  | { readonly estado: "FECHA"; readonly horizonteMeses: number; readonly fecha: string }
  | { readonly estado: "NO_VALE_LA_PENA"; readonly hastaMeses: number };

const MESES_POR_ANIO = 12;

/** La fecha más `meses` meses calendario (UTC); el día que no existe en el mes de llegada cae en su último día. */
export function sumarMeses(fecha: Date, meses: number): Date {
  const total = fecha.getUTCMonth() + meses;
  const anio = fecha.getUTCFullYear() + Math.floor(total / MESES_POR_ANIO);
  const mes = total % MESES_POR_ANIO;
  const diasDelMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes, Math.min(fecha.getUTCDate(), diasDelMes)));
}

/** El bruto de la próxima ex si es seguro que la COMPRA lo cobra y la ex cae a más tardar en `limite`; si no, 0. */
function dividendoHasta(div: EfectoDelDividendo, lado: LadoSimulado, limite: Date): Decimal {
  if (lado !== "COMPRAR" || div.tipo !== "CON_DECRETO" || div.cobra !== "CUMPLE" || !div.calendarioCubreLaEx) return CERO;
  return div.fechaEx.getTime() <= limite.getTime() ? div.bruto : CERO;
}

export function escenariosDe(d: DecisionProbabilidad | null, dividendo: EfectoDelDividendo, lado: LadoSimulado, fechaOrden: Date): readonly EscenarioHorizonte[] | null {
  if (d === null || d.estado !== "OK") return null;
  return d.horizontes.map((h): EscenarioHorizonte => {
    const fecha = sumarMeses(fechaOrden, h.mes);
    const cobrado = dividendoHasta(dividendo, lado, fecha);
    return { mes: h.mes, fecha, gananciaMediana: h.ganancia.mediana, gananciaP5: h.ganancia.p5, dividendo: cobrado, gananciaMedianaConDividendo: h.ganancia.mediana.add(cobrado) };
  });
}

export function plazoMinimo(escenarios: readonly EscenarioHorizonte[] | null, lado: LadoSimulado): PlazoMinimo | null {
  if (lado !== "COMPRAR" || escenarios === null || escenarios.length === 0) return null;
  const primero = escenarios.find((x) => x.gananciaMedianaConDividendo.gt(0));
  if (primero === undefined) return { estado: "NO_VALE_LA_PENA", hastaMeses: escenarios[escenarios.length - 1]!.mes };
  return { estado: "FECHA", horizonteMeses: primero.mes, fecha: primero.fecha.toISOString().slice(0, 10) };
}
