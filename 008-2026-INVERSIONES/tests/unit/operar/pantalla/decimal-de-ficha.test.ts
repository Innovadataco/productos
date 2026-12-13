// H10 · `decimalDeFicha`: el inverso del formato de la ficha del precio de Yahoo («2.345,50»), para que la hoja de vida use el MISMO precio que el
// simulador (el del día, ya redondeado a dos decimales) como número. Datos inventados.
import { describe, expect, it } from "vitest";
import { aYahooVista, decimalDeFicha, precioYahooDelDia } from "@/operar/pantalla/precio-yahoo";
import { Prisma } from "@prisma/client";

describe("decimalDeFicha", () => {
  it.each([["2.345,50", "2345.5"], ["11,71", "11.71"], ["1.234.567,00", "1234567"], ["0,05", "0.05"], ["9", "9"]])("«%s» → %s", (texto, esperado) => {
    expect(decimalDeFicha(texto).toString()).toBe(esperado);
  });

  it("es el inverso del formato: el precio que se muestra en el simulador es el que usa la hoja", () => {
    const ahora = new Date("2027-06-15T20:30:00Z");
    const p = precioYahooDelDia([{ id: "b", instante: ahora, precio: new Prisma.Decimal("12345.678"), secuencia: 0 }], ahora)!;
    expect(p.precio).toBe("12.345,68");
    expect(decimalDeFicha(aYahooVista(p).precio).toString()).toBe("12345.68");
  });

  it.each([[""], ["abc"], ["1,2,3"], ["--1"], [" "]])("un texto que no es una ficha («%s») lanza, no devuelve NaN", (texto) => {
    expect(() => decimalDeFicha(texto)).toThrow(TypeError);
  });
});
