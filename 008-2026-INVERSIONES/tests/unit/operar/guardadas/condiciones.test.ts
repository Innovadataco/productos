// D-038 R5 · la línea de condiciones de la simulación guardada: especie · operación y cantidad · precio límite · precio usado con su fuente y su hora.
// Pura. Datos inventados (2027).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { textoCondiciones } from "@/operar/guardadas/condiciones";
import type { PrecioUsado } from "@/operar/guardadas/tipos";

const SIN = { instanteBarra: null, fechaCierre: null, traidoEn: null, origenYahoo: null, avisoYahoo: null } as const;
const base = { nemotecnico: "FICTICIA-A", lado: "COMPRAR", cantidad: 3n, precioLimite: new Prisma.Decimal("4613.27") } as const;
const con = (precio: PrecioUsado) => textoCondiciones({ ...base, precio });

describe("textoCondiciones", () => {
  it("escrito por el dueño en trii Pro", () => {
    expect(con({ ...SIN, fuente: "ESCRITO_TRII", precio: "5000" })).toBe("FICTICIA-A · Comprar 3 acciones · precio límite $ 4.613,27 · precio usado $ 5.000 (escrito por usted en trii Pro)");
  });
  it("Yahoo, con la hora de la barra en Colombia y su fecha", () => {
    expect(con({ ...SIN, fuente: "YAHOO", precio: "5000", instanteBarra: "2027-03-17T15:35:00.000Z", traidoEn: "2027-03-17T15:40:00.000Z", origenYahoo: "BARRA" })).toBe(
      "FICTICIA-A · Comprar 3 acciones · precio límite $ 4.613,27 · precio usado $ 5.000 (Yahoo, 17-mar-2027 10:35 COT)",
    );
  });
  it("el último cierre, con su fecha", () => {
    expect(con({ ...SIN, fuente: "ULTIMO_CIERRE", precio: "4321.75", fechaCierre: "2027-03-12" })).toBe(
      "FICTICIA-A · Comprar 3 acciones · precio límite $ 4.613,27 · precio usado $ 4.321,75 (último cierre del 12-mar-2027)",
    );
  });
  it("sin cierre: lo dice, no inventa un precio", () => {
    expect(con({ ...SIN, fuente: "SIN_CIERRE", precio: null })).toBe("FICTICIA-A · Comprar 3 acciones · precio límite $ 4.613,27 · sin precio usado (la especie no tiene cierre)");
  });
  it("falla cerrada: Yahoo sin la hora de la barra, o el último cierre sin su fecha, lanzan RangeError (no se rotulan «escrito por usted»)", () => {
    expect(() => con({ ...SIN, fuente: "YAHOO", precio: "5000" })).toThrow(RangeError);
    expect(() => con({ ...SIN, fuente: "ULTIMO_CIERRE", precio: "4321.75" })).toThrow(RangeError);
  });
  it("una venta de una acción, en singular", () => {
    expect(textoCondiciones({ ...base, lado: "VENDER", cantidad: 1n, precio: { ...SIN, fuente: "ESCRITO_TRII", precio: "5000" } })).toMatch(/^FICTICIA-A · Vender 1 acción · /);
  });
  it("nunca dice «no se guarda» ni lleva controles", () => {
    const t = con({ ...SIN, fuente: "ESCRITO_TRII", precio: "5000" });
    expect(t).not.toMatch(/no\s+se\s+guard/i);
    expect(t).not.toMatch(/[\u0000-\u001F]/);
  });
});
