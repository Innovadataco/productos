// @vitest-environment jsdom
// La gráfica de la hoja de vida (HOJA-G): el cierre de la acción con el selector 1M · 3M · 6M · 1A · Todo, las marcas de
// compra, venta y dividendo, y las líneas punteadas del costo promedio y de la regla. Todavía sin cablear en /operar.
// Datos inventados (FICTA).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraficaHoja, type PropsGraficaHoja } from "@/app/operar/hoja/GraficaHoja";
import { alternar, montar, movimiento, texto, type Montaje } from "../../graficas/dom";

function ruedas(desde: string, hasta: string): { dias: string[]; valores: number[] } {
  const dias: string[] = [];
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) dias.push(d.toISOString().slice(0, 10));
  }
  return { dias, valores: dias.map((_, i) => 1000 + i) };
}

const props = (o: Partial<PropsGraficaHoja> = {}): PropsGraficaHoja => ({
  nemo: "FICTA",
  cierres: ruedas("2026-01-05", "2027-03-31"),
  ordenes: [
    { id: "o1", fecha: "2026-06-02", lado: "COMPRA", cantidad: 100, precio: 1100, resultado: null },
    { id: "o2", fecha: "2026-06-06", lado: "VENTA", cantidad: 40, precio: 1110, resultado: 350 },
    { id: "o3", fecha: "2025-12-30", lado: "COMPRA", cantidad: 5, precio: 900, resultado: null },
    { id: "o4", fecha: "2027-03-15", lado: "COMPRA", cantidad: 10, precio: 1300, resultado: null },
  ],
  fechasEx: [{ id: "x1", fecha: "2026-09-10", valor: 12, resultado: 720 }],
  costoPromedio: 1200,
  regla: { texto: "Regla: vender sobre $ 1.500", nivel: 1500 },
  ...o,
});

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

const boton = (t: string) => [...m.contenedor.querySelectorAll<HTMLButtonElement>("[role=group][aria-label='Rango de fechas'] button")].find((b) => texto(b) === t)!;
const marcas = () => [...m.contenedor.querySelectorAll<HTMLButtonElement>("button.g-marca")];
const pintar = (o: Partial<PropsGraficaHoja> = {}) => m.pintar(createElement(GraficaHoja, props(o)));

