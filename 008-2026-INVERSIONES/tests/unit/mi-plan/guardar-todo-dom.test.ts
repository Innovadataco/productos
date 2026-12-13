// @vitest-environment jsdom
// «Mi plan» · «Guardar todo el plan» en el navegador: UN botón que, tras una confirmación accesible (no window.confirm), guarda
// todas las filas y los generales en UNA versión. Nada se envía al pintar ni al pulsar el botón: solo con la confirmación.
// La confirmación es un diálogo (role="dialog", aria-modal, foco en «Cancelar», Escape cierra, el foco vuelve al botón).
// «Por definir» bloquea ANTES del diálogo; el 409 y la versión programada se dicen; «Guardar esta especie» sigue guardando una sola.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const ir = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));

import { MENSAJES } from "@/app/edicion/textos";
import { PlanEditable } from "@/app/mi-plan/PlanEditable";
import type { DatosMiPlan } from "@/app/mi-plan/tipos";
import { montar, texto, type Montaje } from "../graficas/dom";
import { DATOS, especie } from "./ficticio";

let m: Montaje;
let respuestas: ((r: Response) => void)[];
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((r) => respuestas.push(r)));

beforeEach(() => {
  respuestas = [];
  fetchFalso.mockClear();
  ir.mockClear();
  vi.stubGlobal("fetch", fetchFalso);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

/** El plan de DATOS con la fila «por definir» ya resuelta: lista para guardar. */
const LISTO: DatosMiPlan = { ...DATOS, especies: [DATOS.especies[0]!, especie("esp-b", "FICTB", { comprar: "SI", vender: "NO" }, { conReglas: true }), DATOS.especies[2]!] };
const pintar = (datos: DatosMiPlan = LISTO) => m.pintar(createElement(PlanEditable, { datos }));
const boton = (t: string) => [...m.contenedor.querySelectorAll("button")].find((b) => texto(b) === t) as HTMLButtonElement;
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const clic = (b: HTMLElement) => act(async () => { b.click(); });
const abrir = () => clic(boton("Guardar todo el plan"));
const confirmar = () => clic(boton("Guardar el plan completo"));
const cuerpoEnviado = () => JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { versionBase: number; especie: string | null; filas: { especie?: string; comprar: string | null; hasta: string }[]; generales: unknown };
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
const resumen = () => m.contenedor.querySelector<HTMLElement>(".mi-plan-todo .edicion-resumen")!;
async function escribir(el: HTMLSelectElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const campoDe = (nemo: string, etiqueta: string) => {
  const form = [...m.contenedor.querySelectorAll("form.mi-plan-especie")].find((f) => texto(f.querySelector("h3")) === nemo)!;
  const label = [...form.querySelectorAll("label")].find((l) => texto(l) === etiqueta)!;
  return document.getElementById(label.htmlFor) as HTMLSelectElement;
};

describe("Guardar todo · la confirmación", () => {
  it("pintar y pulsar el botón no envían nada: solo abre un diálogo accesible con el aviso", async () => {
    await pintar();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(dialogo()).toBeNull();
    await abrir();
    const d = dialogo()!;
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(texto(document.getElementById(d.getAttribute("aria-labelledby")!))).toBe("Guardar todo el plan");
    expect(texto(document.getElementById(d.getAttribute("aria-describedby")!))).toContain("Esto guarda su plan completo como nueva versión");
    expect(document.activeElement).toBe(boton("Cancelar"));
    expect(fetchFalso).not.toHaveBeenCalled();
  });
  it("Cancelar y Escape cierran sin enviar y el foco vuelve al botón", async () => {
    await pintar();
    const abre = boton("Guardar todo el plan");
    expect(document.activeElement).not.toBe(abre); // B1: el clic no lo enfoca (WebKit): el foco vuelve por referencia, no por activeElement
    await abrir();
    await clic(boton("Cancelar"));
    expect(dialogo()).toBeNull();
    expect(document.activeElement).toBe(abre);
    await abrir();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(dialogo()).toBeNull();
    expect(document.activeElement).toBe(abre);
    expect(fetchFalso).not.toHaveBeenCalled();
  });
  it("Tab no sale del diálogo: de «Guardar el plan completo» vuelve a «Cancelar»", async () => {
    await pintar();
    await abrir();
    await act(async () => { boton("Guardar el plan completo").focus(); });
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(boton("Cancelar"));
  });
});

describe("Guardar todo · el envío", () => {
  it("la confirmación envía UNA vez todas las filas y los generales, con la versión que vio, y va a la versión guardada", async () => {
    await pintar();
    await abrir();
    await confirmar();
    expect(dialogo()).toBeNull(); // la confirmación ya no está: un segundo clic no puede enviar otra vez
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0]![0]).toBe("/api/plan/mi-plan");
    const c = cuerpoEnviado();
    expect([c.versionBase, c.especie, c.filas.map((f) => f.especie)]).toEqual([7, null, ["esp-a", "esp-b", "esp-c"]]);
    expect(c.generales).toEqual({ minimo: "100.000", excepciones: ["una venta total"], sinTopeDePeso: true });
    await responder({ version: 8 }, 201);
    expect(ir).toHaveBeenCalledWith("/mi-plan?guardada=8");
  });
  it("lleva lo que el dueño editó en las filas sin guardar, y el «Hasta» oculto va vacío", async () => {
    await pintar();
    await escribir(campoDe("FICTC", "Comprar"), "NO");
    await abrir();
    await confirmar();
    const filas = cuerpoEnviado().filas;
    expect(filas.map((f) => f.comprar)).toEqual(["NO", "SI", "NO"]);
    expect(filas[2]!.hasta).toBe("");
  });
  it("«Guardar esta especie» sigue guardando SOLO esa especie", async () => {
    await pintar();
    const form = [...m.contenedor.querySelectorAll("form.mi-plan-especie")][2]!;
    await clic([...form.querySelectorAll("button")].find((b) => texto(b) === "Guardar esta especie") as HTMLElement);
    const c = cuerpoEnviado();
    expect([c.especie, c.filas.length]).toEqual(["esp-c", 1]);
  });
});

describe("Guardar todo · lo que lo impide o lo rechaza", () => {
  it("una fila «por definir» bloquea ANTES del diálogo, nombra la especie y el resumen toma el foco", async () => {
    await pintar(DATOS);
    await abrir();
    expect(dialogo()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(resumen())).toContain("FICTB");
    expect(texto(resumen())).toContain(MENSAJES.FILA_POR_DEFINIR);
    expect(document.activeElement).toBe(resumen());
  });
  it("409 PLAN_CAMBIO se dice sin perder lo escrito; una condicional fuera de fila nombra la especie", async () => {
    await pintar();
    await abrir();
    await confirmar();
    await responder({ error: "x", codigo: "PLAN_CAMBIO", campos: [] }, 409);
    expect(texto(resumen())).toContain(MENSAJES.PLAN_CAMBIO);
    await abrir();
    await confirmar();
    await responder({ error: "x", codigo: "DATOS_INVALIDOS", campos: [{ campo: "filas[0]", codigo: "CONDICIONAL_FUERA_DE_FILA" }] }, 400);
    expect(texto(resumen())).toContain("FICTA");
    expect(texto(resumen())).toContain(MENSAJES.CONDICIONAL_FUERA_DE_FILA);
    expect(ir).not.toHaveBeenCalled();
  });
  it("con una versión programada el botón queda deshabilitado y se explica", async () => {
    await pintar({ ...LISTO, programada: { numero: 9, desde: "2027-07-01" } });
    expect(boton("Guardar todo el plan").disabled).toBe(true);
    await abrir();
    expect(dialogo()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
  });
  it("si todo el plan quedaría sin reglas lo dice antes de abrir el diálogo", async () => {
    const vacio: DatosMiPlan = { ...LISTO, especies: [especie("esp-c", "FICTC", {}, { otrasReglas: 0 })], generales: { minimo: "", excepciones: [], sinTopeDePeso: false }, generalesOtras: 0 };
    await pintar(vacio);
    await abrir();
    expect(dialogo()).toBeNull();
    expect(texto(resumen())).toContain("Con esto el plan entero quedaría sin ninguna regla");
  });
});
