// @vitest-environment jsdom
// S-PUNTA · la punta se ve en la zona [data-decision], DENTRO de un plegado (<details>) cerrado: la pantalla minimalista deja a la vista
// solo el veredicto y las cifras. Sin punta no hay plegado. Datos inventados (FICTICIA-*, 2027).
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import type { Punta } from "@/operar/decision/punta";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra, D, venta } from "./apoyo/calculos.ficticio";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const PUNTA: Punta = { compra: D("1295"), venta: D("1305"), hora: "10:35" };
let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });

const pintar = (r: Parameters<typeof aVistaDecision>[0]) => m.pintar(createElement(Decision, { decision: vistaDe(r) }));
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const plegado = () => zona().querySelector<HTMLDetailsElement>("details[data-punta]");

describe("la decisión en pantalla · la punta (D5: ya no hay plegado propio; la punta es la señal 7 dentro de «Ver detalle»)", () => {
  it("con punta: no hay <details data-punta> ni el texto del spread en la zona", async () => {
    await pintar(compra({ punta: PUNTA }));
    expect(plegado()).toBeNull();
    expect(texto(zona())).not.toContain("punta escrita por usted");
    expect(texto(zona())).not.toContain("medio spread por lado");
  });
  it("una venta tampoco", async () => {
    await pintar(venta("61250", { punta: PUNTA }));
    expect(plegado()).toBeNull();
  });
  it("el último plegado de la zona es el del cálculo", async () => {
    await pintar(compra({ punta: PUNTA }));
    const hijos = [...zona().children].map((e) => e.getAttribute("data-plegado")).filter((x) => x !== null);
    expect(hijos.at(-1)).toBe("calculo");
  });
});
