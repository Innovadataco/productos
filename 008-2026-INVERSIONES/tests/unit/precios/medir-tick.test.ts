// S-TICK · la medición del tick sobre los cierres (src/precios/medir-tick.ts): por rango, cuántos cierres enteros hay, cuántos son
// múltiplos del paso, el porcentaje y el máximo común divisor. Solo conteos y porcentajes: nunca un precio ni una especie.
// Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { medirTick, reporteTick } from "@/precios/medir-tick";

const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
const lote = (...v: (string | number)[]): Prisma.Decimal[] => v.map(D);

describe("medirTick · los rangos", () => {
  it("clasifica por rango: < 5.000, [5.000, 10.000), [10.000, 100.000] y > 100.000", () => {
    const m = medirTick(lote(4995, 5000, 9990, 10000, 100000, 100020));
    expect(m.rangos.map((r) => [r.paso, r.cierres])).toEqual([[5, 1], [10, 2], [20, 2], [20, 1]]);
  });
  it("todos múltiplos del paso: 100 % en cada rango y cumple", () => {
    const m = medirTick(lote(1235, 4990, 5010, 7330, 10020, 85000, 120040));
    expect(m.rangos.map((r) => [r.cierres, r.multiplos, r.pct])).toEqual([[2, 2, "100.00"], [2, 2, "100.00"], [2, 2, "100.00"], [1, 1, "100.00"]]);
    expect(m.cumple).toBe(true);
  });
  it("un cierre que no es múltiplo baja el rango del 100 % y no cumple", () => {
    const m = medirTick(lote(1235, 1237, 7330));
    expect(m.rangos[0]).toMatchObject({ cierres: 2, multiplos: 1, pct: "50.00", cumple: false });
    expect(m.rangos[1]).toMatchObject({ cierres: 1, multiplos: 1, pct: "100.00", cumple: true });
    expect(m.cumple).toBe(false);
  });
  it("el porcentaje se trunca: 9.999 de 10.000 es 99.99 %, nunca 100.00", () => {
    const buenos = Array.from({ length: 9999 }, () => D(5));
    const m = medirTick([...buenos, D(7)]);
    expect(m.rangos[0]).toMatchObject({ cierres: 10000, multiplos: 9999, pct: "99.99", cumple: false });
  });
  it("el mcd lleva tope de 1.000: con tres cierres múltiplos de 1.000 vale 1000, no el precio", () => {
    expect(medirTick(lote(7000, 9000, 9000)).rangos[1]!.mcd).toBe("1000");
  });
  it("B1 · con menos de 3 cierres en un rango no hay mcd: con 1 sería el precio mismo y con 2 casi, así que se muestra «-»", () => {
    const m = medirTick(lote(7330, 7340, 25660, 150040, 150060));
    expect(m.rangos.map((r) => [r.cierres, r.mcd])).toEqual([[0, null], [2, null], [1, null], [2, null]]);
  });
  it("el mcd de los cierres del rango (desde 3 cierres): 5 si hay uno de 5 y otros múltiplos; 20 si todos son de 20; null con menos de 3", () => {
    const m = medirTick(lote(1235, 1240, 1250, 12040, 12060, 12100, 7330));
    expect(m.rangos[0]!.mcd).toBe("5");
    expect(m.rangos[2]!.mcd).toBe("20");
    expect(m.rangos[1]!.mcd).toBeNull();
    expect(m.rangos[3]!.mcd).toBeNull();
  });
  it("rango sin cierres: no baja del 100 % (no hay nada que contradiga), con pct null", () => {
    const m = medirTick(lote(1235));
    expect(m.rangos[1]).toMatchObject({ cierres: 0, multiplos: 0, pct: null, cumple: true });
    expect(m.cumple).toBe(true);
  });
  it("los cierres no enteros se cuentan aparte y quedan fuera de la cuenta de los rangos", () => {
    const m = medirTick(lote(1235, "1235.5", "2000.25"));
    expect(m.noEnteros).toBe(2);
    expect(m.rangos[0]).toMatchObject({ cierres: 1, multiplos: 1 });
  });
  it("M3 · sin cierres: todo en cero y NO cumple, el resultado es SIN_DATOS (no hay nada que contradiga, pero tampoco que confirme)", () => {
    const m = medirTick([]);
    expect(m.rangos.every((r) => r.cierres === 0)).toBe(true);
    expect(m.noEnteros).toBe(0);
    expect(m.cumple).toBe(false);
    expect(m.resultado).toBe("SIN_DATOS");
  });
  it("M3 · solo no enteros o inválidos tampoco es dato: 0 cierres enteros da SIN_DATOS", () => {
    const m = medirTick(lote("1235.5", 0, -3));
    expect(m).toMatchObject({ noEnteros: 1, invalidos: 2, enteros: 0, total: 3, cumple: false, resultado: "SIN_DATOS" });
  });
  it("con cierres enteros que cumplen el resultado es CUMPLE; con uno fuera del tick, NO_CUMPLE", () => {
    expect(medirTick(lote(1235)).resultado).toBe("CUMPLE");
    expect(medirTick(lote(1235, 1237)).resultado).toBe("NO_CUMPLE");
  });
  it("cuenta los enteros y el total (enteros + no enteros + inválidos)", () => {
    expect(medirTick(lote(1235, 7330, "1235.5", 0))).toMatchObject({ enteros: 2, noEnteros: 1, invalidos: 1, total: 4 });
  });
  it("cierres de 6 decimales enteros (1235.000000) cuentan como enteros", () => {
    expect(medirTick(lote("1235.000000")).rangos[0]!.cierres).toBe(1);
  });
  it("precios de 0 o negativos: se descartan como no enteros válidos, no rompen", () => {
    const m = medirTick(lote(0, -5, 1235));
    expect(m.rangos[0]!.cierres).toBe(1);
    expect(m.invalidos).toBe(2);
  });
  it("no muta su entrada y es determinista", () => {
    const e = lote(1235, 7330);
    const antes = JSON.stringify(e);
    expect(medirTick(e)).toEqual(medirTick(e));
    expect(JSON.stringify(e)).toBe(antes);
  });
});

