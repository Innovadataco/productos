// INV-SPEC-18 · F1 (ROJO) · la fecha que da derecho y la cantidad de acciones de un dividendo esperado.
// La fecha que da derecho es la EX que publicó la fuente (el decreto no guarda fecha de registro; no se calcula ninguna ex). La cantidad es la tenencia al
// cierre del día anterior a la ex, por fecha de OPERACIÓN (`tenenciaAntesDeLaEx`, src/plan/tenencia.ts), con los lotes de ESCISION. Bordes: compra el día
// de la ex NO cobra; compra en ex−1 cobra; venta en la ex o después sigue cobrando; venta en ex−1 no cobra. Datos ficticios.
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { movimientosDeEspecies } from "@/plan/resultados-lote";
import type { Db } from "@/plan/acceso";
import { F, FICT_A, TENENCIA_100, compra, dia, decreto, entrada, venta } from "./apoyo";

describe("la fecha que da derecho es la ex del decreto (no se calcula)", () => {
  it("fechaDerecho = la ex publicada; el movimiento esperado cae en la fecha de pago", () => {
    const e = calcularEsperado(entrada());
    expect(e.fechaDerecho).toEqual(F.ex);
    expect(e.fechaPago).toEqual(F.pago);
    expect(e.fechaDerecho).not.toEqual(e.fechaPago);
  });

  it("otra ex publicada da otra fecha de derecho (ninguna regla propia la mueve)", () => {
    const e = calcularEsperado(entrada({ decretos: [decreto({ fechaEx: dia("2028-03-12"), fechaPago: dia("2028-03-24") })] }));
    expect(e.fechaDerecho).toEqual(dia("2028-03-12"));
    expect(e.fechaPago).toEqual(dia("2028-03-24"));
  });
});

describe("los cuatro bordes de la tenencia (ex = 10 mar; hoy ya pasó la ex)", () => {
  const cantidadCon = (...movimientos: ReturnType<typeof compra>[]) => calcularEsperado(entrada({ movimientos: [...TENENCIA_100, ...movimientos] })).cantidad;

  it("una compra el DÍA de la ex NO cobra", () => {
    expect(cantidadCon(compra(F.ex, 50n))).toBe(100n);
  });

  it("una compra en ex − 1 SÍ cobra", () => {
    expect(cantidadCon(compra(F.exMenos1, 50n))).toBe(150n);
  });

  it("una venta el día de la ex sigue cobrando", () => {
    expect(cantidadCon(venta(F.ex, 40n))).toBe(100n);
  });

  it("una venta después de la ex sigue cobrando", () => {
    expect(cantidadCon(venta(F.exMas1, 40n))).toBe(100n);
  });

  it("una venta en ex − 1 NO cobra esas acciones", () => {
    expect(cantidadCon(venta(F.exMenos1, 40n))).toBe(60n);
  });

  it("el bruto usa esa cantidad (valor 10,5 × 150 = 1.575,00 con la compra de ex − 1; 1.050,00 si la compra es del día de la ex)", () => {
    expect(calcularEsperado(entrada({ movimientos: [...TENENCIA_100, compra(F.exMenos1, 50n)] })).brutoCop?.toFixed(2)).toBe("1575.00");
    expect(calcularEsperado(entrada({ movimientos: [...TENENCIA_100, compra(F.ex, 50n)] })).brutoCop?.toFixed(2)).toBe("1050.00");
  });
});

