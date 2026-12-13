// @vitest-environment jsdom
// La tarjeta «Lo que todavía no está» del tablero (D1, R8): los decretos de dividendo ya se registran en /edicion/decretos, así que
// «Dividendos que vienen» ya no es lo que falta; quedan el fondo inmobiliario y la caja oficial, tal cual. Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aVista } from "@/app/tablero/serializar";
import { Tablero } from "@/app/tablero/Tablero";
import { D, especie, resumenDe } from "./ficticio";

const VISTA = aVista(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const pantalla = () => {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(Tablero, { vista: VISTA }));
  return raiz;
};

describe("tablero · lo que todavía no está", () => {
  it("ya no muestra «Dividendos que vienen»", () => {
    const raiz = pantalla();
    expect(texto(raiz)).not.toContain("Dividendos que vienen");
    expect(texto(raiz.querySelector("ul.falta"))).not.toMatch(/dividendos/i);
  });

  it("quedan el fondo inmobiliario y la caja oficial, en ese orden, sin tocar su texto", () => {
    const items = [...pantalla().querySelectorAll("ul.falta > li")].map((li) => texto(li));
    expect(items).toEqual(["Fondo inmobiliario con su valor de unidad (SFC)", "Caja oficial de A&V en este resumen · su cuadre ya se ve en Datos oficiales"]);
  });

  it("la tarjeta sigue con su título y su lista", () => {
    const seccion = pantalla().querySelector('section[aria-labelledby="t-falta"]')!;
    expect(texto(seccion.querySelector("h2"))).toBe("Lo que todavía no está");
    expect(seccion.querySelectorAll("ul.falta > li")).toHaveLength(2);
  });
});
