// @vitest-environment jsdom
// E2' · ALTO-3 (iii) · la nota «Las tarifas de comisión se cargan en Edición › Tarifas de comisión.» se ve para el dueño: al abrir, con tarifa (señal 2 con valor) y sin tarifa
// (señales 2, 3 y 4 SIN_DATO por tarifa). Solo fija lo que ya hay. Datos inventados (FICTICIA-*).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { respuestaDueno, vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { LISTA_COMPRA, senalesDueno, sinDato } from "../decision/apoyo/senales.ficticio";

const NOTA = "Las tarifas de comisión se cargan en Edición › Tarifas de comisión.";
const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const SIN_TARIFA = senalesDueno(LISTA_COMPRA.map((l) => (["comision", "no-perder", "ganancia-real"].includes(String(l.clave)) ? sinDato(String(l.clave), "TARIFA") : l)));
let m: Montaje;
let cuerpo: unknown;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(cuerpo), { status: 200 })));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const notas = () => [...m.contenedor.querySelectorAll("p.nota")].filter((p) => texto(p) === NOTA);
async function pintar(): Promise<void> { await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true })); }
async function simular(): Promise<void> {
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

describe("la nota de dónde se cargan las tarifas, para el dueño", () => {
  it("al abrir, antes de simular: una sola vez", async () => {
    await pintar();
    expect(notas()).toHaveLength(1);
  });
  it("con tarifa (señales con dato): sigue visible, una sola vez, junto al resultado", async () => {
    cuerpo = respuestaDueno(undefined, vistaDuenoFicticia(), senalesDueno(LISTA_COMPRA));
    await pintar();
    await simular();
    expect(m.contenedor.querySelector("[data-decision]")).not.toBeNull();
    expect(notas()).toHaveLength(1);
  });
  it("sin tarifa (señales 2, 3 y 4 SIN_DATO por tarifa): la nota sigue visible, una sola vez", async () => {
    cuerpo = respuestaDueno(undefined, vistaDuenoFicticia(), SIN_TARIFA);
    await pintar();
    await simular();
    expect(m.contenedor.querySelector("[data-sin-dato-principal]")).not.toBeNull();
    expect(notas()).toHaveLength(1);
  });
  it("D2 (iii): en ese mismo render sin tarifa, la nota con su texto exacto y la línea «Sin dato» con «comisión»", async () => {
    cuerpo = respuestaDueno(undefined, vistaDuenoFicticia(), SIN_TARIFA);
    await pintar();
    await simular();
    expect(notas().map((n) => texto(n))).toEqual([NOTA]);
    expect(texto(m.contenedor.querySelector("[data-sin-dato-principal]"))).toMatch(/^Sin dato: .*comisión/);
  });
});
