// HOJA-SEC B1 · src/lotes/posiciones.ts mezclaba lo puro (calcularPosiciones y sus tipos) con la lectura de la base. Se separa: el cálculo
// vive en posiciones-calculo.ts, sin base ni server-only (la hoja de vida y quien quiera solo calcular lo usan sin traer el lector);
// posiciones.ts lleva `server-only` y solo lee, y sigue exportando lo de siempre (nadie que lo importe cambia). Datos inventados.
import { readFileSync } from "node:fs";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { calcularPosiciones } from "@/lotes/posiciones-calculo";
import * as lector from "@/lotes/posiciones";

const fuente = (ruta: string) => readFileSync(new URL(`../../../src/${ruta}`, import.meta.url), "utf8");
const D = (n: number) => new Prisma.Decimal(n);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const lote = (id: string, instrumentoId: string, cantidad: bigint, costo: number) => ({ id, instrumentoId, nemotecnico: `N-${instrumentoId}`, fechaCompra: dia("2027-01-04"), cantidad, costo: D(costo) });

describe("calcularPosiciones (puro)", () => {
  it("lo comprado menos lo vendido, y el costo de lo que queda", () => {
    const r = calcularPosiciones({
      lotes: [lote("L1", "e1", 100n, 1000)],
      ventas: [{ id: "V1", instrumentoId: "e1", fecha: dia("2027-03-04"), cantidad: 40n }],
      asignaciones: [{ ventaId: "V1", loteId: "L1", cantidad: 40n, costoBase: D(400), especieLote: "e1", especieVenta: "e1" }],
    });
    expect(r.especiesIncompletas).toEqual([]);
    expect(r.posiciones.map((p) => [p.instrumentoId, p.cantidad, p.costoVivo.toString(), p.lotesVivos])).toEqual([["e1", 60n, "600", 1]]);
  });

  it("una venta sin lotes asignados deja la especie fuera y la informa (nunca una posición negativa)", () => {
    const r = calcularPosiciones({ lotes: [lote("L1", "e1", 100n, 1000)], ventas: [{ id: "V1", instrumentoId: "e1", fecha: dia("2027-03-04"), cantidad: 40n }], asignaciones: [] });
    expect([r.posiciones, r.especiesIncompletas]).toEqual([[], ["e1"]]);
  });

  it("una especie agotada no aparece; sin nada, vacío", () => {
    const agotada = calcularPosiciones({
      lotes: [lote("L1", "e1", 10n, 100)], ventas: [{ id: "V1", instrumentoId: "e1", fecha: dia("2027-03-04"), cantidad: 10n }],
      asignaciones: [{ ventaId: "V1", loteId: "L1", cantidad: 10n, costoBase: D(100), especieLote: "e1", especieVenta: "e1" }],
    });
    expect(agotada.posiciones).toEqual([]);
    expect(calcularPosiciones({ lotes: [], ventas: [], asignaciones: [] })).toEqual({ posiciones: [], especiesIncompletas: [] });
  });
});

describe("la frontera de posiciones", () => {
  it("el cálculo no trae la base ni server-only: sin PrismaClient, sin transacciones, sin `db`", () => {
    const t = fuente("lotes/posiciones-calculo.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(t).not.toMatch(/server-only/);
    expect(t).not.toMatch(/\bPrismaClient\b|\$transaction|\bdb\.|\bfindMany\b/);
  });

  it("el lector lleva server-only primero, lee en una foto y no repite el cálculo", () => {
    const t = fuente("lotes/posiciones.ts");
    expect(t).toMatch(/^(?:\/\*[\s\S]*?\*\/\s*)?import "server-only";/);
    expect(t).toMatch(/\$transaction/);
    expect(t).not.toMatch(/function acumular|function especiesSinCuadrar/);
  });

  it("posiciones.ts sigue exportando lo de siempre, y es la misma función (quien lo importa no cambia)", () => {
    expect(lector.calcularPosiciones).toBe(calcularPosiciones);
    expect(typeof lector.posiciones).toBe("function");
  });

  it("la hoja de vida importa el cálculo, no el lector", () => {
    const t = fuente("operar/hoja/leer.ts");
    expect(t).toMatch(/from "\.\.\/\.\.\/lotes\/posiciones-calculo"/);
    expect(t).not.toMatch(/from "\.\.\/\.\.\/lotes\/posiciones"/);
  });
});
