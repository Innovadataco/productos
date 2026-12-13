// La minigráfica del tablero: su texto alterno dice que la línea punteada es el costo promedio sin comisiones.
// Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Linea } from "@/app/tablero/Graficas";

const serie = [{ precio: "100" }, { precio: "110" }, { precio: "105" }];

describe("Linea · texto alterno del costo", () => {
  it("con costo: «frente al costo promedio (sin comisiones)»", () => {
    const html = renderToStaticMarkup(createElement(Linea, { serie, costoUnitario: 100, sube: true }));
    expect(html).toContain('aria-label="Precio de los últimos 3 cierres frente al costo promedio (sin comisiones)"');
  });
  it("sin costo: no menciona el costo", () => {
    const html = renderToStaticMarkup(createElement(Linea, { serie, sube: true }));
    expect(html).toContain('aria-label="Precio de los últimos 3 cierres"');
  });
});
