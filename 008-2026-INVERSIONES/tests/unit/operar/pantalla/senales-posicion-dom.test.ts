// @vitest-environment jsdom
// E2' · D2 · el motivo de «dividendo sin dato» depende de si el dueño TIENE la especie de la orden: «sin decreto registrado» (con posición) o «decretos no cargados» (sin ella).
// La posición se lee de la especie de la ORDEN por su nemotécnico, no de cualquier especie de la vista. Datos inventados (FICTICIA-*).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { respuestaDueno, vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { LISTA_COMPRA, senalesDueno, sinDato } from "../decision/apoyo/senales.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }, { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "0" }];
const SIN_DECRETO = senalesDueno(LISTA_COMPRA.map((l) => (l.clave === "dividendo" ? sinDato("dividendo", "SIN_DECRETO") : l)));
let m: Montaje;
let cuerpo: unknown;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(cuerpo), { status: 200 })));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

async function simular(): Promise<string> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true }));
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return texto(m.contenedor.querySelector("[data-sin-dato]"));
}
const vista = (especies: { nemotecnico: string; cantidadAntes: string; cantidadDespues: string }[]) => ({ ...vistaDuenoFicticia(), especies });

describe("D2 · la posición se lee de la especie de la orden", () => {
  it("la orden es sobre FICTICIA-A, que se tiene: «sin decreto registrado»", async () => {
    cuerpo = respuestaDueno(undefined, vista([{ nemotecnico: "FICTICIA-A", cantidadAntes: "1.237", cantidadDespues: "1.240" }]), SIN_DECRETO);
    expect(await simular()).toContain("sin decreto registrado");
  });
  it("control: la especie de la orden llega en cero («0»): «decretos no cargados»", async () => {
    cuerpo = respuestaDueno(undefined, vista([{ nemotecnico: "FICTICIA-A", cantidadAntes: "0", cantidadDespues: "3" }]), SIN_DECRETO);
    expect(await simular()).toContain("decretos no cargados");
  });
  it("otra especie con acciones en la vista no cuenta: la orden es sobre FICTICIA-A y solo FICTICIA-B trae cantidad", async () => {
    cuerpo = respuestaDueno(undefined, vista([{ nemotecnico: "FICTICIA-B", cantidadAntes: "500", cantidadDespues: "503" }, { nemotecnico: "FICTICIA-A", cantidadAntes: "0", cantidadDespues: "3" }]), SIN_DECRETO);
    expect(await simular()).toContain("decretos no cargados");
  });
});
