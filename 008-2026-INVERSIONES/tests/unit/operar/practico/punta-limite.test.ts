// S-PUNTA · la punta entra en las REFERENCIAS del precio límite («Su precio límite»): la variación del límite frente a la punta de compra y
// de venta que escribió el dueño. No lo reemplaza: el precio lo decide él. Sin punta, las líneas son las de siempre. Datos inventados.
import { describe, expect, it } from "vitest";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { entradaCompleta } from "./apoyo/entrada-vista";
import { D } from "../simulador/apoyo/estado.ficticio";

const PUNTA = { compra: D("4590"), venta: D("4600"), hora: "10:35" };
const SIEMPRE = [
  "+1,16 % frente al cierre del 25-mar-2027 ($ 4.560,5)",
  "+11,89 % frente a su costo promedio con comisión de compra ($ 4.122,88)",
];

describe("el límite con la punta", () => {
  it("sin punta (ausente o null) las líneas son las de siempre", () => {
    expect(aVistaPractica(entradaCompleta()).limite.lineas).toEqual(SIEMPRE);
    expect(aVistaPractica(entradaCompleta({ punta: null })).limite.lineas).toEqual(SIEMPRE);
  });
  it("con punta: dos líneas más, frente a la punta de compra y a la de venta, entre el cierre y el costo promedio", () => {
    expect(aVistaPractica(entradaCompleta({ punta: PUNTA })).limite.lineas).toEqual([
      SIEMPRE[0],
      "+0,51 % frente a la punta de compra que escribió ($ 4.590)",
      "+0,29 % frente a la punta de venta que escribió ($ 4.600)",
      SIEMPRE[1],
    ]);
  });
  it("el titular y el precio límite no cambian: la punta no lo reemplaza", () => {
    const sin = aVistaPractica(entradaCompleta());
    const con = aVistaPractica(entradaCompleta({ punta: PUNTA }));
    expect(con.titular).toBe(sin.titular);
    expect(con.sensibilidad).toEqual(sin.sensibilidad);
    expect(con.resumen).toEqual(sin.resumen);
  });
  it("un límite por debajo de la punta sale con signo menos", () => {
    const v = aVistaPractica(entradaCompleta({ punta: { compra: D("5000"), venta: D("5010"), hora: null } }));
    expect(v.limite.lineas.filter((l) => l.includes("punta"))).toEqual([
      "−7,73 % frente a la punta de compra que escribió ($ 5.000)",
      "−7,92 % frente a la punta de venta que escribió ($ 5.010)",
    ]);
  });
});
