// @vitest-environment jsdom
// A11Y-6 (1.4.13) · el detalle de una marca que aparece al pasar el puntero se puede recorrer con el puntero: al salir de la marca no se cierra
//   de golpe; si el puntero llega al detalle sigue abierto mientras esté encima; si no llega, se cierra tras un respiro corto. Escape lo sigue cerrando.
// A11Y-7 (1.4.4, 1.4.12) · los rótulos de las líneas de nivel envuelven en vez de recortarse con «…» (con texto más grande se perdía el dato), y el
//   comentario de Rotulos ya no promete un `title` y un `aria-label` que H10-REV MEDIO-6 quitó. Datos inventados (FICTA).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraficaTiempo, type MarcaEvento, type PropsGraficaTiempo } from "@/app/_graficas";
import { enfocar, montar, movimiento, puntero, tecla, type Montaje } from "./dom";

const DIAS = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08"];
const base = (o: Partial<PropsGraficaTiempo> = {}): PropsGraficaTiempo => ({
  titulo: "Cierre de FICTA", resumen: "Del 1 al 8 de marzo.", dias: DIAS,
  series: [{ id: "cierre", nombre: "Cierre", tono: "valor", valores: [4613, 4701, 4588, 4659, 4690, 4723] }],
  formatoY: (v) => `$${v}`, formatoEje: (v) => `e${v}`, formatoDia: (d) => `día ${d}`, formatoTick: (d, e) => `${e.tipo}:${d}`, ...o,
});
const COMPRA: MarcaEvento = { id: "c1", tipo: "compra", dia: "2027-03-02", cantidad: "100", precio: "$4600" };
const VENTA: MarcaEvento = { id: "v1", tipo: "venta", dia: "2027-03-05", cantidad: "50", precio: "$4690" };
const fuente = (ruta: string) => readFileSync(resolve(process.cwd(), "src/app/_graficas", ruta), "utf8");

let m: Montaje;
beforeEach(() => {
  vi.useFakeTimers();
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const marca = () => m.contenedor.querySelector<HTMLButtonElement>("button.g-marca")!;
const tip = () => m.contenedor.querySelector<HTMLElement>(".g-tip-marca");
const avanzar = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

describe("A11Y-6 · el detalle de la marca se puede recorrer con el puntero", () => {
  it("al salir de la marca el detalle no desaparece al instante y, si el puntero llega a él, sigue abierto mientras esté encima", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await puntero(marca(), "entrar");
    expect(tip()).not.toBeNull();
    await puntero(marca(), "salir");
    expect(tip(), "no se cierra de golpe al salir de la marca").not.toBeNull();
    await puntero(tip()!, "entrar");
    await avanzar(5000);
    expect(tip(), "el puntero está sobre el detalle").not.toBeNull();
    await puntero(tip()!, "salir");
    await avanzar(1000);
    expect(tip(), "al salir del detalle se cierra").toBeNull();
  });

  it("si el puntero no llega al detalle, se cierra tras un respiro corto (menos de un segundo)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await puntero(marca(), "entrar");
    await puntero(marca(), "salir");
    await avanzar(1000);
    expect(tip()).toBeNull();
  });

  it("Escape lo cierra aunque el puntero esté encima", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await puntero(marca(), "entrar");
    await puntero(tip()!, "entrar");
    await tecla(document.body, "Escape");
    expect(tip()).toBeNull();
  });

  it("el detalle de la marca recibe el puntero (pointer-events: auto) para poder recorrerse", () => {
    expect(fuente("graficas.css")).toMatch(/\.g-tip-marca\s*\{[^}]*pointer-events:\s*auto/);
  });
});

