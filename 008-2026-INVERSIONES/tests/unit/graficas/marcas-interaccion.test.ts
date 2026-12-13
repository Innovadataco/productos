// @vitest-environment jsdom
// HOJA-G-REV M1 · B2 · M3: cómo se abre y se cierra el detalle de una marca (tocar la misma la alterna, tocar fuera o Escape
// la cierra, abrirla limpia el deslizador, una marca que sale de la ventana se olvida) y qué pasa cuando varias caen a menos
// de 24 px (se agrupan en una con contador y al tocarla se listan). Datos inventados (FICTA).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraficaTiempo, type MarcaEvento, type PropsGraficaTiempo } from "@/app/_graficas";
import { agruparMarcas, type MarcaVisible } from "@/app/_graficas/marcas";
import { enfocar, montar, movimiento, puntero, tecla, texto, type Montaje } from "./dom";

const DIAS = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08"];
const base = (o: Partial<PropsGraficaTiempo> = {}): PropsGraficaTiempo => ({
  titulo: "Cierre de FICTA",
  resumen: "Del 1 al 8 de marzo el cierre pasó de $4613 a $4723.",
  dias: DIAS,
  series: [{ id: "cierre", nombre: "Cierre", tono: "valor", valores: [4613, 4701, 4588, 4659, 4690, 4723] }],
  formatoY: (v) => `$${v}`,
  formatoEje: (v) => `e${v}`,
  formatoDia: (d) => `día ${d}`,
  formatoTick: (d, e) => `${e.tipo}:${d}`,
  ...o,
});

const COMPRA: MarcaEvento = { id: "c1", tipo: "compra", dia: "2027-03-02", cantidad: "100", precio: "$4600" };
const VENTA: MarcaEvento = { id: "v1", tipo: "venta", dia: "2027-03-08", cantidad: "40", precio: "$4700", resultado: "+$3500" };

