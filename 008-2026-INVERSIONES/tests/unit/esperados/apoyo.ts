// Apoyo de las pruebas de src/esperados (INV-SPEC-18). No es una prueba (no termina en .test.ts). SOLO datos ficticios: especies FICT…, valores inventados.
import { Prisma, type TipoDividendo } from "@prisma/client";
import type { EstadoCruce, FilaCruce } from "@/datos-oficiales/decretos/cruce";
import type { MonedaDecreto } from "@/datos-oficiales/decretos/moneda";
import type { Esperado, DecretoDeEsperado, EntradaCalculo, RetencionEstimada, TrmLeida } from "@/esperados/tipos";
import type { MovimientoTenencia } from "@/plan/tenencia";

export const D = (valor: string | number): Prisma.Decimal => new Prisma.Decimal(valor);
export const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

export const FICT_A = "fict-especie-a";
export const FICT_B = "fict-especie-b";

/** Las fechas ficticias de los casos: anuncio, ex, pago y un «hoy» con la ex y el pago ya pasados. */
export const F = {
  anuncio: dia("2028-02-20"),
  exMenos1: dia("2028-03-09"),
  ex: dia("2028-03-10"),
  exMas1: dia("2028-03-11"),
  pago: dia("2028-03-17"),
  hoy: dia("2028-03-20"),
  compraVieja: dia("2028-01-05"),
} as const;

export const SIN_RETENCION: RetencionEstimada = { origen: "SIN_DATO", tasa: null, base: null };
export const aprendida = (tasa: string, base: RetencionEstimada["base"] = "BRUTO_MENOS_NETO"): RetencionEstimada => ({ origen: "APRENDIDA", tasa: D(tasa), base });

export function decreto(cambios: Partial<DecretoDeEsperado> = {}): DecretoDeEsperado {
  return {
    id: "fict-decreto-1", instrumentoId: FICT_A, tipo: "ORDINARIO", cuota: 1, fechaAnuncio: F.anuncio, valorPorAccion: D("10.5"), moneda: "COP",
    fechaEx: F.ex, fechaPago: F.pago, version: 1, anulada: false, reemplazadoEn: null, ...cambios,
  };
}

export const compra = (fecha: Date, cantidad: bigint): MovimientoTenencia => ({ fecha, cantidad });
export const venta = (fecha: Date, cantidad: bigint): MovimientoTenencia => ({ fecha, cantidad: -cantidad });
/** 100 acciones compradas mucho antes de la ex. */
export const TENENCIA_100: readonly MovimientoTenencia[] = [compra(F.compraVieja, 100n)];

export function entrada(cambios: Partial<EntradaCalculo> = {}): EntradaCalculo {
  return { decretos: [decreto()], movimientos: TENENCIA_100, hoy: F.hoy, retencionEstimada: SIN_RETENCION, trm: null, ...cambios };
}

export const trmDelDia = (valor: string, desde: Date = F.pago): TrmLeida => ({ valor: D(valor), desde, esDelDia: true });
export const trmAnterior = (valor: string, desde: Date): TrmLeida => ({ valor: D(valor), desde, esDelDia: false });

/** Un esperado ya calculado, con todos los campos, para las pruebas del planificador (que no calcula nada). */
export function esperado(cambios: Partial<Esperado> = {}): Esperado {
  return {
    estado: "ESPERADO", motivo: null, instrumentoId: FICT_A, tipoDividendo: "ORDINARIO" as TipoDividendo, fechaAnuncio: F.anuncio, cuota: 1,
    decretoId: "fict-decreto-1", decretoVersion: 1, monedaDecreto: "COP" as MonedaDecreto, valorPorAccion: D("10.5"), fechaDerecho: F.ex, fechaPago: F.pago,
    cantidad: 100n, cantidadFija: true, bruto: D("1050"), brutoCop: D("1050.00"), retencionCop: null, netoCop: D("1050.00"), retencionOrigen: "SIN_DATO",
    retencionTasa: null, trmValor: null, trmDesde: null, provisional: false, etiquetas: [], ...cambios,
  };
}

/** Un grupo de cruce.ts con lo que lee la retención: el estado, la especie, la fecha de pago, bruto y neto (en pesos) y el tipo del decreto. */
export function grupo(p: {
  readonly estado: EstadoCruce;
  readonly fechaPago: Date;
  readonly instrumentoId?: string;
  readonly bruto?: string | null;
  readonly neto?: string | null;
  readonly tipo?: TipoDividendo;
  /** En un grupo EN_USD: el bruto del decreto en dólares. */
  readonly brutoUsd?: string;
}): FilaCruce {
  const enUsd = p.brutoUsd !== undefined;
  const bruto = p.bruto === undefined || p.bruto === null ? null : D(p.bruto);
  const neto = p.neto === undefined || p.neto === null ? null : D(p.neto);
  return {
    estado: p.estado,
    instrumentoId: p.instrumentoId ?? FICT_A,
    fechaPago: p.fechaPago,
    decretos: [{
      decretoId: "fict-decreto-previo", tipo: p.tipo ?? "ORDINARIO", cuota: 1, fechaEx: dia("2027-01-01"), valorPorAccion: D("1"), moneda: enUsd ? "USD" : "COP",
      tenenciaAntesDeLaEx: 100n, bruto: D(enUsd ? p.brutoUsd! : (p.bruto ?? "0")),
    }],
    pagos: [],
    brutoEsperado: enUsd ? null : bruto,
    netoRecibido: neto,
    diferenciaBrutoNeto: !enUsd && bruto !== null && neto !== null ? bruto.sub(neto) : null,
    motivos: [],
  };
}
