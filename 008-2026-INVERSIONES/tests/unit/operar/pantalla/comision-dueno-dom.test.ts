// @vitest-environment jsdom
// E2' · D7 · candado DOM: lo que la pantalla del dueño dice de la tarifa sale de las SEÑALES, nunca de `vista.comision.fuente` ni de su texto. Con `senales` null y con tarifa dice «sin dato», jamás
// «sin tarifa». Control: si la pantalla pintara `comision.texto` o `fuente`, estas pruebas caen. Datos inventados (FICTICIA-*).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import type { VistaDueno } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { respuestaDueno, vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { LISTA_COMPRA, senalesDueno } from "../decision/apoyo/senales.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
let m: Montaje;
let cuerpo: unknown;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(cuerpo), { status: 200 })));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

async function simularComoDueno(): Promise<string> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true }));
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return m.contenedor.textContent ?? "";
}
const conComision = (comision: VistaDueno["comision"]): VistaDueno => ({ ...vistaDuenoFicticia(), comision });

describe("D7 · el dueño no ve «sin tarifa» ni nada que salga de `fuente`", () => {
  it("con `senales` null y con tarifa en la vista (fuente TARIFA): dice «sin dato» y nunca «sin tarifa»", async () => {
    cuerpo = respuestaDueno(undefined, conComision({ fuente: "TARIFA", valor: "$ 49,95", texto: "calculada con su tarifa de Trii" }), null);
    const t = await simularComoDueno();
    expect(texto(m.contenedor.querySelector('[data-cifra="paga"]')).toLowerCase(), "el nodo de «Paga» (comisión)").toBe("paga: sin dato");
    expect(t).not.toMatch(/sin tarifa/i);
  });
  it("con `senales` null y la vista SIN_TARIFA: tampoco dice «sin tarifa» (solo «sin dato»)", async () => {
    cuerpo = respuestaDueno(undefined, conComision({ fuente: "SIN_TARIFA", valor: null, texto: "sin dato" }), null);
    const t = await simularComoDueno();
    expect(texto(m.contenedor.querySelector('[data-cifra="paga"]')).toLowerCase(), "el nodo de «Paga» (comisión)").toBe("paga: sin dato");
    expect(t).not.toMatch(/sin tarifa/i);
  });
  it("ningún texto visible sale de `comision`: ni su texto, ni su valor, ni los códigos de `fuente`", async () => {
    cuerpo = respuestaDueno(undefined, conComision({ fuente: "SIN_TARIFA", valor: "$ 7.777.777", texto: "TEXTO-DE-LA-FUENTE-QUE-NO-SE-PINTA" }), senalesDueno(LISTA_COMPRA));
    const t = await simularComoDueno();
    expect(texto(m.contenedor.querySelector("[data-decision]"))).not.toBe("");
    expect(t).not.toContain("TEXTO-DE-LA-FUENTE-QUE-NO-SE-PINTA");
    expect(t).not.toContain("7.777.777");
    expect(t).not.toMatch(/SIN_TARIFA|\bTARIFA\b/);
  });
});
