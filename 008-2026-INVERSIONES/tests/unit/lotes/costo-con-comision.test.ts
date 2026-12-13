// El costo CON comisión de compra de lo que queda de cada especie, junto al costo SIN comisión de siempre (frente simulador-costo).
// Lote ficticio: 250 acciones, costoTotal 337.500, comisión 2.025 → sin comisión 337.500 (hoja y tablero: no cambia) y con comisión 339.525.
// Datos inventados (.ficticio.).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { calcularPosiciones, type LoteLeido } from "@/lotes/posiciones-calculo";
import { calcularTablero } from "@/tablero/calculo";
import { especie } from "../tablero/ficticio";

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);
const conComision = (x: unknown): string | undefined => (x as { costoVivoConComision?: Prisma.Decimal }).costoVivoConComision?.toString();
const filaConComision = (x: unknown): string | undefined => (x as { costoConComision?: Prisma.Decimal }).costoConComision?.toString();

// `comision` no es de `LoteLeido` todavía: se arma aparte para que la prueba compile antes y después del arreglo.
const lote = { id: "L1", instrumentoId: "FICT1", nemotecnico: "FICT1", fechaCompra: new Date("2027-01-04T00:00:00Z"), cantidad: 250n, costo: D("337500"), comision: D("2025") };
const leido = (lotes: readonly object[], asignaciones: readonly { ventaId: string; loteId: string; cantidad: bigint; costoBase: Prisma.Decimal }[] = []) =>
  calcularPosiciones({
    lotes: lotes as readonly LoteLeido[],
    ventas: asignaciones.length === 0 ? [] : [{ id: "V1", instrumentoId: "FICT1", fecha: new Date("2027-02-01T00:00:00Z"), cantidad: asignaciones.reduce((s, a) => s + a.cantidad, 0n) }],
    asignaciones: asignaciones.map((a) => ({ ...a, especieLote: "FICT1", especieVenta: "FICT1" })),
  }).posiciones[0]!;

describe("calcularPosiciones · el costo vivo sin comisión no cambia y el de con comisión se suma aparte", () => {
  it("lote entero: sin comisión 337.500 (igual que antes) y con comisión 339.525", () => {
    const p = leido([lote]);
    expect(p.costoVivo.toString()).toBe("337500");
    expect(conComision(p)).toBe("339525");
  });
  it("lote vendido en parte (100 de 250, base 135.000): queda 202.500 sin comisión y 203.715 con comisión (2.025 × 150 / 250 = 1.215 de comisión)", () => {
    const p = leido([lote], [{ ventaId: "V1", loteId: "L1", cantidad: 100n, costoBase: D("135000") }]);
    expect(p.costoVivo.toString()).toBe("202500");
    expect(conComision(p)).toBe("203715");
  });
  it("lote de escisión (comisión 0): las dos cifras son iguales, la comisión no se cuenta dos veces", () => {
    expect(conComision(leido([{ ...lote, comision: D(0) }]))).toBe("337500");
  });
  it("sin la comisión leída (la lectura de la IA no la pide): no se da por cero, queda en null", () => {
    const { comision: _c, ...sinCampo } = lote;
    const p = leido([sinCampo]);
    expect(p.costoVivo.toString()).toBe("337500");
    expect((p as { costoVivoConComision?: unknown }).costoVivoConComision).toBeNull();
  });
  it("dos lotes de la especie: suma el costo con comisión de cada uno", () => {
    const p = leido([lote, { ...lote, id: "L2", cantidad: 50n, costo: D("70000"), comision: D("420") }]);
    expect(p.costoVivo.toString()).toBe("407500");
    expect(conComision(p)).toBe("409945");
  });
});

describe("calcularTablero · la fila lleva las dos cifras, y la ganancia y el cuadre salen sobre el costo SIN comisión, como antes", () => {
  const cierre = { precio: D(1500), fecha: new Date("2027-03-25T00:00:00Z"), verificado: true };
  const entrada = { ...especie({ nemotecnico: "FICT1", cantidad: 250n, costoVivo: D("337500"), cierre, comisiones: D("2025") }), costoConComision: D("339525") };
  it("la fila trae el costo con comisión", () => {
    expect(filaConComision(calcularTablero([entrada]).filas[0])).toBe("339525");
  });
  it("control (verde desde antes): costo vivo, ganancia sin vender y % sobre el costo sin comisión; la total resta las comisiones aparte", () => {
    const t = calcularTablero([entrada]);
    const f = t.filas[0]!;
    expect(f.costoVivo.toString()).toBe("337500");
    expect(f.sinVender!.toString()).toBe("37500");
    expect(f.rentabilidadPct!.toFixed(4)).toBe("11.1111");
    expect(t.gananciaTotal.toString()).toBe("35475"); // 37.500 sin vender − 2.025 de comisiones
  });
});