describe("G · el respiro de cierre y el foco de teclado", () => {
  it("con el foco de teclado en la marca abierta, salir con el puntero no cierra el detalle (ni tras el respiro)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await enfocar(marca());
    expect(tip(), "el foco abre el detalle").not.toBeNull();
    await puntero(marca(), "entrar");
    await puntero(marca(), "salir");
    await avanzar(1000);
    expect(tip(), "el foco sigue en la marca: el detalle sigue abierto").not.toBeNull();
  });

  it("salir del detalle con el puntero tampoco lo cierra mientras el foco está en la marca", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await enfocar(marca());
    await puntero(tip()!, "entrar");
    await puntero(tip()!, "salir");
    await avanzar(1000);
    expect(tip()).not.toBeNull();
  });

  it("al quitar el foco (Tab) el detalle se cierra", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await enfocar(marca());
    await act(async () => { marca().blur(); });
    expect(tip()).toBeNull();
  });

  it("sin foco en la marca, el respiro sigue cerrando el detalle (un puntero que salió)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await puntero(marca(), "entrar");
    await puntero(marca(), "salir");
    await avanzar(1000);
    expect(tip()).toBeNull();
  });

  it("desmontar con el temporizador del respiro armado no deja temporizadores ni errores", async () => {
    const errores = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA] })));
    await puntero(marca(), "entrar");
    await puntero(marca(), "salir");
    expect(vi.getTimerCount(), "el respiro está armado").toBeGreaterThan(0);
    m.desmontar();
    expect(vi.getTimerCount(), "al desmontar se cancela").toBe(0);
    await avanzar(1000);
    expect(errores).not.toHaveBeenCalled();
    m = montar();
  });

  it("una marca enfocada que sale de la ventana no deja su id: otra con el mismo id abierta con el puntero se cierra con el respiro", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA] })));
    await enfocar(marca());
    expect(tip(), "enfocada y abierta").not.toBeNull();
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA], ventana: { desde: 3, hasta: 5 } })));
    expect(m.contenedor.querySelectorAll("button.g-marca"), "la compra salió de la ventana").toHaveLength(1);
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA] })));
    await puntero(marca(), "entrar");
    expect(tip(), "abierta con el puntero").not.toBeNull();
    await puntero(marca(), "salir");
    await avanzar(1000);
    expect(tip(), "el respiro la cierra").toBeNull();
  });

  it("salir de la marca A y entrar a la B antes de 300 ms deja abierta la B (el respiro de A no la cierra)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ marcas: [COMPRA, VENTA] })));
    const [a, b] = [...m.contenedor.querySelectorAll<HTMLButtonElement>("button.g-marca")];
    expect(b, "hay dos marcas separadas").toBeDefined();
    await puntero(a!, "entrar");
    await puntero(a!, "salir");
    await avanzar(100);
    await puntero(b!, "entrar");
    await avanzar(1000);
    expect(tip(), "la B sigue abierta").not.toBeNull();
    expect(tip()!.textContent).toContain("Venta");
  });
});

describe("A11Y-7 · los rótulos de nivel envuelven", () => {
  const css = fuente("graficas.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const regla = /\.g-nivel-texto\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("el rótulo no se recorta con puntos suspensivos ni se fuerza a una línea", () => {
    expect(regla).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(regla).not.toMatch(/white-space:\s*nowrap/);
    expect(regla).toMatch(/overflow-wrap:\s*anywhere/);
  });

  it("el comentario de Rotulos ya no dice que el CSS recorta el texto", () => {
    const comentario = /\/\*\*\n \* Los rótulos de las líneas de nivel[\s\S]*?\*\//.exec(fuente("GraficaTiempo.tsx"))?.[0] ?? "";
    expect(comentario).not.toBe("");
    expect(comentario).not.toMatch(/puntos suspensivos|recorta/);
  });
});

describe("E · rótulos de nivel apilados en el borde (medidos en el navegador: tests/e2e/zz-barras-pegadas.spec.ts)", () => {
  const LINEAS = [
    { id: "n1", valor: 99999, texto: "Nivel ficticio uno, con un texto largo que se parte en dos líneas", tono: "valor" as const },
    { id: "n2", valor: 88888, texto: "Nivel ficticio dos, con un texto largo que se parte en dos líneas", tono: "valor" as const },
    { id: "n3", valor: 1, texto: "Nivel ficticio tres", tono: "valor" as const },
  ];

  it("los rótulos de un mismo borde van en un solo grupo en flujo normal: sin `top`/`bottom` a mano (16 px fijos pisaban a un rótulo de 2 líneas)", async () => {
    await m.pintar(createElement(GraficaTiempo, base({ lineas: LINEAS })));
    const arriba = [...m.contenedor.querySelectorAll<HTMLElement>('.g-nivel-texto[data-fuera="arriba"]')];
    expect(arriba).toHaveLength(2);
    const grupo = m.contenedor.querySelector<HTMLElement>('.g-niveles-borde[data-fuera-grupo="arriba"]');
    expect(grupo, "el grupo del borde de arriba").not.toBeNull();
    for (const r of arriba) {
      expect(grupo!.contains(r)).toBe(true);
      expect(r.style.top, "sin top a mano").toBe("");
      expect(r.style.bottom, "sin bottom a mano").toBe("");
    }
    const abajo = m.contenedor.querySelectorAll('.g-niveles-borde[data-fuera-grupo="abajo"] > .g-nivel-texto[data-fuera="abajo"]');
    expect(abajo).toHaveLength(1);
  });

  it("el CSS apila el grupo en columna y pega cada grupo a su borde", () => {
    const css = fuente("graficas.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(/\.g-niveles-borde\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/display:\s*flex[^}]*flex-direction:\s*column|flex-direction:\s*column[^}]*display:\s*flex/);
    expect(css).toMatch(/\.g-niveles-borde\[data-fuera-grupo="arriba"\]\s*\{[^}]*top:\s*0/);
    expect(css).toMatch(/\.g-niveles-borde\[data-fuera-grupo="abajo"\]\s*\{[^}]*bottom:\s*0/);
  });
});
