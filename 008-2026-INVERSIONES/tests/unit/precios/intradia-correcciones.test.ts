// El cotejo puro del pedido final: lo guardado de hoy (precio vigente) contra lo que Yahoo trae ahora. Sin base ni red.
// Datos inventados: fechas de 2027 y precios como 1.000 → 990.
import { describe, expect, it } from "vitest";
import { cotejar } from "@/precios/intradia/correcciones";

const cot = (hhmm: string): Date => new Date(`2027-02-09T${hhmm}:00-05:00`);
const g = (hhmm: string, precio: string) => ({ instante: cot(hhmm), precio });
const t = (hhmm: string, precio: string) => ({ instante: cot(hhmm), precio });

describe("cotejar", () => {
  it("sin guardadas y sin traídas: nada", () => {
    expect(cotejar([], [])).toEqual({ nuevas: [], corregidas: [], ausentes: [] });
  });

  it("lo mismo guardado y traído (mismo instante y precio): nada que escribir", () => {
    expect(cotejar([g("11:00", "1000"), g("11:01", "995")], [t("11:00", "1000"), t("11:01", "995")])).toEqual({ nuevas: [], corregidas: [], ausentes: [] });
  });

  it("una barra traída que no estaba guardada es nueva", () => {
    const r = cotejar([g("11:00", "1000")], [t("11:00", "1000"), t("15:59", "990")]);
    expect(r.nuevas).toEqual([t("15:59", "990")]);
    expect(r.corregidas).toEqual([]);
    expect(r.ausentes).toEqual([]);
  });

  it("un precio distinto en el mismo instante es una corrección, con el vigente como precio anterior", () => {
    const r = cotejar([g("11:00", "1000")], [t("11:00", "990")]);
    expect(r.corregidas).toEqual([{ instante: cot("11:00"), precioAnterior: "1000", precio: "990" }]);
    expect(r.nuevas).toEqual([]);
  });

  it("una barra guardada que Yahoo ya no publica es ausente, y no se vuelve corrección ni nueva", () => {
    const r = cotejar([g("11:00", "1000"), g("11:01", "995")], [t("11:00", "1000")]);
    expect(r.ausentes).toEqual([cot("11:01")]);
    expect(r.nuevas).toEqual([]);
    expect(r.corregidas).toEqual([]);
  });

  it("compara por valor, no por texto: 990.5 y 990.500000 son lo mismo; 1000 y 1000.0 también", () => {
    expect(cotejar([g("11:00", "990.500000"), g("11:01", "1000.0")], [t("11:00", "990.5"), t("11:01", "1000")])).toEqual({ nuevas: [], corregidas: [], ausentes: [] });
    expect(cotejar([g("11:00", "990.5")], [t("11:00", "990.500001")]).corregidas).toHaveLength(1);
  });

  it("una corrección ya registrada (el vigente ya es 990) y Yahoo diciendo 990: nada; diciendo 985, otra corrección de 990 a 985", () => {
    expect(cotejar([g("11:00", "990")], [t("11:00", "990")]).corregidas).toEqual([]);
    expect(cotejar([g("11:00", "990")], [t("11:00", "985")]).corregidas).toEqual([{ instante: cot("11:00"), precioAnterior: "990", precio: "985" }]);
  });

  it("devuelve las tres listas a la vez, cada una de la más vieja a la más nueva, sin tocar lo que recibe", () => {
    const guardadas = Object.freeze([g("11:02", "1000"), g("11:00", "1000"), g("11:01", "1000")]);
    const traidas = Object.freeze([t("11:03", "980"), t("11:02", "990"), t("11:00", "1000"), t("11:04", "975")]);
    const r = cotejar(guardadas, traidas);
    expect(r.nuevas.map((b) => b.instante.getTime())).toEqual([cot("11:03").getTime(), cot("11:04").getTime()]);
    expect(r.corregidas.map((b) => [b.instante.getTime(), b.precioAnterior, b.precio])).toEqual([[cot("11:02").getTime(), "1000", "990"]]);
    expect(r.ausentes.map((d) => d.getTime())).toEqual([cot("11:01").getTime()]);
  });

  it("el instante se compara por valor (dos objetos Date distintos del mismo momento)", () => {
    const r = cotejar([{ instante: new Date("2027-02-09T16:00:00.000Z"), precio: "1000" }], [{ instante: new Date("2027-02-09T16:00:00.000Z"), precio: "1000" }]);
    expect(r).toEqual({ nuevas: [], corregidas: [], ausentes: [] });
  });

  it("con 10.000 barras sigue siendo lineal y exacto", () => {
    const base = cot("09:30").getTime();
    const guardadas = Array.from({ length: 10_000 }, (_, i) => ({ instante: new Date(base + i * 60_000), precio: "1000" }));
    const traidas = guardadas.map((b, i) => ({ instante: b.instante, precio: i % 100 === 0 ? "990" : "1000" }));
    const inicio = Date.now();
    const r = cotejar(guardadas, traidas);
    expect(Date.now() - inicio).toBeLessThan(1_000);
    expect(r.corregidas).toHaveLength(100);
    expect(r.nuevas).toEqual([]);
    expect(r.ausentes).toEqual([]);
  });
});
