/**
 * Proyección BRUTA de pagos a 6, 12 y 24 meses. Pura; `hoy` entra por argumento.
 * - DECRETADO: las cuotas vigentes (los decretos que cuentan) con fecha de pago de hoy en adelante, por la tenencia de HOY; si la ex ya pasó (cobro
 *   pendiente), por la del cierre anterior a la ex (`tenenciaAntesDeLaEx`): lo cobra quien tenía las acciones a tiempo, aunque ya las haya vendido,
 *   y no quien las compró después.
 * - SUPUESTO (lo que no está decretado): el último decreto de cada especie (la fecha de anuncio mayor, todas sus cuotas) repetido año a año en la misma época,
 *   por la tenencia de hoy, y solo si cae en el horizonte y no hay un decretado de esa especie a ±45 días (no se cuenta doble). Una especie con
 *   tenencia y sin ningún decreto no tiene supuesto: se dice «sin decreto anterior».
 * - El horizonte va de hoy hasta el último día antes de cumplirse los meses (6 meses desde el 1-jul: hasta el 31-dic).
 * Los supuestos no son una predicción ni una promesa de pago: la pantalla lo rotula así. Decimal exacto, nunca Float.
 */
import { Prisma } from "@prisma/client";
import { tenenciaAntesDeLaEx, tenenciaEn, type MovimientoTenencia } from "../plan/tenencia";
import { diasEntreDias, fechaADia, mesDe, mismaEpoca, sumarDiasDia, sumarMeses } from "./fechas";
import type { DecretoEntrada, Dia } from "./tipos";

export const HORIZONTES_MESES = [6, 12, 24] as const;
/** Un supuesto a esta distancia (o menos) de un decretado de la misma especie no se cuenta. Por calibrar con datos reales. */
export const VENTANA_SIN_DOBLE_DIAS = 45;

export type Origen = "DECRETADO" | "SUPUESTO";

export interface PagoProyectado {
  readonly instrumentoId: string;
  readonly dia: Dia;
  readonly mes: string;
  readonly cuota: number;
  readonly bruto: Prisma.Decimal;
  readonly origen: Origen;
}

export interface MesProyectado {
  readonly mes: string;
  /** Bruto decretado del mes. */
  readonly decretadoBruto: Prisma.Decimal;
  /** Bruto supuesto del mes. */
  readonly supuestoBruto: Prisma.Decimal;
}

export interface Proyeccion {
  readonly meses: number;
  /** Primer día del horizonte (hoy). */
  readonly desde: Dia;
  /** Último día del horizonte, incluido. */
  readonly hasta: Dia;
  /** Ordenados por día, especie y cuota. */
  readonly pagos: PagoProyectado[];
  /** Solo los meses con algún pago, en orden. */
  readonly porMes: MesProyectado[];
  readonly totalDecretado: Prisma.Decimal;
  readonly totalSupuesto: Prisma.Decimal;
  readonly total: Prisma.Decimal;
  /** Especies con acciones hoy y sin ningún decreto: no tienen supuesto. */
  readonly sinDecretoAnterior: string[];
}

export interface EntradaProyeccion {
  /** Los decretos que cuentan (vigentes y no anulados), de cualquier fecha. */
  readonly decretos: readonly DecretoEntrada[];
  readonly movimientos: ReadonlyMap<string, readonly MovimientoTenencia[]>;
}

