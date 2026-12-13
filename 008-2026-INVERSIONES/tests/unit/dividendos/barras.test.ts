// La gráfica de barras de la proyección (SVG): una barra por mes con algún pago; relleno liso = decretado, rayado = supuesto (apilado encima).
// Escala común a todas las barras, sin NaN, etiquetas de mes en español. Puro; el SVG lo escribe el componente.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { etiquetaMes, geometriaBarras } from "@/dividendos/barras";
import type { MesProyectado } from "@/dividendos/proyeccion";

const D = (v: string | number) => new Prisma.Decimal(v);
const mes = (m: string, decretado: string, supuesto = "0"): MesProyectado => ({ mes: m, decretadoBruto: D(decretado), supuestoBruto: D(supuesto) });

describe("etiquetaMes · mes en español", () => {
  it.each([["2027-01", "ene-2027"], ["2027-07", "jul-2027"], ["2028-12", "dic-2028"], ["2027-09", "sep-2027"]])("%s → %s", (m, e) => {
    expect(etiquetaMes(m)).toBe(e);
  });

  it("un mes que no existe lanza RangeError", () => {
    for (const malo of ["2027-13", "2027-00", "2027", "x"]) expect(() => etiquetaMes(malo), malo).toThrow(RangeError);
  });
});

describe("geometriaBarras", () => {
  it("el lienzo del mockup (360 × 182), la línea base en 150 y una barra por mes, centradas en su espacio", () => {
    const g = geometriaBarras([mes("2027-07", "15000"), mes("2027-12", "19200")]);
    expect([g.ancho, g.alto, g.baseY, g.barras.length]).toEqual([360, 182, 150, 2]);
    expect(g.barras.map((b) => [b.mes, b.etiqueta, b.centro, b.ancho])).toEqual([["2027-07", "jul-2027", 97.5, 46], ["2027-12", "dic-2027", 262.5, 46]]);
  });

  it("la altura es proporcional al total del mes, con una escala común: la barra mayor llega a la altura máxima", () => {
    const g = geometriaBarras([mes("2027-07", "15000"), mes("2027-12", "19200")]);
    const alto = (i: number) => g.barras[i]!.segmentos.reduce((s, x) => s + x.alto, 0);
    expect(alto(1)).toBeCloseTo(114, 1);
    expect(alto(0) / alto(1)).toBeCloseTo(15000 / 19200, 2);
  });

  it("cada segmento apoya su base en la de abajo: el lleno (decretado) sobre la línea base y el rayado (supuesto) encima", () => {
    const [b] = geometriaBarras([mes("2028-03", "10000", "30000")]).barras;
    const [lleno, rayado] = b!.segmentos;
    expect([lleno!.serie, rayado!.serie]).toEqual(["lleno", "rayado"]);
    expect(lleno!.y + lleno!.alto).toBeCloseTo(150, 1);
    expect(rayado!.y + rayado!.alto).toBeCloseTo(lleno!.y, 1);
    expect(rayado!.alto / lleno!.alto).toBeCloseTo(3, 1);
    expect(b!.total.toString()).toBe("40000");
    expect(b!.yTotal).toBeCloseTo(rayado!.y - 6, 1);
  });

  it("un mes solo decretado tiene un segmento lleno; uno solo supuesto, uno rayado; un mes en cero no trae segmentos", () => {
    const g = geometriaBarras([mes("2027-07", "100"), mes("2027-08", "0", "100"), mes("2027-09", "0", "0")]);
    expect(g.barras.map((b) => b.segmentos.map((s) => s.serie))).toEqual([["lleno"], ["rayado"], []]);
  });

  it("sin meses: sin barras, el lienzo igual", () => {
    expect(geometriaBarras([])).toMatchObject({ ancho: 360, barras: [] });
  });

  it("todo en cero: ninguna altura es NaN (la escala no divide por cero)", () => {
    const g = geometriaBarras([mes("2027-07", "0")]);
    expect(JSON.stringify(g)).not.toMatch(/NaN|Infinity/);
  });

  it("con muchos meses el lienzo se ensancha para que no se encimen (hasta 24 barras) y las etiquetas cortas caben", () => {
    const meses = Array.from({ length: 24 }, (_, i) => mes(`${2027 + Math.floor((i + 6) / 12)}-${String(((i + 6) % 12) + 1).padStart(2, "0")}`, String(1000 + i)));
    const g = geometriaBarras(meses);
    expect(g.ancho).toBeGreaterThan(360);
    const xs = g.barras.map((b) => b.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    g.barras.slice(1).forEach((b, i) => expect(b.x).toBeGreaterThanOrEqual(g.barras[i]!.x + g.barras[i]!.ancho));
    expect(g.barras[0]!.etiquetaCorta).toBe("jul-27");
    expect(g.barras.every((b) => b.etiquetaCorta.length === 6)).toBe(true);
  });

  it("las cifras decimales se miden exactas: la altura sale del cociente Decimal, no de un Float acumulado", () => {
    const g = geometriaBarras([mes("2027-07", "0.1"), mes("2027-08", "0.3")]);
    expect(g.barras[0]!.segmentos[0]!.alto / g.barras[1]!.segmentos[0]!.alto).toBeCloseTo(1 / 3, 2);
  });
});
