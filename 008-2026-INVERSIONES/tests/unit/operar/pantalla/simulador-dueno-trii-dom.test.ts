// @vitest-environment jsdom
// E2' · B2 · D6 · el comisionista del dueño es fijo, TRII: el dueño no ve el selector «Comisionista» y el cuerpo que se manda lleva «TRII». La FAMILIA conserva el
// selector (control). Rojo primero: hoy el dueño ve el selector (Simulador.tsx:304-308). Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { respuestaDueno, respuestaFamilia } from "../apoyo/guardada.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
let m: Montaje;
const cuerpos: Record<string, unknown>[] = [];
let respuesta: unknown;
beforeEach(() => {
  cuerpos.length = 0;
  respuesta = respuestaDueno();
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    cuerpos.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify(respuesta), { status: 200, headers: { "content-type": "application/json" } });
  }));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`);
async function escribir(el: HTMLInputElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function simular(esDueno: boolean): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno }));
  await escribir(control<HTMLInputElement>("sim-cantidad")!, "3");
  await escribir(control<HTMLInputElement>("sim-precio")!, "2.345,50");
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
}

describe("D6 · el dueño simula con TRII fijo", () => {
  it("el formulario del dueño no tiene el selector «Comisionista» ni su etiqueta", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true }));
    expect(control("sim-comisionista")).toBeNull();
    expect(m.contenedor.querySelector("select[name='comisionista'], [data-campo='comisionista']")).toBeNull();
    expect(texto(m.contenedor)).not.toMatch(/Comisionista/);
    expect(texto(m.contenedor)).not.toContain("Acciones & Valores");
  });
  it("el cuerpo que manda el dueño lleva comisionista «TRII»", async () => {
    await simular(true);
    expect(cuerpos).toHaveLength(1);
    expect(cuerpos[0]).toMatchObject({ comisionista: "TRII" });
  });
});

describe("control · la familia conserva el selector", () => {
  it("la familia ve el selector «Comisionista» con Trii y Acciones & Valores", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: false }));
    const s = control<HTMLSelectElement>("sim-comisionista")!;
    expect(s).not.toBeNull();
    expect([...s.options].map((o) => o.value)).toEqual(["TRII", "AV"]);
    expect(texto(m.contenedor)).toMatch(/Comisionista/);
  });
  it("la familia manda el comisionista que eligió", async () => {
    respuesta = respuestaFamilia();
    await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: false }));
    await act(async () => {
      const s = control<HTMLSelectElement>("sim-comisionista")!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(s, "AV");
      s.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await escribir(control<HTMLInputElement>("sim-cantidad")!, "3");
    await escribir(control<HTMLInputElement>("sim-precio")!, "2.345,50");
    await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
    expect(cuerpos[0]).toMatchObject({ comisionista: "AV" });
  });
});