describe("GraficaHoja", () => {
  it("título, selector 1M · 3M · 6M · 1A · Todo (arranca en Todo) y el periodo", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector("figure .g-titulo"))).toBe("Cierre de FICTA");
    expect([...m.contenedor.querySelectorAll("[role=group] button")].map(texto)).toEqual(["1M", "3M", "6M", "1A", "Todo"]);
    expect(boton("Todo").getAttribute("aria-pressed")).toBe("true");
    expect(texto(m.contenedor.querySelector(".g-hoja-periodo"))).toBe("Del 5-ene-2026 al 31-mar-2027");
    expect(m.contenedor.querySelector(".g-fino")).not.toBeNull();
  });

  it("cada hecho de la serie es una marca con su fecha real, cantidad, precio y resultado; el de antes de la serie solo va a la tabla", async () => {
    await pintar();
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["compra", "venta", "dividendo", "compra"]);
    expect(marcas()[1]!.getAttribute("aria-label")).toBe("Venta del 6-jun-2026: cantidad 40, precio $ 1.110, resultado +$ 350"); // M2: compra y venta, «precio»; el dividendo, «por acción»
    expect(marcas()[2]!.getAttribute("aria-label")).toBe("Dividendo, fecha ex del 10-sep-2026: por acción $ 12, resultado +$ 720");
    await alternar(m.contenedor.querySelector("details")!, true);
    const fuera = [...m.contenedor.querySelectorAll("table")][1]!;
    expect([...fuera.querySelectorAll("tbody tr")].map(texto)).toHaveLength(1);
    expect(texto(fuera)).toContain("30-dic-2025");
  });

  it("al cambiar de rango se recorta en el cliente, se anuncia y las marcas siguen al rango", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector("[role=status]"))).toBe("");
    await act(async () => boton("6M").click());
    expect(boton("6M").getAttribute("aria-pressed")).toBe("true");
    expect(texto(m.contenedor.querySelector("[role=status]"))).toBe("Mostrando 6M: del 30-sep-2026 al 31-mar-2027.");
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["compra"]);
    await act(async () => boton("1A").click());
    expect(marcas()).toHaveLength(4);
    await act(async () => boton("1M").click());
    expect(texto(m.contenedor.querySelector(".g-hoja-periodo"))).toBe("Del 1-mar-2027 al 31-mar-2027");
  });

  it("A1 · al cambiar de acción con «1A» elegido y una historia que no lo cubre, vuelve a Todo y el anuncio no miente", async () => {
    await pintar();
    await act(async () => boton("1A").click());
    expect(boton("1A").getAttribute("aria-pressed")).toBe("true");
    await pintar({ nemo: "OTRA", cierres: ruedas("2027-02-26", "2027-03-31"), ordenes: [], fechasEx: [] });
    expect(boton("Todo").getAttribute("aria-pressed")).toBe("true");
    expect(boton("1A").getAttribute("aria-pressed")).not.toBe("true");
    expect(texto(m.contenedor.querySelector("[role=status]"))).toBe("Mostrando Todo: del 26-feb-2027 al 31-mar-2027.");
    expect(texto(m.contenedor.querySelector(".g-hoja-periodo"))).toBe("Del 26-feb-2027 al 31-mar-2027");
  });

  it("el selector de la hoja no toca nada fuera de su gráfica: cambiar de rango no cambia las series ni los días", async () => {
    await pintar();
    const antes = [...m.contenedor.querySelectorAll("[role=slider]")].map((s) => s.getAttribute("aria-valuemax"));
    await act(async () => boton("3M").click());
    expect([...m.contenedor.querySelectorAll("[role=slider]")].map((s) => s.getAttribute("aria-valuemax"))).toEqual(antes);
  });

  it("con historia corta, los rangos que no alcanzan quedan deshabilitados y dicen desde cuándo empieza", async () => {
    await pintar({ cierres: ruedas("2027-02-26", "2027-03-31"), ordenes: [], fechasEx: [] });
    expect(["1M", "3M", "6M", "1A", "Todo"].map((t) => boton(t).getAttribute("aria-disabled"))).toEqual([null, "true", "true", "true", null]);
    expect(texto(document.getElementById(boton("1A").getAttribute("aria-describedby")!))).toBe("La historia empieza el 26-feb-2027: no alcanza para ese rango.");
    await act(async () => boton("1A").click());
    expect(boton("Todo").getAttribute("aria-pressed")).toBe("true");
  });

  it("las líneas del costo promedio y de la regla van rotuladas, sin leyenda aparte; la que queda fuera del rango va al borde con ↑", async () => {
    await pintar();
    // Los cierres de «Todo» van de $ 1.000 a $ 1.322: el costo cae dentro y la regla (1.500), por encima.
    expect([...m.contenedor.querySelectorAll(".g-nivel-texto")].map(texto)).toEqual(["Costo promedio (sin comisiones) $ 1.200", "↑ Regla: vender sobre $ 1.500"]);
    expect(m.contenedor.querySelectorAll("svg line.g-nivel")).toHaveLength(1);
    expect(m.contenedor.querySelector(".g-leyenda")).toBeNull();
  });

  it("al elegir un rango corto, el costo que queda por debajo pasa al borde con ↓ y la escala no se deforma", async () => {
    await pintar();
    await act(async () => boton("1M").click());
    expect([...m.contenedor.querySelectorAll(".g-nivel-texto")].map(texto)).toEqual(["↑ Regla: vender sobre $ 1.500", "↓ Costo promedio (sin comisiones) $ 1.200"]);
    expect(m.contenedor.querySelector("svg line.g-nivel")).toBeNull();
    const ticks = [...m.contenedor.querySelectorAll(".g-tick-y")].map((t) => Number(texto(t).replace("$ ", "").replace(" mil", "").replace(",", ".")) * 1000);
    expect(Math.max(...ticks)).toBeLessThan(1500);
    expect(Math.min(...ticks)).toBeGreaterThan(1200);
  });

  it("la escisión es una línea vertical con su palabra, no una marca; el dividendo solo marca la fecha ex", async () => {
    await pintar({ escisiones: [{ id: "e1", fecha: "2026-11-02" }] });
    expect([...m.contenedor.querySelectorAll(".g-vertical-texto")].map(texto)).toEqual(["escisión"]);
    expect(m.contenedor.querySelectorAll("svg line.g-vertical")).toHaveLength(1);
    expect(marcas().filter((b) => b.dataset.tipo === "dividendo")).toHaveLength(1);
    expect(marcas()).toHaveLength(4);
  });

  it("bajo la gráfica va una sola línea de guía, solo si hay marcas a la vista", async () => {
    await pintar();
    expect([...m.contenedor.querySelectorAll(".g-guia")].map(texto)).toEqual(["Toque una marca para ver el detalle"]);
    await act(async () => boton("1M").click());
    expect(m.contenedor.querySelectorAll(".g-guia")).toHaveLength(1);
    await pintar({ ordenes: [], fechasEx: [] });
    expect(m.contenedor.querySelector(".g-guia")).toBeNull();
  });

  it("el plegable se llama «Datos de la gráfica» y la nota del precio sin ajustar va dentro, no a la vista", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector("summary"))).toBe("Datos de la gráfica");
    expect(m.contenedor.textContent).not.toContain("sin ajustar");
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(texto(m.contenedor.querySelector("details .g-datos-nota"))).toBe("Precio de cierre sin ajustar, comparable con sus órdenes.");
  });

  it("sin posición (costo null) o sin regla, esa línea no se pinta", async () => {
    await pintar({ costoPromedio: null });
    expect([...m.contenedor.querySelectorAll(".g-nivel-texto")].map(texto)).toEqual(["↑ Regla: vender sobre $ 1.500"]);
    await pintar({ regla: null });
    expect([...m.contenedor.querySelectorAll(".g-nivel-texto")].map(texto)).toEqual(["Costo promedio (sin comisiones) $ 1.200"]);
    await pintar({ costoPromedio: null, regla: null });
    expect(m.contenedor.querySelector(".g-nivel")).toBeNull();
  });

  it("sin cierres no hay gráfica: lo dice y no inventa nada", async () => {
    await pintar({ cierres: { dias: [], valores: [] } });
    expect(m.contenedor.querySelector("figure")).toBeNull();
    expect(texto(m.contenedor)).toBe("Sin cierres todavía para FICTA.");
  });

  it("M5 · una fila mala no tumba la pantalla: se dibuja lo bueno y se rotula cuántas filas se descartaron", async () => {
    const c = ruedas("2026-01-05", "2027-03-31");
    await pintar({
      cierres: { dias: [...c.dias, "2026-02-31"], valores: [...c.valores, 5] },
      ordenes: [{ id: "z", fecha: "2026-06-02", lado: "OTRO" as never, cantidad: 1, precio: 1, resultado: null }],
    });
    expect(m.contenedor.querySelector("figure")).not.toBeNull();
    expect(texto(m.contenedor.querySelector(".g-hoja-descartadas"))).toBe("2 filas descartadas por datos no válidos.");
  });

  it("M5 · en singular con una sola, y sin nota cuando no se descartó nada", async () => {
    await pintar({ ordenes: [{ id: "z", fecha: "2026-06-02", lado: "OTRO" as never, cantidad: 1, precio: 1, resultado: null }] });
    expect(texto(m.contenedor.querySelector(".g-hoja-descartadas"))).toBe("1 fila descartada por datos no válidos.");
    await pintar();
    expect(m.contenedor.querySelector(".g-hoja-descartadas")).toBeNull();
  });

  it("M5 · con dias y valores de distinto largo no hay gráfica, no se lanza y la nota dice cuántas filas se descartaron", async () => {
    await pintar({ cierres: { dias: ["2027-03-01", "2027-03-02", "2027-03-03"], valores: [10, 20] } });
    expect(m.contenedor.querySelector("figure")).toBeNull();
    expect(texto(m.contenedor.querySelector("p.nota"))).toBe("Sin cierres todavía para FICTA.");
    expect(texto(m.contenedor.querySelector(".g-hoja-descartadas"))).toBe("3 filas descartadas por datos no válidos.");
  });

  it("B6 · con `hoy`, la fecha ex que aún no llega no es una marca", async () => {
    await pintar({ hoy: "2026-08-01" });
    expect(marcas().map((b) => b.dataset.tipo)).toEqual(["compra", "venta", "compra"]);
    await pintar({ hoy: "2026-09-10" });
    expect(marcas().filter((b) => b.dataset.tipo === "dividendo")).toHaveLength(1);
  });

  it("el resumen para el lector de pantalla da el primer y el último cierre del rango", async () => {
    await pintar();
    await act(async () => boton("1M").click());
    expect(texto(m.contenedor.querySelector("figure p.g-sr"))).toBe("FICTA, del 1-mar-2027 al 31-mar-2027: el cierre pasó de $ 1.300 a $ 1.322.");
  });
});

