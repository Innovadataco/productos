// Ayudas de las pruebas de la hoja de vida: datos de una especie inventada (FICTICIA-*, fechas de 2027). No es una prueba.
import { Prisma } from "@prisma/client";
import type { Proximo, ProximoEnUsd } from "@/datos-oficiales/decretos/proximos";
import type { DecisionLeida, ReglaLeida } from "@/plan/lectura";
import type { ResultadoDecision } from "@/plan/resultados-lote";
import type { ResultadoHorizonte } from "@/plan/resultado";
import type { FilaYahoo } from "@/dividendos/tipos";
import type { AsignacionHoja, DecretoHoja, VersionDeEspecie, CierreHoja, DatosEspecie, DividendoHoja, EventoHoja, LoteHoja, OrdenHoja } from "@/operar/hoja/tipos";
import { entradas } from "../../proyecciones/ficticio";

export const D = (v: Prisma.Decimal.Value): Prisma.Decimal => new Prisma.Decimal(v);
export const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

export const orden = (o: Partial<OrdenHoja> & { id: string }): OrdenHoja => ({
  lado: "COMPRA", fecha: dia("2027-01-04"), cantidad: 100n, precio: D(10), totalInvertido: D(1000), comision: D(7), ...o,
});
export const lote = (o: Partial<LoteHoja> & { id: string }): LoteHoja => ({
  origen: "COMPRA", ordenId: null, eventoId: null, fecha: dia("2027-01-04"), cantidad: 100n, costo: D(1000), ...o,
});
export const asignacion = (o: AsignacionHoja): AsignacionHoja => o;
export const dividendo = (o: Partial<DividendoHoja> & { id: string }): DividendoHoja => ({
  fechaPago: dia("2027-03-10"), tipo: "ORDINARIO", montoNeto: D(30), eventoId: null, ...o,
});
export const evento = (o: Partial<EventoHoja> & { id: string }): EventoHoja => ({
  tipo: "ESCISION", fecha: dia("2027-02-26"), origenId: "id-fict-a", origenNemotecnico: "FICTICIA-A", destinoId: "id-fict-b", destinoNemotecnico: "FICTICIA-B", razon: D(0.25), ...o,
});
export const cierre = (iso: string, precio: number): CierreHoja => ({
  fecha: dia(iso), precio: D(precio), fuente: "yahoo", traidoEn: new Date(`${iso}T22:00:00Z`), verificado: false,
});

/** Una especie viva: compra 100 a 10 (orden C1, lote L1), vende 40 a 15 (orden V1, 40 del lote L1), un dividendo y dos cierres. */
export function especieViva(extra: Partial<DatosEspecie> = {}): DatosEspecie {
  return {
    hoy: dia("2027-06-15"),
    instrumento: { id: "id-fict-a", nemotecnico: "FICTICIA-A", nombre: "Ficticia A S.A.", dominioEmisor: null },
    // Compra de 100 con comisión 7, 40 vendidas: quedan 60 → con comisión 600 + 7 × 60 / 100 = 604,2.
    posicion: { cantidad: 60n, costoVivo: D(600), costoVivoConComision: D("604.2"), lotesVivos: 1 },
    incompleta: false,
    ordenes: [
      orden({ id: "C1", lado: "COMPRA", fecha: dia("2027-01-04"), cantidad: 100n, precio: D(10), totalInvertido: D(1000), comision: D(7) }),
      orden({ id: "V1", lado: "VENTA", fecha: dia("2027-03-04"), cantidad: 40n, precio: D(15), totalInvertido: D(600), comision: D(7) }),
    ],
    lotes: [lote({ id: "L1", ordenId: "C1", cantidad: 100n, costo: D(1000) })],
    asignaciones: [asignacion({ ordenVentaId: "V1", loteId: "L1", cantidad: 40n, costoBase: D(400) })],
    dividendos: [dividendo({ id: "D1", fechaPago: dia("2027-04-15"), montoNeto: D(33) })],
    eventos: [],
    ultimosCierres: [cierre("2027-06-14", 12), cierre("2027-06-11", 11)],
    entradas: entradas([]),
    proximos: [],
    pagosPendientes: [],
    proximosUsd: [],
    pagosPendientesUsd: [],
    decretos: [],
    yahoo: [],
    versionesPlan: [],
    decisiones: [],
    resultadosDecisiones: new Map(),
    decisionesCortadas: false,
    versionPlan: null,
    reglas: [],
    ...extra,
  };
}

