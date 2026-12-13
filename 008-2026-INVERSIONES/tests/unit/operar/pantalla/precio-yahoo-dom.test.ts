// @vitest-environment jsdom
// El simulador «¿Y si…?» con el precio de Yahoo: prellena el campo de precio actual con su rótulo, lo escrito manda (no se
// pisa al cambiar de especie ni cuando llegan datos nuevos) y sin Yahoo el campo queda vacío y sin rótulo. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";

const ESPECIES = [
  { id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237", yahoo: { precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene" } },
  { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "379", yahoo: { precio: "11,71", rotulo: "Yahoo, 10:40 (dato viejo); escriba el de trii si lo tiene" } },
  { id: "id-ficticia-c", nemotecnico: "FICTICIA-C", cantidad: "5" },
];
let m: Montaje;
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => undefined));
beforeEach(() => { fetchFalso.mockClear(); vi.stubGlobal("fetch", fetchFalso); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });
const control = <T extends HTMLElement>(id: string) => m.contenedor.querySelector<T>(`#${id}`)!;
async function cambiar(el: HTMLInputElement | HTMLSelectElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const rotulo = () => texto(m.contenedor.querySelector("#sim-yahoo"));

describe("Simulador con el precio de Yahoo", () => {
  it("al abrir, la primera especie prellena el campo y muestra el rótulo, citado en la descripción del campo", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("2.345,50");
    expect(rotulo()).toBe("Yahoo, 10:42; escriba el de trii si lo tiene");
    expect(control("sim-precio-actual").getAttribute("aria-describedby")).toContain("sim-yahoo");
  });

  it("al cambiar de especie sin haber escrito, el campo sigue a Yahoo de la nueva; sin dato queda vacío y sin rótulo", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await cambiar(control("sim-especie"), "id-ficticia-b");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("11,71");
    expect(rotulo()).toContain("(dato viejo)");
    await cambiar(control("sim-especie"), "id-ficticia-c");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("");
    expect(m.contenedor.querySelector("#sim-yahoo")).toBeNull();
  });

  it("lo que escribe el dueño manda dentro de la misma especie, también cuando llegan datos nuevos, y el rótulo se quita", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await cambiar(control("sim-precio-actual"), "2.400");
    expect(m.contenedor.querySelector("#sim-yahoo")).toBeNull();
    await m.pintar(createElement(Simulador, { especies: [{ ...ESPECIES[0]!, yahoo: { precio: "9,99", rotulo: "Yahoo, 11:00; escriba el de trii si lo tiene" } }, ...ESPECIES.slice(1)] }));
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("2.400");
  });

  it("lo escrito es de UNA especie: al cambiar de especie queda el Yahoo de la nueva (o vacío) y al volver no reaparece", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await cambiar(control("sim-precio-actual"), "2.400");
    await cambiar(control("sim-especie"), "id-ficticia-b");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("11,71");
    expect(rotulo()).toContain("Yahoo, 10:40");
    await cambiar(control("sim-especie"), "id-ficticia-a");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("2.345,50");
    await cambiar(control("sim-precio-actual"), "2.400");
    await cambiar(control("sim-especie"), "id-ficticia-c");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("");
  });

  it("si el dueño borra el campo, queda vacío aunque haya dato de Yahoo (en esa especie)", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await cambiar(control("sim-precio-actual"), "");
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("");
    expect(m.contenedor.querySelector("#sim-yahoo")).toBeNull();
  });

  it("el pedido lleva el precio prellenado tal cual, o el escrito", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body))).toMatchObject({ precioActual: "2.345,50" });
  });

  it("sin datos de Yahoo en ninguna especie: campo vacío y sin rótulo, como antes", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES.map(({ yahoo: _y, ...e }) => e) }));
    expect(control<HTMLInputElement>("sim-precio-actual").value).toBe("");
    expect(m.contenedor.querySelector("#sim-yahoo")).toBeNull();
  });
});