describe("ex futura: cantidad provisional hasta que pase ex − 1", () => {
  // ex = 10 mar. Una compra de 30 el 7 mar y una de 20 el 8 mar; la tenencia que cobra es la del cierre del 9 mar.
  const movimientos = [...TENENCIA_100, compra(dia("2028-03-07"), 30n), compra(dia("2028-03-08"), 20n)];
  const con = (hoy: string) => calcularEsperado(entrada({ movimientos, hoy: dia(hoy) }));

  it("hoy antes de ex − 1: la cantidad es la de hoy (no cuenta lo posterior a hoy) y no es fija", () => {
    const e = con("2028-03-05");
    expect(e.cantidad).toBe(100n);
    expect(e.cantidadFija).toBe(false);
    expect(e.estado).toBe("ESPERADO");
  });

  it("hoy a mitad de camino: la cantidad sube con lo ya operado y sigue sin ser fija", () => {
    const e = con("2028-03-07");
    expect(e.cantidad).toBe(130n);
    expect(e.cantidadFija).toBe(false);
  });

  it("hoy = ex − 1: el día aún no termina, la cantidad no es fija", () => {
    const e = con("2028-03-09");
    expect(e.cantidad).toBe(150n);
    expect(e.cantidadFija).toBe(false);
  });

  it("hoy = la ex: la cantidad ya es la del cierre de ex − 1 y es fija", () => {
    const e = con("2028-03-10");
    expect(e.cantidad).toBe(150n);
    expect(e.cantidadFija).toBe(true);
  });

  it("con la ex pasada la cantidad es fija", () => {
    expect(calcularEsperado(entrada({ movimientos })).cantidadFija).toBe(true);
  });
});

describe("cantidad cero y negativa", () => {
  it("sin ninguna acción: SIN_DERECHO, con todos los montos nulos y cantidad 0", () => {
    const e = calcularEsperado(entrada({ movimientos: [] }));
    expect(e.estado).toBe("SIN_DERECHO");
    expect(e.cantidad).toBe(0n);
    expect([e.bruto, e.brutoCop, e.retencionCop, e.netoCop]).toEqual([null, null, null, null]);
    expect(e.motivo).toBeNull();
  });

  it("comprar y vender todo antes de la ex: SIN_DERECHO", () => {
    expect(calcularEsperado(entrada({ movimientos: [...TENENCIA_100, venta(F.exMenos1, 100n)] })).estado).toBe("SIN_DERECHO");
  });

  it("comprar solo el día de la ex: SIN_DERECHO (no cobra)", () => {
    expect(calcularEsperado(entrada({ movimientos: [compra(F.ex, 100n)] })).estado).toBe("SIN_DERECHO");
  });

  it("tenencia negativa (faltan compras cargadas): REVISAR con motivo TENENCIA_NEGATIVA y la cantidad con su signo", () => {
    const e = calcularEsperado(entrada({ movimientos: [compra(F.compraVieja, 10n), venta(dia("2028-02-01"), 15n)] }));
    expect(e.estado).toBe("REVISAR");
    expect(e.motivo).toBe("TENENCIA_NEGATIVA");
    expect(e.cantidad).toBe(-5n);
  });

  it("un esperado normal no trae motivo", () => {
    const e = calcularEsperado(entrada());
    expect([e.estado, e.motivo]).toEqual(["ESPERADO", null]);
  });
});

describe("lotes de escisión", () => {
  it("un lote de ESCISION antes de la ex suma a la cantidad", () => {
    const e = calcularEsperado(entrada({ movimientos: [...TENENCIA_100, compra(dia("2028-02-15"), 25n)] }));
    expect(e.cantidad).toBe(125n);
  });

  it("de punta a punta con movimientosDeEspecies: las órdenes aprobadas y el lote de ESCISION de la base dan la cantidad", async () => {
    // Una base de mentira que contesta solo lo que movimientosDeEspecies pregunta; los datos son inventados.
    const db = {
      orden: { findMany: async () => [{ instrumentoId: FICT_A, lado: "COMPRA", cantidadCompletada: 100n, fechaOperacion: F.compraVieja }, { instrumentoId: FICT_A, lado: "VENTA", cantidadCompletada: 10n, fechaOperacion: dia("2028-02-01") }] },
      lote: { findMany: async () => [{ instrumentoId: FICT_A, cantidad: 25n, fechaCompra: dia("2028-02-15") }] },
    } as unknown as Db;
    const movimientos = (await movimientosDeEspecies(db, [FICT_A], F.hoy)).get(FICT_A) ?? [];
    expect(calcularEsperado(entrada({ movimientos })).cantidad).toBe(115n);
  });
});