let m: Montaje;
beforeEach(() => {
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const marcas = () => [...m.contenedor.querySelectorAll<HTMLButtonElement>("button.g-marca")];
const tip = () => m.contenedor.querySelector(".g-tip-marca");
const todosLosTips = () => m.contenedor.querySelectorAll(".g-tip");
const toque = () => m.contenedor.querySelector<HTMLElement>("[role=slider]")!;
const pintar = (o: Partial<PropsGraficaTiempo> = {}) => m.pintar(createElement(GraficaTiempo, base(o)));
const clic = (el: Element) => act(async () => (el as HTMLElement).click());

/** Un toque con el dedo como lo manda el navegador: pointerdown, foco, clic. */
async function tocar(el: HTMLElement): Promise<void> {
  await puntero(el, "pointerdown", 0, "touch");
  await enfocar(el);
  await clic(el);
}

describe("M1 · tocar la misma marca la alterna", () => {
  it("un clic abre el detalle y otro clic sobre la misma lo cierra", async () => {
    await pintar({ marcas: [COMPRA, VENTA] });
    await clic(marcas()[0]!);
    expect(texto(tip())).toContain("Compra");
    await clic(marcas()[0]!);
    expect(tip()).toBeNull();
  });

  it("con el dedo (pointerdown, foco y clic) el primer toque abre, el segundo cierra y otra marca cambia el detalle", async () => {
    await pintar({ marcas: [COMPRA, VENTA] });
    await tocar(marcas()[0]!);
    expect(texto(tip())).toContain("Compra");
    await tocar(marcas()[0]!);
    expect(tip()).toBeNull();
    await tocar(marcas()[0]!);
    await tocar(marcas()[1]!);
    expect(texto(tip())).toContain("Venta");
    expect(m.contenedor.querySelectorAll(".g-tip-marca")).toHaveLength(1);
  });
});

describe("M1 · tocar fuera o Escape lo cierran", () => {
  it("un pointerdown fuera de las marcas cierra el detalle; sobre la marca no lo cierra", async () => {
    await pintar({ marcas: [COMPRA] });
    await clic(marcas()[0]!);
    await puntero(marcas()[0]!, "pointerdown", 0, "touch");
    expect(tip()).not.toBeNull();
    await puntero(document.body, "pointerdown", 0, "touch");
    expect(tip()).toBeNull();
  });

  it("un solo oyente de pointerdown en el documento, solo mientras hay un detalle abierto, y se quita al cerrar y al desmontar", async () => {
    const alta = vi.spyOn(document, "addEventListener");
    const baja = vi.spyOn(document, "removeEventListener");
    const de = (espia: typeof alta, tipoEvento: string) => espia.mock.calls.filter(([t]) => t === tipoEvento).length;
    await pintar({ marcas: [COMPRA, VENTA] });
    expect(de(alta, "pointerdown")).toBe(0);
    await clic(marcas()[0]!);
    await clic(marcas()[1]!);
    expect(de(alta, "pointerdown")).toBe(1);
    await puntero(document.body, "pointerdown");
    expect(de(baja, "pointerdown")).toBe(1);
    await clic(marcas()[0]!);
    expect(de(alta, "pointerdown")).toBe(2);
    m.desmontar();
    expect(de(baja, "pointerdown")).toBe(2);
  });

  it("Escape cierra el detalle abierto con el puntero encima, aunque la marca no tenga el foco", async () => {
    await pintar({ marcas: [COMPRA] });
    await puntero(marcas()[0]!, "entrar");
    expect(tip()).not.toBeNull();
    expect(document.activeElement).not.toBe(marcas()[0]);
    await tecla(document.body, "Escape");
    expect(tip()).toBeNull();
  });

  it("Escape sobre la marca enfocada también lo cierra", async () => {
    await pintar({ marcas: [COMPRA] });
    await enfocar(marcas()[0]!);
    expect(tip()).not.toBeNull();
    await tecla(marcas()[0]!, "Escape");
    expect(tip()).toBeNull();
  });
});

describe("M1 · el detalle de la marca y el del deslizador no salen juntos", () => {
  it("al abrir una marca se limpia el día del deslizador: queda un solo detalle", async () => {
    await pintar({ marcas: [COMPRA, VENTA] });
    await enfocar(toque());
    expect(m.contenedor.querySelector(".g-tip:not(.g-tip-marca)")).not.toBeNull();
    await clic(marcas()[1]!);
    expect(tip()).not.toBeNull();
    expect(todosLosTips()).toHaveLength(1);
  });
});

describe("B2 · la marca elegida se deriva de las visibles", () => {
  it("si la ventana la deja fuera, se olvida: al volver a verse no reaparece el detalle", async () => {
    await pintar({ marcas: [COMPRA, VENTA] });
    await clic(marcas()[1]!);
    expect(tip()).not.toBeNull();
    await pintar({ marcas: [COMPRA, VENTA], ventana: { desde: 0, hasta: 3 } });
    expect(tip()).toBeNull();
    await pintar({ marcas: [COMPRA, VENTA] });
    expect(tip()).toBeNull();
  });
});

const ancho = (px: number) => vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: px, height: 220, right: px, bottom: 220, x: 0, y: 0, toJSON: () => ({}) });

describe("M3 · hechos de la misma rueda", () => {
  it("sin medida del ancho, dos hechos de la misma rueda quedan separados al menos 24 px (el área de toque)", async () => {
    const otra: MarcaEvento = { id: "c9", tipo: "compra", dia: "2027-03-02", cantidad: "1", precio: "$4600" };
    await pintar({ marcas: [COMPRA, otra] });
    const [a, b] = marcas().map((x) => Number.parseFloat(x.style.top));
    expect(Math.abs(a! - b!)).toBeGreaterThanOrEqual(24);
  });
});

