// @vitest-environment jsdom
// E3' · T6 · la zona [data-decision] con avisos (D-039 fase 2, spec §1b): los avisos van a la vista, uno por línea, en rojo (clase `aviso`, el token --loss) y con su palabra en
// negrita al comienzo; «Sin avisos» solo con la tabla de umbrales a la vista (GATE #3); en «Ver detalle», la línea del aviso también lleva la marca. Rojo primero: hoy la zona no pinta
// avisos ni «Sin avisos». Datos inventados (FICTA, 2027).
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra, venta } from "./apoyo/calculos.ficticio";
import { comisionAviso, conSenal, dividendoAviso, gananciaVenta, LISTA_COMPRA, LISTA_CON_TABLA, LISTA_SIN_TABLA, LISTA_VENTA, puntasAviso, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });

type R = Parameters<typeof aVistaDecision>[0];
const pintar = (r: R, s: SenalesDueno | null) => m.pintar(createElement(Decision, { decision: aVistaDecision(r, s), senales: aVistaSenales(s) }));
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const detalle = () => zona().querySelector<HTMLDetailsElement>("details[data-plegado='calculo']")!;
const avisosVista = () => [...zona().querySelectorAll<HTMLElement>("[data-avisos] [data-aviso]")];
const sinAvisos = () => [...zona().querySelectorAll<HTMLElement>("[data-sin-avisos]")];
const conTabla = (...nuevas: Parameters<typeof conSenal>[1][]) => senalesDueno(nuevas.reduce((lista, n) => conSenal(lista, n), LISTA_CON_TABLA));

describe("los avisos, a la vista", () => {
  it("cada aviso es una línea fuera de todo plegado, con la clase `aviso` (rojo) y su palabra en negrita al comienzo", async () => {
    await pintar(venta(), conTabla(dividendoAviso(), puntasAviso()));
    expect(avisosVista().map((a) => a.getAttribute("data-aviso"))).toEqual(["dividendo", "puntas"]);
    for (const a of avisosVista()) {
      expect(a.closest("details")).toBeNull();
      expect(a.classList.contains("aviso")).toBe(true);
      expect(a.querySelector("strong")).not.toBeNull();
    }
    expect(texto(avisosVista()[0]!.querySelector("strong"))).toBe("Dividendo:");
    expect(texto(avisosVista()[0])).toBe("Dividendo: fecha ex en 8 días (17-jun-2027 · $ 420 por acción); si vende antes, no lo recibe");
    expect(texto(avisosVista()[1])).toMatch(/^Puntas: compra \$ 1\.295, venta \$ 1\.330, diferencia \$ 35 \(2,67 %\); pasa del 2 %$/);
  });
  it("con un aviso no hay «Sin avisos»", async () => {
    await pintar(compra(), conTabla(comisionAviso()));
    expect(avisosVista()).toHaveLength(1);
    expect(sinAvisos()).toHaveLength(0);
    expect(texto(zona())).not.toMatch(/sin avisos/i);
  });
  it("sin avisos no hay contenedor de avisos ni nada con la clase `aviso` (ancla: con uno sí)", async () => {
    await pintar(compra(), conTabla(comisionAviso()));
    expect(zona().querySelectorAll(".aviso").length).toBeGreaterThan(0);
    await pintar(compra(), senalesDueno(LISTA_CON_TABLA));
    expect(zona().querySelectorAll("[data-avisos], [data-aviso], .aviso")).toHaveLength(0);
  });
  it("también salen sin cifras de la orden (sinCifras), con el detalle", async () => {
    const s = conTabla(comisionAviso());
    await m.pintar(createElement(Decision, { decision: { sinCifras: "OCUPADO" }, senales: aVistaSenales(s) }));
    expect(avisosVista()).toHaveLength(1);
  });
});

