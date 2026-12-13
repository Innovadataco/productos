// @vitest-environment jsdom
// La «Opinión de la IA» en la zona de decisión del dueño: hoy ninguna parte del sistema produce una opinión (la IA no la da), así que SIN opinión la tarjeta no aparece
// (ni siquiera plegada: nada en el DOM). Con una opinión (aquí, un dato de prueba que entra por `opinionIa`) va en un <details> nativo CERRADO, el último de la zona.
// Datos inventados.
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra } from "./apoyo/calculos.ficticio";

const OPINION = "Opinión ficticia de prueba sobre esta orden.";
let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const pintar = (opinionIa?: string | null) => m.pintar(createElement(Decision, { decision: aVistaDecision(compra(), null), ...(opinionIa === undefined ? {} : { opinionIa }) }));

describe("sin opinión de la IA no hay tarjeta", () => {
  it("sin la prop, con null y con texto vacío no hay nada de la IA en el DOM: ni el plegado, ni el título, ni un texto vacío", async () => {
    for (const opinion of [undefined, null, "", "   "]) {
      await pintar(opinion);
      expect(zona().querySelector("[data-opinion-ia]"), JSON.stringify(opinion)).toBeNull();
      expect(zona().querySelector("[data-plegado='ia']")).toBeNull();
      expect(texto(zona())).not.toContain("Opinión de la IA");
      expect(texto(zona())).not.toContain("aún no da su opinión");
    }
  });
});

describe("con opinión de la IA, va plegada al final", () => {
  it("es un <details> cerrado, con su resumen «Opinión de la IA» y el texto dentro, el último hijo de la zona", async () => {
    await pintar(OPINION);
    const ia = zona().querySelector<HTMLDetailsElement>("details[data-opinion-ia]")!;
    expect(ia).not.toBeNull();
    expect(ia.open).toBe(false);
    expect(texto(ia.querySelector(":scope > summary"))).toBe("Opinión de la IA");
    expect(texto(ia.querySelector("p"))).toBe(OPINION);
    expect(zona().lastElementChild).toBe(ia);
  });

  it("se suma a los plegados de siempre, sin moverlos: el cálculo y después la IA", async () => {
    await pintar(OPINION);
    expect([...zona().querySelectorAll("details")].map((d) => d.getAttribute("data-plegado"))).toEqual(["calculo", "ia"]);
  });
});
