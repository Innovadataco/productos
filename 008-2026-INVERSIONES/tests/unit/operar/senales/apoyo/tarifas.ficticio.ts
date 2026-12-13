/** Tarifas INVENTADAS para las pruebas de las señales (D-039): la forma de la de trii, no su tarifa. Los decimales van como texto. */
import { Prisma, type LadoOrden } from "@prisma/client";
import type { TarifaSimulada, TarifasVigentes } from "@/operar/simulador/tipos";

export const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);

/** 0,25 %, mínimo $ 12.500, IVA 19 %, sin fijo ni otros cargos. */
export const tarifaTrii = (lado: LadoOrden = "COMPRA", cambios: Partial<TarifaSimulada> = {}): TarifaSimulada => ({
  version: 1,
  comisionista: "TRII",
  lado,
  porcentaje: D("0.25"),
  minimoPorOrden: D("12500"),
  fijoPorOrden: D("0"),
  ivaPct: D("19"),
  otrosCargos: [],
  vigenteDesde: new Date(Date.UTC(2027, 0, 11)),
  ...cambios,
});

export const dosLados = (cambios: Partial<TarifaSimulada> = {}): TarifasVigentes => ({
  COMPRA: tarifaTrii("COMPRA", cambios),
  VENTA: tarifaTrii("VENTA", cambios),
});

/** Sin ninguna comisión: lo recibido y lo pagado son el valor de la orden. */
export const SIN_COMISION: Partial<TarifaSimulada> = { porcentaje: D("0"), minimoPorOrden: D("0"), ivaPct: D("0") };
