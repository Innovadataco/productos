// @vitest-environment jsdom
// H10 · el botón «Simular operación» de la hoja de vida abre el simulador con la acción precargada (`especieInicial`). Solo la especie elegida
// al abrir: el dueño la puede cambiar, un id que no está en la lista se ignora (queda la primera) y sin él todo es como antes. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { montar, type Montaje } from "../../graficas/dom";

const ESPECIES = [
  { id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237", yahoo: { precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene" } },
  { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "379", yahoo: { precio: "11,71", rotulo: "Yahoo, 10:40; escriba el de trii si lo tiene" } },
];
let m: Montaje;
beforeEach(() => { vi.stubGlobal("fetch", vi.fn()); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });
const sel = () => m.contenedor.querySelector<HTMLSelectElement>("#sim-especie")!;
const precio = () => m.contenedor.querySelector<HTMLInputElement>("#sim-precio-actual")!.value;

describe("Simulador con `especieInicial`", () => {
  it("abre con esa especie elegida y su precio de Yahoo, no con la primera", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, especieInicial: "id-ficticia-b" }));
    expect(sel().value).toBe("id-ficticia-b");
    expect(precio()).toBe("11,71");
  });

  it("un id que no está en la lista, o ninguno, deja la primera", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, especieInicial: "no-existe" }));
    expect(sel().value).toBe("id-ficticia-a");
    m.desmontar();
    m = montar();
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(sel().value).toBe("id-ficticia-a");
  });

  it("después de abrir, el dueño puede cambiarla y el precio sigue a la nueva", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, especieInicial: "id-ficticia-b" }));
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(sel(), "id-ficticia-a");
      sel().dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(precio()).toBe("2.345,50");
  });

  it("la sección del simulador tiene el ancla `simulador` (el botón de la hoja apunta a ella)", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(m.contenedor.querySelector("section#simulador.op-simulador")).not.toBeNull();
  });
});