describe("«Ver detalle» · la línea del aviso", () => {
  it("la línea del aviso lleva `data-estado='AVISO'`, la marca `data-aviso` y la clase `aviso`; las que no pasan, no", async () => {
    await pintar(compra(), conTabla(comisionAviso()));
    const li = (c: string) => detalle().querySelector<HTMLElement>(`li[data-senal='${c}']`)!;
    expect(li("comision").getAttribute("data-estado")).toBe("AVISO");
    expect(li("comision").hasAttribute("data-aviso")).toBe(true);
    expect(li("comision").classList.contains("aviso")).toBe(true);
    expect(texto(li("comision"))).toBe("Comisión: 1,63 % de la orden; desde 99 acciones baja del 1 %");
    expect(li("dividendo").getAttribute("data-estado")).toBe("SIN_AVISO");
    expect(li("dividendo").hasAttribute("data-aviso")).toBe(false);
    expect(li("dividendo").classList.contains("aviso")).toBe(false);
    // B1: no solo color; la palabra del aviso va en negrita también en el detalle, y las que no pasan no la llevan.
    expect(texto(li("comision").querySelector("strong"))).toBe("Comisión:");
    expect(li("dividendo").querySelector("strong")).toBeNull();
  });
});

describe("«Sin avisos» · con la tabla a la vista, una sola línea", () => {
  it("con la tabla y ningún aviso: «Sin avisos», a la vista, sin la clase `aviso`", async () => {
    await pintar(compra(), senalesDueno(LISTA_CON_TABLA));
    expect(sinAvisos()).toHaveLength(1);
    expect(texto(sinAvisos()[0])).toBe("Sin avisos");
    expect(sinAvisos()[0]!.closest("details")).toBeNull();
    expect(sinAvisos()[0]!.classList.contains("aviso")).toBe(false);
  });
  it("con una señal sin dato, la misma línea lo dice: «Sin avisos · sin dato: puntas»", async () => {
    await pintar(compra(), conTabla(sinDato("puntas", "PUNTAS_NO_ESCRITAS")));
    expect(sinAvisos()).toHaveLength(1);
    expect(texto(sinAvisos()[0])).toBe("Sin avisos · sin dato: puntas");
    expect(zona().querySelectorAll("[data-sin-dato-principal]")).toHaveLength(1); // la línea de lo sin dato sigue marcada, y es la misma
    expect(zona().querySelector("[data-sin-dato-principal]")).toBe(sinAvisos()[0]);
  });
  it("GATE #3 · con la tabla vacía (SIN_UMBRALES): ni «Sin avisos» ni color; dice qué falta", async () => {
    await pintar(compra(), senalesDueno(LISTA_SIN_TABLA));
    expect(texto(zona())).not.toMatch(/sin avisos/i);
    expect(zona().querySelectorAll("[data-sin-avisos], [data-avisos], [data-aviso], .aviso")).toHaveLength(0);
    expect(texto(zona().querySelector("[data-sin-dato-principal]"))).toBe("Sin dato: dividendo, comisión, puntas");
    expect(texto(zona().querySelector("[data-sin-dato]"))).toContain("no hay umbrales configurados");
  });
  it("con las informativas de E2' y con las señales degradadas, tampoco", async () => {
    for (const s of [senalesDueno(LISTA_COMPRA), senalesDueno(LISTA_VENTA), null]) {
      await pintar(compra(), s);
      expect(texto(zona())).not.toMatch(/sin avisos/i);
      expect(zona().querySelectorAll(".aviso, [data-aviso]")).toHaveLength(0);
    }
  });
});