export const proximo = (o: Partial<Proximo> = {}): Proximo => ({
  id: "dec-1", instrumentoId: "id-fict-a", nemotecnico: "FICTICIA-A", tipo: "ORDINARIO", cuota: 1, valorPorAccion: D(25), fechaAnuncio: dia("2027-05-01"),
  fechaEx: dia("2027-07-08"), fechaPago: dia("2027-07-20"), referenciaOficial: "ficticia", version: 1, tenencia: 60n, brutoEstimado: D(1500), ...o,
});

/** Un decreto en USD (DIV-USD): su valor y su bruto quedan en dólares, con otros nombres que los de pesos. */
export const proximoUsd = (o: Partial<ProximoEnUsd> = {}): ProximoEnUsd => ({
  id: "dec-usd", instrumentoId: "id-fict-a", nemotecnico: "FICTICIA-A", tipo: "ORDINARIO", cuota: 3, moneda: "USD", valorPorAccionUsd: D("0.2"), fechaAnuncio: dia("2027-05-01"),
  fechaEx: dia("2027-07-08"), fechaPago: dia("2027-07-20"), referenciaOficial: "sfc:FICT-USD", version: 1, tenencia: 60n, brutoEstimadoUsd: D("12"), ...o,
});

export const regla = (o: Partial<ReglaLeida> = {}): ReglaLeida => ({
  id: "r1", instrumentoId: "id-fict-a", nemotecnico: "FICTICIA-A", conLotes: true, condicion: "CIERRE_BAJO", nivel: D(9), accion: "VENDER", cantidad: null,
  plazoHasta: null, detalle: "ficticia", decisiones: 0, ...o,
});

export const decretoHoja = (o: Partial<DecretoHoja> = {}): DecretoHoja => ({
  id: "dec-1", instrumentoId: "id-fict-a", tipo: "ORDINARIO", cuota: 1, valorPorAccion: D(25), fechaAnuncio: dia("2027-05-01"), fechaEx: dia("2027-07-08"),
  fechaPago: dia("2027-07-20"), referenciaOficial: "sfc:FICT-1", version: 1, nota: null, ...o,
});

/** Una fila de dividendo_yahoo: el instante es el del evento (por omisión, mediodía de Bogotá del día dado). */
export const filaYahoo = (instrumentoId: string, iso: string, valor: number, o: Partial<FilaYahoo> = {}): FilaYahoo => ({
  instrumentoId, instante: new Date(`${iso}T17:00:00Z`), valor: D(valor), traidoEn: new Date(`${iso}T23:00:00Z`), ...o,
});

export const versionPlan = (version: number, vigenteDesde: string, reglas: ReglaLeida[] = []): VersionDeEspecie => ({ version, vigenteDesde: dia(vigenteDesde), motivo: `Motivo ficticio ${version}`, reglas });

export const decision = (o: Partial<DecisionLeida> & { id: string }): DecisionLeida => ({
  fechaDecision: dia("2027-03-09"), registradaEn: new Date("2027-03-09T15:00:00Z"), accion: "COMPRAR", cantidad: 100n, excepcion: false, motivo: "Motivo ficticio",
  nemotecnico: "FICTICIA-A", version: { numero: 1, vigenteDesde: dia("2027-01-01"), motivo: "m" }, regla: null, ordenes: 1, reemplaza: null, reemplazadaPor: null, ...o,
});

export const horizonte = (horizonteDias: 30 | 90, o: Partial<ResultadoHorizonte> = {}): ResultadoHorizonte => ({
  horizonteDias, estado: "CALCULADO", resultadoPrecio: D(100), dividendosPesos: D(0), resultadoPesos: D(100), veredicto: "FUNCIONO", verificado: false,
  incluyeDividendos: true, motivoSinDividendos: null, escisionEnVentana: false, tramos: [], versionCalculo: "plan-resultado-v2", ...o,
});

export const resultado = (decisionId: string, d30: Partial<ResultadoHorizonte> = {}, d90: Partial<ResultadoHorizonte> = {}): ResultadoDecision => ({
  decisionId, d30: horizonte(30, d30), d90: horizonte(90, d90),
});
