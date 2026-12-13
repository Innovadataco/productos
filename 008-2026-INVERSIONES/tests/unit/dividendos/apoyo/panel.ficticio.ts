// Datos INVENTADOS del panel de dividendos (especies FICTICIA-*, cifras inventadas, fechas de 2027), armados con las funciones puras reales:
// lo que /dividendos pinta de punta a punta sin base. No es una prueba (no termina en .test.ts).
import { Prisma } from "@prisma/client";
import { controlar, eventosVigentes } from "@/dividendos/controles";
import { pagadoNeto } from "@/dividendos/pagado";
import { proyectar } from "@/dividendos/proyeccion";
import { rentabilidades } from "@/dividendos/rentabilidad";
import type { DecretoEntrada, FilaYahoo, PagoCobrado } from "@/dividendos/tipos";
import type { MovimientoTenencia } from "@/plan/tenencia";
import { HORIZONTES } from "@/app/dividendos/parametros";
import type { ResultadosPanel } from "@/app/dividendos/serializar";
import type { ClaveHorizonte } from "@/app/dividendos/tipos";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (t: string) => new Date(`${t}T00:00:00Z`);
export const HOY = dia("2027-07-01");
export const NEMOTECNICOS = new Map([["id-a", "FICTICIA-A"], ["id-b", "FICTICIA-B"], ["id-c", "FICTICIA-C"]]);

const compra = (cantidad: bigint): MovimientoTenencia[] => [{ fecha: dia("2026-01-05"), cantidad }];
export const MOVIMIENTOS = new Map([["id-a", compra(400n)], ["id-b", compra(250n)], ["id-c", compra(1000n)]]);
export const COSTOS = new Map([["id-a", D("8000000")], ["id-b", D("5100000")], ["id-c", D("3000000")]]);

const cobro = (instrumentoId: string, fechaPago: string, monto: string): PagoCobrado => ({ instrumentoId, tipo: "ORDINARIO", fechaPago: dia(fechaPago), montoNeto: D(monto) });
export const COBRADOS: PagoCobrado[] = [
  cobro("id-a", "2027-03-29", "17600"),
  cobro("id-a", "2026-12-20", "17580.60"),
  cobro("id-b", "2027-03-16", "24000"),
  cobro("id-c", "2027-06-05", "12000"),
];

let n = 0;
const decreto = (instrumentoId: string, cuota: number, anuncio: string, ex: string, pago: string, valor: string): DecretoEntrada => {
  n += 1;
  return { id: `dec-${n}`, instrumentoId, cuota, valorPorAccion: D(valor), fechaAnuncio: dia(anuncio), fechaEx: dia(ex), fechaPago: dia(pago) };
};
export const DECRETOS: DecretoEntrada[] = [
  decreto("id-a", 1, "2027-01-20", "2027-03-15", "2027-03-29", "44"),
  decreto("id-a", 2, "2027-01-20", "2027-12-01", "2027-12-15", "48"),
  decreto("id-c", 1, "2027-05-10", "2027-06-21", "2027-07-15", "15"),
];

const fila = (instrumentoId: string, instante: string, valor: string, traidoEn = "2027-06-30T23:00:00Z"): FilaYahoo => ({ instrumentoId, instante: new Date(instante), valor: D(valor), traidoEn: new Date(traidoEn) });
export const FILAS_YAHOO: FilaYahoo[] = [
  fila("id-a", "2027-03-15T14:30:00Z", "44"),
  fila("id-a", "2026-12-14T14:30:00Z", "44"),
  fila("id-b", "2027-03-02T14:30:00Z", "120"),
  fila("id-b", "2027-03-02T14:31:00Z", "120"),
  fila("id-c", "2027-06-21T14:30:00Z", "25"),
];

export function resultadosFicticios(horizonte: ClaveHorizonte = "1a", filasYahoo: FilaYahoo[] = FILAS_YAHOO): ResultadosPanel {
  const pagado = pagadoNeto(COBRADOS, HOY);
  return {
    hoy: HOY,
    nemotecnicos: NEMOTECNICOS,
    pagado,
    rentabilidades: rentabilidades(pagado, COSTOS),
    proyeccion: proyectar({ decretos: DECRETOS, movimientos: MOVIMIENTOS }, HOY, HORIZONTES[horizonte].meses),
    controlados: controlar({ eventos: eventosVigentes(filasYahoo), cobrados: COBRADOS, decretos: DECRETOS, movimientos: MOVIMIENTOS }),
    horizonte,
  };
}