describe("reporteTick · solo conteos, porcentajes y mcd", () => {
  it("una línea por rango y el resultado; código 0 si cumple", () => {
    const r = reporteTick(medirTick(lote(1235, 7330, 25660)));
    expect(r.lineas).toEqual([
      "rango 1 · menos de 5.000 · paso 5 · cierres 1 · múltiplos 1 · 100.00 % · mcd -",
      "rango 2 · de 5.000 a menos de 10.000 · paso 10 · cierres 1 · múltiplos 1 · 100.00 % · mcd -",
      "rango 3 · de 10.000 a 100.000 · paso 20 · cierres 1 · múltiplos 1 · 100.00 % · mcd -",
      "rango 4 · más de 100.000 (sin verificar) · paso 20 · cierres 0 · múltiplos 0 · sin cierres · mcd -",
      "cierres no enteros (fuera de la cuenta): 0",
      "precios inválidos: 0",
      "cierres enteros sobre el total: 3 de 3 · 100.00 %",
      "resultado · CUMPLE",
    ]);
    expect(r.codigoSalida).toBe(0);
    expect(r.lineas.join("\n")).not.toMatch(/7330|25660|1235/);
  });
  it("si algún rango baja del 100 %: resultado NO_CUMPLE y código 3", () => {
    const r = reporteTick(medirTick(lote(1235, 1237)));
    expect(r.lineas.at(-1)).toBe("resultado · NO_CUMPLE");
    expect(r.codigoSalida).toBe(3);
  });
  it("M3 · sin cierres enteros: resultado SIN_DATOS y código 3, nunca CUMPLE con 0", () => {
    const r = reporteTick(medirTick([]));
    expect(r.lineas.at(-1)).toBe("resultado · SIN_DATOS");
    expect(r.lineas).toContain("cierres enteros sobre el total: 0 de 0 · sin precios");
    expect(r.codigoSalida).toBe(3);
  });
  it("B2 · imprime los inválidos y la fracción de enteros sobre el total (con no enteros e inválidos de por medio)", () => {
    const r = reporteTick(medirTick(lote(1235, 7330, "1235.5", 0, -1)));
    expect(r.lineas).toContain("cierres no enteros (fuera de la cuenta): 1");
    expect(r.lineas).toContain("precios inválidos: 2");
    expect(r.lineas).toContain("cierres enteros sobre el total: 2 de 5 · 40.00 %");
    expect(r.lineas.at(-1)).toBe("resultado · CUMPLE");
  });
  it("solo no enteros: SIN_DATOS con la fracción en 0 de N", () => {
    const r = reporteTick(medirTick(lote("1235.5", "1236.5")));
    expect(r.lineas).toContain("cierres enteros sobre el total: 0 de 2 · 0.00 %");
    expect(r.lineas.at(-1)).toBe("resultado · SIN_DATOS");
    expect(r.codigoSalida).toBe(3);
  });
});
