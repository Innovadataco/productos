import { describe, expect, it } from "vitest";
import { realizadaPorEspecieDe, resultadoDeAsignacion, resultadosPorVenta, type AsignacionDeVenta } from "@/tablero/realizada";
import { D } from "./ficticio";

const asig = (o: Partial<AsignacionDeVenta> & { ordenVentaId: string }): AsignacionDeVenta => ({
  instrumentoId: "A", cantidad: 10n, costoBase: D(100), totalInvertido: D(150), cantidadCompletada: 10n, ...o,
});

describe("resultadoDeAsignacion", () => {
  it("es el ingreso prorrateado a lo asignado menos el costo base del lote", () => {
    // Venta de 100 por 1500 en total; esta asignación cubre 60 con costo 600: 900 − 600.
    expect(resultadoDeAsignacion(asig({ ordenVentaId: "V", cantidad: 60n, cantidadCompletada: 100n, totalInvertido: D(1500), costoBase: D(600) })).toString()).toBe("300");
  });
  it("puede ser negativo (venta con pérdida)", () => {
    expect(resultadoDeAsignacion(asig({ ordenVentaId: "V", cantidad: 10n, cantidadCompletada: 10n, totalInvertido: D(80), costoBase: D(100) })).toString()).toBe("-20");
  });
});

describe("resultadosPorVenta", () => {
  it("una venta repartida en dos lotes suma sus dos asignaciones", () => {
    const venta = { ordenVentaId: "V", cantidadCompletada: 100n, totalInvertido: D(1500) };
    const r = resultadosPorVenta([
      asig({ ...venta, cantidad: 60n, costoBase: D(600) }),
      asig({ ...venta, cantidad: 40n, costoBase: D(500) }),
    ]);
    expect(r.get("V")!.toString()).toBe("400"); // 300 + 100
  });
  it("sin asignaciones no hay ventas", () => {
    expect(resultadosPorVenta([]).size).toBe(0);
  });
});

describe("realizadaPorEspecieDe", () => {
  const asignaciones = [
    asig({ ordenVentaId: "V1", instrumentoId: "A", cantidad: 60n, cantidadCompletada: 100n, totalInvertido: D(1500), costoBase: D(600) }),
    asig({ ordenVentaId: "V1", instrumentoId: "A", cantidad: 40n, cantidadCompletada: 100n, totalInvertido: D(1500), costoBase: D(500) }),
    asig({ ordenVentaId: "V2", instrumentoId: "B", cantidad: 10n, cantidadCompletada: 10n, totalInvertido: D(80), costoBase: D(100) }),
  ];
  const fracciones = [{ instrumentoId: "A", montoNeto: D(40) }, { instrumentoId: "C", montoNeto: D(5) }];

  it("agrega por especie las ventas y las fracciones de escisión (costo 0)", () => {
    const m = realizadaPorEspecieDe(asignaciones, fracciones);
    expect(Object.fromEntries([...m].map(([k, v]) => [k, v.toString()]))).toEqual({ A: "440", B: "-20", C: "5" });
  });

  it("la suma de los resultados por venta más las fracciones es igual a lo realizado de la especie", () => {
    const porVenta = resultadosPorVenta(asignaciones.filter((a) => a.instrumentoId === "A"));
    const suma = [...porVenta.values()].reduce((s, v) => s.add(v), D(0)).add(D(40));
    expect(suma.equals(realizadaPorEspecieDe(asignaciones, fracciones).get("A")!)).toBe(true);
  });
});
