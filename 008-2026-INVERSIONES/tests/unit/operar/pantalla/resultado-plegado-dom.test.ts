// @vitest-environment jsdom
// D-039 fase 1 · el resultado de la simulación del DUEÑO (Simulador → encabezado + Decision), con todo cerrado: a la vista SOLO el título, el encabezado de la zona y las
// líneas del boceto v2 (Paga, desglose, para no perder y escenario); el cálculo, en un <details> nativo cerrado. El foco va al h3 del resultado. Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { vistaDuenoFicticia } from "../apoyo/guardada.ficticio";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { vistaDe } from "../decision/apoyo/senales-del-motor.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const LINEAS = ["paga", "desglose", "no-perder", "escenario"];

let m: Montaje;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true, vista: vistaDuenoFicticia(vistaDe(compra())) }), { status: 200 })));
  m = montar();
});
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

async function simular(): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES }));
  await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
}
const resultado = () => m.contenedor.querySelector<HTMLElement>(".op-sim-resultado")!;
const nombres = (e: Element) => e.textContent ?? "";

/** El texto que se ve sin abrir nada: de un <details> cerrado solo su resumen; nada con `hidden`. */
function visible(el: Element): string {
  if (el.hasAttribute("hidden")) return "";
  if (el.tagName === "DETAILS" && !(el as HTMLDetailsElement).open) return texto(el.querySelector("summary"));
  return el.children.length === 0 ? nombres(el) : [...el.childNodes].map((n) => (n.nodeType === 1 ? visible(n as Element) : (n.textContent ?? ""))).join(" ");
}

describe("el resultado del dueño, con todo cerrado", () => {
  it("con una VistaDueno real no hay detalle de la familia: ni .op-sim-detalle, ni dl, ni «Caja» ni «Peso», ni resultado práctico", async () => {
    await simular();
    const r = resultado();
    expect(r.querySelectorAll(".op-sim-detalle, dl, [data-resultado-practico]")).toHaveLength(0);
    expect(r.textContent).not.toMatch(/Caja|Peso/);
  });

  it("a la vista, solo el título, el encabezado de la zona, las líneas y el resumen del plegado: nada más", async () => {
    await simular();
    const r = resultado();
    const permitido = [
      T.RESULTADO,
      texto(r.querySelector("[data-decision] > h4")),
      ...[...r.querySelectorAll("[data-cifra]")].map((c) => texto(c)),
      ...[...r.querySelectorAll("details > summary")].map((s) => texto(s)),
    ].filter((t) => t !== "");
    const sinEspacios = (t: string) => t.replace(/\s+/g, "");
    let resto = sinEspacios(visible(r));
    for (const t of permitido.sort((a, b) => b.length - a.length)) resto = resto.split(sinEspacios(t)).join("|");
    expect(resto.replace(/\|/g, ""), "lo que sobra a la vista").toBe("");
    expect(permitido.length).toBe(7);
  });

  it("las líneas son las del boceto: paga, desglose, para no perder y escenario", async () => {
    await simular();
    const lineas = [...resultado().querySelectorAll("[data-cifra]")];
    expect(lineas.map((c) => c.getAttribute("data-cifra"))).toEqual(LINEAS);
    expect(lineas.every((c) => texto(c) !== "")).toBe(true);
    expect(resultado().querySelectorAll("[data-veredicto]")).toHaveLength(0);
  });

  it("el cálculo es el único <details> de la zona: nativo, cerrado y con su <summary>", async () => {
    await simular();
    const raiz = [...resultado().querySelectorAll("details")].filter((d) => d.parentElement!.closest("details") === null) as HTMLDetailsElement[];
    expect(raiz.map((d) => texto(d.querySelector(":scope > summary")))).toEqual(["Ver detalle"]);
    for (const d of raiz) {
      expect(d.open, texto(d.querySelector("summary"))).toBe(false);
      expect(d.querySelector(":scope > summary"), "un summary hijo directo").not.toBeNull();
    }
    expect(resultado().querySelector("[role=button], [aria-expanded]:not(summary)")).toBeNull();
  });

  it("sin opinión de la IA no hay tarjeta en el DOM, ni plegada", async () => {
    await simular();
    expect(resultado().querySelector("[data-opinion-ia]")).toBeNull();
    expect(resultado().textContent).not.toContain("Opinión de la IA");
  });

  it("el foco va al h3 del resultado, que no está dentro de ningún plegado", async () => {
    await simular();
    const h3 = resultado().querySelector("h3")!;
    expect(texto(h3)).toBe(T.RESULTADO);
    expect(document.activeElement).toBe(h3);
    expect(h3.closest("details")).toBeNull();
  });

  it("abrir el plegado del cálculo muestra su contenido y no mueve las líneas", async () => {
    await simular();
    const calculo = resultado().querySelector<HTMLDetailsElement>("details[data-plegado='calculo']")!;
    await act(async () => { calculo.open = true; calculo.dispatchEvent(new Event("toggle")); });
    const sinEspacios = (t: string) => t.replace(/\s+/g, "");
    expect(visible(resultado()).replace(/\s+/g, "")).toContain(sinEspacios(texto(calculo.querySelector("li"))));
    expect(resultado().querySelectorAll("[data-cifra]")).toHaveLength(4);
  });
});
