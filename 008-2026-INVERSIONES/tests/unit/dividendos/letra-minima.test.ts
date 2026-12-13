// La letra de los SVG de /dividendos no baja de 11 px a 375 px de pantalla. Se mide el tamaño EFECTIVO: cada texto del SVG está en unidades de su viewBox y el
// SVG se dibuja a un ancho; en su ancho MÍNIMO (la columna más angosta del dial; el min-width de la gráfica) el texto más chico tiene que seguir en 11 px o más.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dial } from "@/app/dividendos/Dial";
import { ProyeccionBarras } from "@/app/dividendos/ProyeccionBarras";
import { aVistaDividendos } from "@/app/dividendos/serializar";
import { resultadosFicticios } from "./apoyo/panel.ficticio";

const PX_MINIMOS = 11;
const css = readFileSync(new URL("../../../src/app/dividendos/dividendos.css", import.meta.url), "utf8");
const numero = (r: RegExp, fuente: string, que: string): number => {
  const m = r.exec(fuente);
  if (!m) throw new Error(`no encontré ${que} en dividendos.css`);
  return Number(m[1]);
};
const letras = (markup: string): number[] => [...markup.matchAll(/font-size="(\d+(?:\.\d+)?)"/g)].map((m) => Number(m[1]));

describe("letra mínima efectiva", () => {
  const vista = aVistaDividendos(resultadosFicticios("1a"));

  it("el dial: en la columna más angosta de la rejilla, su texto más chico se ve a 11 px o más", () => {
    const columnaMinima = numero(/\.g-dial\s*\{[^}]*minmax\((\d+)px/, css, "el minmax de .g-dial");
    const relleno = numero(/\.dividendos \.dial\s*\{[^}]*padding:\s*\d+px\s+(\d+)px/, css, "el padding de .dial");
    const borde = numero(/\.dividendos \.tarjeta\s*\{[^}]*border:\s*(\d+)px/, css, "el borde de .tarjeta");
    const maximo = numero(/\.dividendos \.dial svg\s*\{[^}]*max-width:\s*(\d+)px/, css, "el max-width del svg del dial");
    const ancho = Math.min(maximo, columnaMinima - 2 * relleno - 2 * borde);
    const texto = Math.min(...letras(renderToStaticMarkup(createElement(Dial, { dial: vista.dials.items[0]! }))));
    expect((texto * ancho) / 200).toBeGreaterThanOrEqual(PX_MINIMOS);
  });

  it.each([[360], [1278]])("la gráfica de barras con lienzo de %d: su ancho mínimo (min-width) conserva la letra en 11 px o más", (ancho) => {
    const base = aVistaDividendos(resultadosFicticios("1a")).proyeccion;
    const markup = renderToStaticMarkup(createElement(ProyeccionBarras, { proyeccion: { ...base, ancho } }));
    const minimo = Number(/min-width:\s*(\d+)px/.exec(markup)?.[1]);
    expect(Number.isFinite(minimo), "el SVG lleva min-width").toBe(true);
    expect((Math.min(...letras(markup)) * minimo) / ancho).toBeGreaterThanOrEqual(PX_MINIMOS);
  });

  it("el detector muerde: un dial en 150 px de columna y letra de 14 daría menos de 11 px", () => {
    expect((14 * (150 - 16 - 2)) / 200).toBeLessThan(PX_MINIMOS);
  });
});