describe("M3 · agruparMarcas (puro)", () => {
  const visible = (id: string, x: number, y = 100): MarcaVisible => ({ marca: { id, tipo: "compra", dia: "2027-03-02" }, indice: 0, x, y, apilado: 0 });
  it("sin ancho conocido no agrupa: una marca por grupo, en su sitio", () => {
    const g = agruparMarcas([visible("a", 10), visible("b", 11)], null);
    expect(g.map((x) => x.marcas.map((u) => u.marca.id))).toEqual([["a"], ["b"]]);
  });
  it("a menos de 24 px en x se agrupan; a 24 px o más, no; la distancia se mide desde la primera del grupo", () => {
    // Ancho 100 px: 1 % = 1 px.
    const g = agruparMarcas([visible("a", 10), visible("b", 20), visible("c", 33.9), visible("d", 34), visible("e", 90)], 100);
    expect(g.map((x) => x.marcas.map((u) => u.marca.id))).toEqual([["a", "b", "c"], ["d"], ["e"]]);
  });
  it("las recibidas desordenadas se agrupan por su posición, y el grupo lleva un id estable y el sitio de la primera", () => {
    const g = agruparMarcas([visible("b", 15, 50), visible("a", 10, 80)], 100);
    expect(g).toHaveLength(1);
    expect(g[0]!.marcas.map((u) => u.marca.id)).toEqual(["a", "b"]);
    expect(g[0]!.id).toBe("a+b");
    expect([g[0]!.x, g[0]!.y]).toEqual([10, 80]);
  });
});

describe("M3 · hechos a menos de 24 px", () => {
  const OTRA_MARCA: MarcaEvento = { id: "c2", tipo: "venta", dia: "2027-03-03", cantidad: "5", precio: "$4588", resultado: "-$100" };
  const LEJOS: MarcaEvento = { id: "d1", tipo: "dividendo", dia: "2027-03-08", precio: "$12" };

  it("se pintan como una marca con contador («2 hechos»); la lejana queda aparte", async () => {
    ancho(100);
    await pintar({ marcas: [COMPRA, OTRA_MARCA, LEJOS] });
    expect(marcas()).toHaveLength(2);
    const grupo = marcas()[0]!;
    expect(grupo.dataset.tipo).toBe("grupo");
    expect(texto(grupo)).toBe("2");
    expect(grupo.getAttribute("aria-label")).toBe("2 hechos: Compra del día 2027-03-02: cantidad 100, precio $4600; Venta del día 2027-03-03: cantidad 5, precio $4588, resultado -$100");
    expect(marcas()[1]!.dataset.tipo).toBe("dividendo");
  });

  it("al tocarla lista los hechos, cada uno con su texto, y al tocarla otra vez se cierra", async () => {
    ancho(100);
    await pintar({ marcas: [COMPRA, OTRA_MARCA, LEJOS] });
    await clic(marcas()[0]!);
    expect(texto(tip()!.querySelector(".g-tip-dia"))).toBe("2 hechos");
    const filas = [...tip()!.querySelectorAll(".g-tip-fila")].map(texto);
    expect(filas).toEqual(["▲ Compra del día 2027-03-02: cantidad 100, precio $4600", "▼ Venta del día 2027-03-03: cantidad 5, precio $4588, resultado -$100"]);
    await clic(marcas()[0]!);
    expect(tip()).toBeNull();
  });

  it("con más ancho (ya no están a menos de 24 px) cada hecho vuelve a ser su propia marca", async () => {
    ancho(600);
    await pintar({ marcas: [COMPRA, OTRA_MARCA, LEJOS] });
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["compra", "venta", "dividendo"]);
  });

  it("dos hechos de la misma rueda también se agrupan cuando se conoce el ancho", async () => {
    ancho(600);
    const otra: MarcaEvento = { id: "c9", tipo: "compra", dia: "2027-03-02", cantidad: "1", precio: "$4600" };
    await pintar({ marcas: [COMPRA, otra] });
    expect(marcas()).toHaveLength(1);
    expect(texto(marcas()[0]!)).toBe("2");
  });
});