describe("frontera de GraficaHoja", () => {
  it("es de cliente y no trae Prisma ni módulos del servidor como valor", () => {
    const fuente = readFileSync(resolve(process.cwd(), "src/app/operar/hoja/GraficaHoja.tsx"), "utf8");
    expect(fuente).toMatch(/^\s*["']use client["']/);
    const valores = [...fuente.matchAll(/^\s*import\s+(type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm)].filter((x) => !x[1]).map((x) => x[2]!);
    expect(valores.filter((d) => /^(@prisma\/client|server-only|@\/lib\/|@\/auth\/|@\/tablero\/(?!rangos$))/.test(d))).toEqual([]);
  });
});

describe("H10-REV MEDIO-3 · lo que se deja fuera por el tope", () => {
  const aviso = () => m.contenedor.querySelector(".g-hoja-omitidas");
  it("la gráfica dice cuántas marcas se omiten (en plural y en singular)", async () => {
    await pintar({ omitidas: 49_000 });
    expect(texto(aviso())).toBe("Se omiten 49.000 marcas más antiguas.");
    await pintar({ omitidas: 1 });
    expect(texto(aviso())).toBe("Se omite 1 marca más antigua.");
  });
  it("sin omitidas (cero o sin el dato) no hay aviso", async () => {
    await pintar({ omitidas: 0 });
    expect(aviso()).toBeNull();
    await pintar();
    expect(aviso()).toBeNull();
  });
  it("el aviso sale también cuando no hay cierres que graficar", async () => {
    await pintar({ cierres: { dias: [], valores: [] }, omitidas: 5 });
    expect(texto(aviso())).toBe("Se omiten 5 marcas más antiguas.");
  });
});


describe("H10-REV MEDIO-6 · accesibilidad: sin aria-label donde no se permite", () => {
  // Sin @axe-core/playwright en el proyecto (no se instala), esta prueba cubre la regla que axe marcaba: un elemento genérico (span, div, p) sin role no lleva aria-label ni aria-labelledby.
  const SIN_ROLE = "span:not([role]), div:not([role]), p:not([role])";
  const conEtiqueta = () => [...m.contenedor.querySelectorAll(SIN_ROLE)].filter((e) => e.hasAttribute("aria-label") || e.hasAttribute("aria-labelledby")).map((e) => e.outerHTML.slice(0, 80));

  it("la gráfica con costo, regla fuera y dentro del rango, escisión y marcas: ningún span, div ni p sin role lleva aria-label", async () => {
    await pintar({ escisiones: [{ id: "e1", fecha: "2026-08-03" }] });
    expect(conEtiqueta()).toEqual([]);
    await act(async () => { boton("1M").click(); });
    expect(conEtiqueta()).toEqual([]);
  });

  it("el detector muerde: un span sin role con aria-label se encuentra", () => {
    m.contenedor.innerHTML = '<span aria-label="x">x</span><span role="img" aria-label="y">y</span>';
    expect(conEtiqueta()).toHaveLength(1);
  });

  it("los rótulos de las líneas no llevan title (el texto ya está dentro)", async () => {
    await pintar();
    const rotulos = [...m.contenedor.querySelectorAll(".g-nivel-texto")];
    expect(rotulos.length).toBeGreaterThan(0);
    expect(rotulos.filter((r) => r.hasAttribute("title"))).toEqual([]);
  });
});