describe("la posición (boceto del Líder): entre «Para no perder» o «Ganancia real» y el escenario", () => {
  const antes = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const conVenta = (...nuevas: Parameters<typeof conSenal>[1][]) => senalesDueno(nuevas.reduce((lista, n) => conSenal(lista, n), conSenal(LISTA_CON_TABLA, gananciaVenta())));
  const cifraEl = (c: string) => zona().querySelector(`[data-cifra='${c}']`)!;
  const entre = () => [...zona().querySelectorAll("[data-avisos], [data-sin-avisos]")];
  it.each([
    ["compra, 0 avisos", () => compra(), () => senalesDueno(LISTA_CON_TABLA), "no-perder", "[data-sin-avisos]"],
    ["compra, 2 avisos", () => compra(), () => conTabla(comisionAviso(), puntasAviso()), "no-perder", "[data-avisos]"],
    ["venta, 0 avisos", () => venta(), () => conVenta(), "ganancia", "[data-sin-avisos]"],
    ["venta, 2 avisos", () => venta(), () => conVenta(dividendoAviso(), puntasAviso()), "ganancia", "[data-avisos]"],
  ] as const)("%s: la cifra de arriba, luego la línea, luego el escenario", async (_n, r, s, previa, selector) => {
    await pintar(r(), s());
    expect(entre()).toHaveLength(1);
    const linea = zona().querySelector(selector)!;
    expect(linea).not.toBeNull();
    expect(antes(cifraEl(previa), linea)).toBe(true);
    expect(antes(linea, cifraEl("escenario"))).toBe(true);
  });
  it("con avisos y sin dato, los avisos y la línea de sin dato quedan los dos antes del escenario, avisos primero", async () => {
    await pintar(compra(), conTabla(comisionAviso(), sinDato("puntas", "PUNTAS_NO_ESCRITAS")));
    const av = zona().querySelector("[data-avisos]")!;
    const sd = zona().querySelector("[data-sin-dato-principal]")!;
    expect(antes(cifraEl("no-perder"), av)).toBe(true);
    expect(antes(av, sd)).toBe(true);
    expect(antes(sd, cifraEl("escenario"))).toBe(true);
  });
  it("las cifras de dinero siguen a la vista y en su orden (paga, desglose, no-perder, escenario)", async () => {
    await pintar(compra(), conTabla(comisionAviso()));
    expect([...zona().querySelectorAll("[data-cifra]")].map((c) => c.getAttribute("data-cifra"))).toEqual(["paga", "desglose", "no-perder", "escenario"]);
  });
});

describe("N3 · un solo contenedor de líneas, el mismo en las dos ramas", () => {
  const SIN_CIFRAS = { sinCifras: "OCUPADO" } as const;
  const lineas = () => [...zona().querySelectorAll<HTMLElement>("[data-avisos], [data-sin-avisos], [data-sin-dato-principal]")];
  it("con cifras: nada de `.op-decision-cifras` anidado y los avisos y la línea cuelgan del contenedor de las cifras", async () => {
    await pintar(compra(), conTabla(comisionAviso(), sinDato("puntas", "PUNTAS_NO_ESCRITAS")));
    expect(zona().querySelectorAll(".op-decision-cifras .op-decision-cifras")).toHaveLength(0);
    expect(lineas().length).toBeGreaterThan(1);
    for (const l of lineas()) expect(l.parentElement!.classList.contains("op-decision-cifras"), l.outerHTML.slice(0, 40)).toBe(true);
  });
  it("sin cifras: el mismo contenedor (`.op-decision-cifras`), sin anidar y sin quedar sueltos en la sección", async () => {
    await m.pintar(createElement(Decision, { decision: SIN_CIFRAS, senales: aVistaSenales(conTabla(comisionAviso(), sinDato("puntas", "PUNTAS_NO_ESCRITAS"))) }));
    expect(zona().querySelectorAll(".op-decision-cifras .op-decision-cifras")).toHaveLength(0);
    expect(lineas().length).toBeGreaterThan(1);
    for (const l of lineas()) expect(l.parentElement!.classList.contains("op-decision-cifras"), l.outerHTML.slice(0, 40)).toBe(true);
  });
  it("sin nada que decir (informativas, todas con dato) no queda un contenedor vacío en ninguna de las dos ramas", async () => {
    await m.pintar(createElement(Decision, { decision: SIN_CIFRAS, senales: aVistaSenales(senalesDueno(LISTA_COMPRA)) }));
    expect(zona().querySelectorAll(".op-decision-cifras")).toHaveLength(0);
  });
});
