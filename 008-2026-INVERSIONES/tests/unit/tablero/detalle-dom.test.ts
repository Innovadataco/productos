// @vitest-environment jsdom
// El panel de detalle en un DOM (frente tablero-cierres): el valor dice de qué cierre es. Datos inventados.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aVista } from "@/app/tablero/serializar";
import { Tablero } from "@/app/tablero/Tablero";
import { D, dia, especie, punto, resumenDe } from "./ficticio";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let contenedor: HTMLDivElement;
let raiz: Root;

const vista = aVista(resumenDe([
  especie({
    nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000),
    cierre: { precio: D(120), fecha: dia("2026-10-30"), verificado: true },
    serie: [punto("2026-10-29", 110), punto("2026-10-30", 120)],
  }),
  especie({ nemotecnico: "FICT3", cantidad: 5n, costoVivo: D(500) }),
  // Frente simulador-costo: el costo con comisión es un campo nuevo; se agrega aparte para que la prueba compile antes y después del arreglo.
  { ...especie({ nemotecnico: "FICT4", cantidad: 10n, costoVivo: D(1000), cierre: { precio: D(120), fecha: dia("2026-10-30"), verificado: true }, serie: [punto("2026-10-30", 120)] }), costoConComision: D(1006) },
]));

async function abrirDetalle(nemo: string): Promise<string> {
  await act(async () => raiz.render(createElement(Tablero, { vista })));
  const boton = [...contenedor.querySelectorAll("tbody button")].find((b) => b.textContent === nemo) as HTMLButtonElement | undefined;
  await act(async () => boton?.click());
  return contenedor.querySelector(`aside[aria-label="Detalle de ${nemo}"]`)?.textContent ?? "";
}

beforeEach(() => {
  // jsdom no trae matchMedia: «reducir movimiento» encendido, así las cifras no se animan.
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), addEventListener: () => undefined, removeEventListener: () => undefined }));
  contenedor = document.createElement("div");
  document.body.append(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
  vi.unstubAllGlobals();
});

describe("detalle de una especie", () => {
  it("el valor dice la fecha del cierre con que se calculó", async () => {
    expect(await abrirDetalle("FICT1")).toContain("Valor al cierre del 30-oct-2026$ 1.200");
  });

  it("sin cierre, dice «sin cierre» y no inventa una fecha", async () => {
    const texto = await abrirDetalle("FICT3");
    expect(texto).toContain("Valor al cierresin cierre");
    expect(texto).not.toContain("Valor al cierre del");
  });
});

describe("Escape en el detalle (oyente en el documento, sin onKeyDown en el aside)", () => {
  const escape = async (el: Element) => { await act(async () => { el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })); }); };
  const aside = () => contenedor.querySelector("aside.detalle");

  it("Escape con el foco dentro del detalle lo cierra y devuelve el foco al botón de la especie", async () => {
    await abrirDetalle("FICT1");
    expect(aside()).not.toBeNull();
    expect(aside()!.contains(document.activeElement)).toBe(true);
    await escape(document.activeElement!);
    expect(aside()).toBeNull();
    expect(document.activeElement?.textContent).toBe("FICT1");
  });

  it("Escape con el foco fuera del detalle no lo cierra", async () => {
    await abrirDetalle("FICT1");
    const fuera = document.createElement("button");
    document.body.append(fuera);
    fuera.focus();
    await escape(fuera);
    fuera.remove();
    expect(aside()).not.toBeNull();
  });

  it("otra tecla con el foco dentro no lo cierra", async () => {
    await abrirDetalle("FICT1");
    await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "a" })); });
    expect(aside()).not.toBeNull();
  });

  it("el oyente de keydown vive en el documento solo mientras el detalle está abierto", async () => {
    const alta = vi.spyOn(document, "addEventListener");
    const baja = vi.spyOn(document, "removeEventListener");
    const de = (e: typeof alta) => e.mock.calls.filter(([t]) => t === "keydown").length;
    await act(async () => raiz.render(createElement(Tablero, { vista })));
    expect(de(alta)).toBe(0);
    await abrirDetalle("FICT1");
    expect(de(alta)).toBe(1);
    await escape(document.activeElement!);
    expect(de(baja)).toBe(1);
    vi.restoreAllMocks();
  });
});

describe("el costo promedio con las dos cifras en una línea (frente simulador-costo)", () => {
  it("«$ X sin comisiones · $ Y con comisiones», por acción, con sus rótulos en el texto", async () => {
    expect(await abrirDetalle("FICT4")).toContain("su costo promedio por acción ($ 100 sin comisiones · $ 101 con comisiones)");
  });
  it("cada cifra con su rótulo es un bloque que no se parte, y el único corte posible es el «·»", async () => {
    await abrirDetalle("FICT4");
    const partes = [...contenedor.querySelectorAll("aside [data-costo]")];
    expect(partes.map((p) => [p.getAttribute("data-costo"), (p.textContent ?? "").trim()])).toEqual([["sin", "$ 100 sin comisiones ·"], ["con", "$ 101 con comisiones"]]);
  });
  it("sin el costo con comisión (no llegó), no inventa la segunda cifra", async () => {
    expect(await abrirDetalle("FICT1")).not.toContain("con comisiones");
  });
  it("la ganancia sin vender y el costo (sin comisiones) del detalle no cambian", async () => {
    const t = await abrirDetalle("FICT4");
    expect(t).toContain("Costo (sin comisiones)$ 1.000");
    expect(t).toContain("+$ 200");
  });
});
