// @vitest-environment jsdom
// H10-REV B2 · «máximo 5 cifras a la vista sin hacer scroll» (orden minimalista de Jelk), medido de forma NO circular. Una CIFRA es un DATO DESTACADO: un texto con
// al menos un dígito, fuera de los plegables y en letra grande (apoyo-cifras.ts). La prueba vieja contaba `[data-cifra]`, un atributo que la pantalla se pone sola:
// un número grande sin ese atributo no se contaba. Esta mira el tamaño de letra del CSS real y cuenta los textos pintados que lo llevan. Con control de mutación.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { armarVistaHoja } from "@/app/operar/hoja/vista";
import { calculoDe, datosCerrada, datosCompletos, datosSinCierres, ID, YAHOO } from "./apoyo-vista.ficticio";
import { CLASES_DE_CIFRA, cifrasDestacadas, clasesDeCifra, tamanoEnPx, UMBRAL_CIFRA_PX } from "./apoyo-cifras";

const MAXIMO = 5;
const ESPECIES = [{ id: ID, nemotecnico: "FICTICIA-A", cantidad: "60" }];
const pintar = (datos = datosCompletos(), yahoo: typeof YAHOO | null = YAHOO): HTMLElement => {
  const raiz = document.createElement("div");
  const vista = armarVistaHoja({ datos, yahoo, calculo: calculoDe(datos, yahoo) });
  raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado: { tipo: "OK", vista }, especies: ESPECIES, elegida: ID }));
  return raiz;
};

describe("las herramientas de la medida", () => {
  it("el tamaño: píxeles, o el mínimo de un clamp; lo que no es de píxeles, NaN", () => {
    expect(tamanoEnPx("24px")).toBe(24);
    expect(tamanoEnPx("clamp(22px, 7vw, 32px)")).toBe(22);
    expect(Number.isNaN(tamanoEnPx("1.2rem"))).toBe(true);
    expect(Number.isNaN(tamanoEnPx(undefined))).toBe(true);
  });
  it("las clases de cifra salen del CSS: las de letra de 18 px o más; una de 17 px no", () => {
    expect(clasesDeCifra([".hoja-a { font-size: 18px } .hoja-b { font-size: 17px } .operar .hoja-c { font-size: clamp(20px, 5vw, 30px) } .otra { font-size: 40px }"])).toEqual(["hoja-a", "hoja-c"]);
  });
  it("el CSS real de la hoja tiene clases de cifra: el precio, la cifra grande y la mediana de la proyección (no es una medida vacía)", () => {
    expect(CLASES_DE_CIFRA).toEqual(expect.arrayContaining(["hoja-precio", "hoja-cifra", "hoja-ren-mediana"]));
    expect(UMBRAL_CIFRA_PX).toBe(18);
  });
  it("cuenta solo textos con dígitos, fuera de un plegable, y no se deja engañar por el atributo data-cifra", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = '<p class="hoja-precio">$ 12</p><p class="hoja-nombre">FICT</p><p class="hoja-cifra" data-cifra="x">—</p><details><p class="hoja-precio">$ 99</p></details><p class="chica" data-cifra="y">3</p>';
    expect(cifrasDestacadas(raiz, ["hoja-precio", "hoja-nombre", "hoja-cifra"])).toEqual(["$ 12"]);
  });
  it("MUTACIÓN: seis números grandes (aunque ninguno lleve data-cifra) pasan el máximo y la medida lo ve; la prueba vieja no", () => {
    const raiz = pintar();
    for (let k = 0; k < 3; k += 1) raiz.querySelector(".hoja-cuerpo")!.insertAdjacentHTML("beforeend", `<p class="hoja-precio">$ ${k + 1}</p>`);
    expect(cifrasDestacadas(raiz, CLASES_DE_CIFRA).length).toBeGreaterThan(MAXIMO);
    expect(raiz.querySelectorAll("[data-cifra]").length, "la prueba circular de antes no los contaba").toBeLessThanOrEqual(MAXIMO);
  });
});

describe("la hoja a la vista: a lo sumo 5 cifras (datos destacados)", () => {
  it.each([
    ["con datos", () => pintar()],
    ["sin posición", () => pintar(datosCerrada(), null)],
    ["datos insuficientes", () => pintar(datosSinCierres(), null)],
  ] as const)("%s", (_nombre, hoja) => {
    const cifras = cifrasDestacadas(hoja(), CLASES_DE_CIFRA);
    expect(cifras.length, `cifras: ${cifras.join(" | ")}`).toBeLessThanOrEqual(MAXIMO);
  });
  it("con datos hay cifras que medir (precio, resultado, costo y proyección): la medida no es vacía", () => {
    expect(cifrasDestacadas(pintar(), CLASES_DE_CIFRA).length).toBeGreaterThanOrEqual(3);
  });
});