const comparar = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function agrupar<T>(filas: readonly T[], clave: (f: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(clave(f), [...(m.get(clave(f)) ?? []), f]);
  return m;
}

/** Las cuotas del último decreto de una especie: las de la fecha de anuncio mayor. */
function ultimoDecreto(decretos: readonly DecretoEntrada[]): DecretoEntrada[] {
  const mayor = decretos.reduce((m, d) => Math.max(m, d.fechaAnuncio.getTime()), Number.NEGATIVE_INFINITY);
  return decretos.filter((d) => d.fechaAnuncio.getTime() === mayor);
}

export function proyectar(entrada: EntradaProyeccion, hoy: Date, meses: number): Proyeccion {
  if (!Number.isInteger(meses) || meses < 1) throw new RangeError("Los meses de la proyección deben ser un entero positivo.");
  const desde = fechaADia(hoy);
  const fin = sumarMeses(desde, meses); // exclusivo
  const hasta = sumarDiasDia(fin, -1);
  const porEspecie = agrupar(entrada.decretos, (d) => d.instrumentoId);
  const pagos: PagoProyectado[] = [];
  const sinDecretoAnterior: string[] = [];

  const acciones = (id: string): bigint => tenenciaEn(entrada.movimientos.get(id) ?? [], hoy);
  const bruto = (valor: Prisma.Decimal, cantidad: bigint): Prisma.Decimal => valor.mul(cantidad.toString());

  for (const [id] of [...entrada.movimientos].sort(([a], [b]) => comparar(a, b))) {
    const cantidad = acciones(id);
    const decretos = porEspecie.get(id) ?? [];
    // El cobro pendiente (ex vencida, pago desde hoy) no depende de lo que se tenga hoy: ni de lo vendido después ni de lo comprado después de la ex.
    for (const d of decretos.filter((x) => x.fechaEx < hoy)) {
      const dia = fechaADia(d.fechaPago);
      const aTiempo = tenenciaAntesDeLaEx(entrada.movimientos.get(id) ?? [], d.fechaEx);
      if (dia >= desde && dia < fin && aTiempo > 0n) pagos.push({ instrumentoId: id, dia, mes: mesDe(dia), cuota: d.cuota, bruto: bruto(d.valorPorAccion, aTiempo), origen: "DECRETADO" });
    }
    if (cantidad <= 0n) continue;
    if (decretos.length === 0) {
      sinDecretoAnterior.push(id);
      continue;
    }
    const decretadosFuturos = decretos.map((d) => fechaADia(d.fechaPago)).filter((d) => d >= desde);
    for (const d of decretos.filter((x) => x.fechaEx >= hoy)) {
      const dia = fechaADia(d.fechaPago);
      if (dia >= desde && dia < fin) pagos.push({ instrumentoId: id, dia, mes: mesDe(dia), cuota: d.cuota, bruto: bruto(d.valorPorAccion, cantidad), origen: "DECRETADO" });
    }
    for (const d of ultimoDecreto(decretos)) {
      const base = fechaADia(d.fechaPago);
      for (let anios = 1; ; anios += 1) {
        const dia = mismaEpoca(base, anios);
        if (dia >= fin) break;
        if (dia < desde) continue;
        if (decretadosFuturos.some((x) => Math.abs(diasEntreDias(x, dia)) <= VENTANA_SIN_DOBLE_DIAS)) continue;
        pagos.push({ instrumentoId: id, dia, mes: mesDe(dia), cuota: d.cuota, bruto: bruto(d.valorPorAccion, cantidad), origen: "SUPUESTO" });
      }
    }
  }

  pagos.sort((a, b) => comparar(a.dia, b.dia) || comparar(a.instrumentoId, b.instrumentoId) || a.cuota - b.cuota);
  const cero = new Prisma.Decimal(0);
  const suma = (origen: Origen): Prisma.Decimal => pagos.filter((p) => p.origen === origen).reduce((s, p) => s.add(p.bruto), cero);
  const porMes = [...agrupar(pagos, (p) => p.mes)].map(([mes, delMes]): MesProyectado => ({
    mes,
    decretadoBruto: delMes.filter((p) => p.origen === "DECRETADO").reduce((s, p) => s.add(p.bruto), cero),
    supuestoBruto: delMes.filter((p) => p.origen === "SUPUESTO").reduce((s, p) => s.add(p.bruto), cero),
  }));
  const totalDecretado = suma("DECRETADO");
  const totalSupuesto = suma("SUPUESTO");
  return { meses, desde, hasta, pagos, porMes, totalDecretado, totalSupuesto, total: totalDecretado.add(totalSupuesto), sinDecretoAnterior };
}
