// @vitest-environment jsdom
// D-039 fase 2 · E1 · la pantalla del DUEÑO con una `VistaDueno` REAL (solo las claves del DTO cerrado, con una `decision` de `aVistaDecision`): no hay caja, ni pesos,
// ni análisis, ni vista práctica, y la pantalla no lanza. Y el cliente del dueño FALLA CERRADO si la vista llega sin `decision` (no cae en la rama de la familia).
// Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { GUARDADA_FICTICIA, NO_CONFIRMADO_TEXTO, respuestaDueno } from "../apoyo/guardada.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const CLAVES_DE_VISTA_DUENO = ["comision", "condiciones", "decision", "especies", "notas", "tipo", "valorOrden"];

let m: Montaje;
let cuerpo: unknown;
beforeEach(() => {
  localStorage.clear();
  cuerpo = respuestaDueno();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(cuerpo), { status: 200, headers: { "content-type": "application/json" } })));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

async function simular(): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, esDueno: true }));
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
}
const resultado = () => m.contenedor.querySelector<HTMLElement>(".op-sim-resultado");

describe("la respuesta ficticia del dueño es una VistaDueno real", () => {
  it("la vista lleva exactamente las claves de VistaDueno, con una decisión de cifras y sin lo de la familia", () => {
    const { vista } = respuestaDueno() as unknown as { vista: Record<string, unknown> };
    expect(Object.keys(vista).sort()).toEqual(CLAVES_DE_VISTA_DUENO);
    expect(Object.keys(vista.decision as object)).toEqual(expect.arrayContaining(["cifras", "secciones"]));
    for (const ajena of ["cajaAntes", "cajaDespues", "cajaFuente", "valorAccionesAntes", "valorAccionesDespues", "analisis", "practico", "reglas", "avisos"]) expect(vista, ajena).not.toHaveProperty(ajena);
    const especie = (vista.especies as Record<string, unknown>[])[0]!;
    expect(Object.keys(especie).sort()).toEqual(["cantidadAntes", "cantidadDespues", "nemotecnico"]);
  });
});

describe("la pantalla del dueño con una VistaDueno real", () => {
  it("no lanza y dibuja el título, el número guardado y la zona de cifras", async () => {
    await simular();
    expect(resultado()).not.toBeNull();
    expect(texto(resultado()!.querySelector("h3"))).toBe(T.RESULTADO);
    expect(resultado()!.querySelector("[data-numero-simulacion]")!.textContent).toBe(GUARDADA_FICTICIA.numero);
    expect(resultado()!.querySelectorAll("[data-cifra]").length).toBeGreaterThan(0);
  });

  it("sin detalle de la familia: ni .op-sim-detalle, ni dl, ni «Caja» ni «Peso», ni resultado práctico", async () => {
    await simular();
    const r = resultado()!;
    expect(r.querySelectorAll(".op-sim-detalle")).toHaveLength(0);
    expect(r.querySelectorAll("dl")).toHaveLength(0);
    expect(r.querySelectorAll("[data-resultado-practico]")).toHaveLength(0);
    expect(r.textContent).not.toMatch(/Caja|Peso/);
  });
});

describe("el cliente del dueño falla cerrado", () => {
  it("una respuesta ok del dueño, con número válido pero SIN decision: «no se pudo confirmar», sin resultado", async () => {
    const ok = respuestaDueno() as unknown as { ok: boolean; vista: Record<string, unknown>; guardada: unknown };
    const { decision: _quitada, ...sinDecision } = ok.vista;
    void _quitada;
    cuerpo = { ...ok, vista: sinDecision };
    await simular();
    expect(resultado()).toBeNull();
    expect(m.contenedor.querySelector("[data-numero-simulacion]")).toBeNull();
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(NO_CONFIRMADO_TEXTO);
  });
});

describe("BAJO-5 · `decision: null` tampoco es una vista del dueño", () => {
  it("una respuesta ok del dueño con `decision: null`: «no se pudo confirmar», sin resultado ni número", async () => {
    const ok = respuestaDueno() as unknown as { ok: boolean; vista: Record<string, unknown>; guardada: unknown };
    cuerpo = { ...ok, vista: { ...ok.vista, decision: null } };
    await simular();
    expect(resultado()).toBeNull();
    expect(m.contenedor.querySelector(".op-sim-resultado")).toBeNull();
    expect(m.contenedor.querySelector("[data-numero-simulacion]")).toBeNull();
    expect(texto(m.contenedor.querySelector("[role=alert]"))).toContain(NO_CONFIRMADO_TEXTO);
  });
});
