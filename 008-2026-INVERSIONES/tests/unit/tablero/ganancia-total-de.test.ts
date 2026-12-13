import { describe, expect, it } from "vitest";
import { calcularTablero, gananciaTotalDe } from "@/tablero/calculo";
import { D, dia, especie } from "./ficticio";

const cierre = (precio: number) => ({ precio: D(precio), fecha: dia("2027-06-14"), verificado: false });

describe("gananciaTotalDe (una especie)", () => {
  const entradas = [
    especie({ nemotecnico: "FICTICIA-A", cantidad: 100n, costoVivo: D(1000), cierre: cierre(12), dividendos: D(30), comisiones: D(7), realizada: D(40) }),
    especie({ nemotecnico: "FICTICIA-B", cantidad: 50n, costoVivo: D(2000), cierre: cierre(37), comisiones: D(7) }),
    especie({ nemotecnico: "FICTICIA-C", cantidad: 0n, realizada: D(250), dividendos: D(15), comisiones: D(14) }),
    especie({ nemotecnico: "FICTICIA-D", cantidad: 10n, costoVivo: D(100) }), // viva sin cierre: lo no realizado queda sin dato
  ];
  const t = calcularTablero(entradas);
  const todas = [...t.filas, ...t.cerradas];

  it("es lo no realizado + lo realizado + los dividendos − las comisiones, con lo no realizado sin dato como 0", () => {
    const a = t.filas.find((f) => f.nemotecnico === "FICTICIA-A")!;
    expect(gananciaTotalDe(a).toString()).toBe("263"); // 200 + 40 + 30 − 7
    const d = t.filas.find((f) => f.nemotecnico === "FICTICIA-D")!;
    expect(d.sinVender).toBeNull();
    expect(gananciaTotalDe(d).toString()).toBe("0");
    const c = t.cerradas[0]!;
    expect(gananciaTotalDe(c).toString()).toBe("251"); // 250 + 15 − 14
  });

  it("la suma por especie, vivas y cerradas, es igual a tablero.gananciaTotal", () => {
    const suma = todas.reduce((s, f) => s.add(gananciaTotalDe(f)), D(0));
    expect(suma.equals(t.gananciaTotal)).toBe(true);
    expect(t.gananciaTotal.toString()).toBe("357"); // 263 + (−150 − 7) + 251 + 0
  });
});
