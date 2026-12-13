// @vitest-environment jsdom
// E2' · B1 · la zona [data-decision] del dueño con las señales (D-039 fase 2): «Ver detalle» trae `li[data-senal]` en el orden 1, 2, 3, 4, 6, 7 con su `data-estado`, la
// línea NO_VERIFICADO solo dentro de la 6, los SIN_DATO en una línea al final, y D5 (sin «equilibrio», «dividendo» ni punta en el detalle). Rojo primero: hoy
// `Decision` no pinta señales y `vista-senales.ts` no existe. Contrato: `<Decision decision={aVistaDecision(r, s)} senales={aVistaSenales(s)} />`. Datos inventados (FICTA, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import type { Punta } from "@/operar/decision/punta";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra, D, venta } from "./apoyo/calculos.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import { AYUDA_SENALES } from "@/app/operar/decision/textos-senales";
import { conSenal, dividendoUsd, LISTA_COMPRA, LISTA_VENTA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";

let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });

type R = Parameters<typeof aVistaDecision>[0];
const pintar = (r: R, s: SenalesDueno | null) => m.pintar(createElement(Decision, { decision: aVistaDecision(r, s), senales: aVistaSenales(s) }));
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const detalle = () => zona().querySelector<HTMLDetailsElement>("details[data-plegado='calculo']")!;
const items = () => [...detalle().querySelectorAll<HTMLElement>("li[data-senal]")];
const item = (clave: string) => detalle().querySelector<HTMLElement>(`li[data-senal='${clave}']`)!;
const cifra = (clave: string) => texto(zona().querySelector(`[data-cifra='${clave}']`));

describe("P8 en la pantalla · «Paga» con la sola tarifa de compra", () => {
  it("señal 2 INFORMATIVA y señal 3 SIN_DATO por TARIFA: «Paga $ 48.250», su desglose y «Para no perder: sin dato», a la vista", async () => {
    await pintar(compra({ tarifas: { COMPRA: tarifaSimple("COMPRA") } }), senalesDueno(conSenal(LISTA_COMPRA, sinDato("no-perder", "TARIFA"))));
    expect(cifra("paga")).toBe("Paga $ 48.250");
    expect(cifra("desglose")).toBe("orden $ 48.100 + comisión $ 150 (0,31 %)");
    expect(cifra("no-perder")).toBe("Para no perder: sin dato");
    for (const c of zona().querySelectorAll("[data-cifra]")) expect(c.closest("details")).toBeNull();
  });
  it("venta: «Recibe» de la señal 2 y «Ganancia real» de la señal 4 con el costo promedio", async () => {
    await pintar(venta(), senalesDueno(LISTA_VENTA));
    expect(cifra("recibe")).toBe("Recibe $ 47.950");
    expect(cifra("ganancia")).toBe("Ganancia real $ 8.750 frente a su costo, ya con comisiones");
    expect(texto(item("ganancia-real"))).toMatch(/costo promedio \$ 1\.290,5/);
  });
});

describe("«Ver detalle» · las líneas de las señales", () => {
  it("seis `li[data-senal]` en el orden 1, 2, 3, 4, 6, 7, cada uno con su `data-estado`, dentro del plegado cerrado", async () => {
    await pintar(venta(), senalesDueno([...LISTA_VENTA].reverse()));
    expect(items().map((li) => li.getAttribute("data-senal"))).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"]);
    expect(items().map((li) => li.getAttribute("data-estado"))).toEqual(Array(6).fill("INFORMATIVA"));
    expect(detalle().open).toBe(false);
    for (const li of items()) expect(li.closest("details")).toBe(detalle());
  });
  it("un SIN_DATO también es una línea, con su `data-estado`", async () => {
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(item("puntas").getAttribute("data-estado")).toBe("SIN_DATO");
    expect(texto(item("puntas"))).toMatch(/sin dato/i);
  });
  it("las 1, 2 y 7 van sin «Informativa» ni umbral; las 3, 4 y 6 llevan «Informativa»", async () => {
    await pintar(venta(), senalesDueno(LISTA_VENTA));
    for (const c of ["dividendo", "comision", "puntas"]) expect(texto(item(c))).not.toMatch(/informativa|umbral|avisa sobre/i);
    for (const c of ["no-perder", "ganancia-real", "tendencia"]) expect(texto(item(c))).toMatch(/Informativa/);
  });
  it("sin colores ni marcas de aviso: ningún `data-color` ni rojo en las líneas (el color llega con la tabla, en E3')", async () => {
    await pintar(venta(), senalesDueno(LISTA_VENTA));
    expect(items()).toHaveLength(6); // ancla: las líneas existen, así que la ausencia de color dice algo
    expect(detalle().querySelector("[data-color], [style*='color']")).toBeNull();
    for (const li of items()) expect(li.getAttribute("class") ?? "").not.toMatch(/rojo|aviso/i);
  });
  it("la 1 en dólares sin convertir, la 6 y la 7 con su texto", async () => {
    await pintar(venta(), senalesDueno(conSenal(LISTA_VENTA, dividendoUsd())));
    expect(texto(item("dividendo"))).toContain("US$ 0,20 por acción");
    expect(texto(item("tendencia"))).toMatch(/la media de 50 cierres está 2,5 % sobre la de 200 · volatilidad del mes 6,1 %/);
    expect(texto(item("puntas"))).toContain("Puntas: compra $ 1.295, venta $ 1.305, diferencia $ 10 (0,77 %)");
  });
});

describe("la línea NO_VERIFICADO", () => {
  const marcas = () => [...zona().querySelectorAll<HTMLElement>("[data-no-verificados]")];
  it("con la 6 con valor y N > 0: una marca, dentro de la 6, con N y M exactos", async () => {
    await pintar(compra(), senalesDueno());
    expect(marcas()).toHaveLength(1);
    expect(marcas()[0]!.closest("li[data-senal]")).toBe(item("tendencia"));
    expect(texto(marcas()[0])).toBe("247 de los 250 cierres que usa la tendencia no están verificados");
  });
  it("no sale con N = 0, ni con la 6 sin valor, ni en la línea del escenario a 3 meses", async () => {
    await pintar(compra(), senalesDueno());
    expect(marcas()).toHaveLength(1); // ancla: con N > 0 la marca sale
    await pintar(compra(), senalesDueno(LISTA_COMPRA, 0));
    expect(items()).toHaveLength(6);
    expect(marcas()).toHaveLength(0);
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("tendencia", "HISTORIA_INSUFICIENTE")), 247, 120));
    expect(item("tendencia").getAttribute("data-estado")).toBe("SIN_DATO");
    expect(marcas()).toHaveLength(0);
    await pintar(compra(), senalesDueno());
    expect(zona().querySelector("[data-cifra='escenario']")!.querySelector("[data-no-verificados]")).toBeNull();
    expect(cifra("escenario")).not.toMatch(/verificad/i);
  });
});

describe("los SIN_DATO, en una línea al final del detalle", () => {
  const sinDatoLinea = () => detalle().querySelectorAll<HTMLElement>("[data-sin-dato]");
  it("«Sin dato: puntas, no las escribió», después de todas las líneas de las señales, y una sola", async () => {
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(sinDatoLinea()).toHaveLength(1);
    expect(texto(sinDatoLinea()[0])).toBe("Sin dato: puntas, no las escribió");
    const ultimoItem = items().at(-1)!;
    expect(ultimoItem.compareDocumentPosition(sinDatoLinea()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sinDatoLinea()[0]!.closest("li[data-senal]")).toBeNull();
  });
  it("sin SIN_DATO no hay línea", async () => {
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(sinDatoLinea()).toHaveLength(1); // ancla: con un SIN_DATO la línea sale
    await pintar(compra(), senalesDueno());
    expect(items()).toHaveLength(6);
    expect(sinDatoLinea()).toHaveLength(0);
  });
});

describe("la línea principal de lo que no tiene dato (corrección de Fábrica a D3, 10:24)", () => {
  const principal = () => [...zona().querySelectorAll<HTMLElement>("[data-sin-dato-principal]")];
  it("con señales sin dato, UNA línea a la vista (fuera de todo plegado) con el nombre de cada una, en el orden de las señales", async () => {
    await pintar(compra(), senalesDueno(conSenal(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS")), sinDato("no-perder", "TARIFA"))));
    expect(principal()).toHaveLength(1);
    expect(texto(principal()[0])).toBe("Sin dato: para no perder, puntas");
    expect(principal()[0]!.closest("details")).toBeNull();
  });
  it("va con el motivo solo al final del detalle: la principal no lo trae", async () => {
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(texto(principal()[0])).toBe("Sin dato: puntas");
    expect(texto(zona().querySelector("[data-sin-dato]"))).toBe("Sin dato: puntas, no las escribió");
  });
  it("con todas las señales con dato, la línea no sale (ancla: con una sin dato sí sale)", async () => {
    await pintar(compra(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(principal()).toHaveLength(1);
    await pintar(compra(), senalesDueno());
    expect(items()).toHaveLength(6);
    expect(principal()).toHaveLength(0);
  });
  it("en ningún caso sale «Sin avisos» (no hay tabla de umbrales): con y sin SIN_DATO, y degradadas", async () => {
    for (const s of [senalesDueno(), senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))), null]) {
      await pintar(compra(), s);
      expect(texto(zona())).not.toMatch(/sin avisos/i);
    }
  });
});

describe("D9 · las señales degradadas: esa misma línea única «sin dato»", () => {
  it("sin `li[data-senal]` y con UNA sola línea «Sin dato…» a la vista; las cifras dicen «sin dato» y no salen del motor", async () => {
    await pintar(compra(), null);
    expect(items()).toHaveLength(0);
    const lineas = zona().querySelectorAll<HTMLElement>("[data-sin-dato-principal]");
    expect(lineas).toHaveLength(1);
    expect(texto(lineas[0])).toMatch(/^Sin dato: /);
    expect(lineas[0]!.closest("details")).toBeNull();
    expect(zona().querySelectorAll("[data-sin-dato], [data-senales-sin-dato]")).toHaveLength(0);
    expect(cifra("paga")).toBe("Paga: sin dato");
  });
});

describe("D5 · el detalle del dueño ya no trae «equilibrio», «dividendo» ni la punta", () => {
  const PUNTA: Punta = { compra: D("1295"), venta: D("1305"), hora: "10:35" };
  it.each([["compra", () => compra({ punta: PUNTA }), LISTA_COMPRA], ["venta", () => venta("61250", { punta: PUNTA }), LISTA_VENTA]] as const)(
    "%s: solo la sección de probabilidad; sin punta, sin salto de precio de las secciones retiradas",
    async (_lado, armar, lista) => {
      const r = armar();
      expect(r.punta).toBeDefined(); // control: el motor trae la punta; lo que se prueba es que el detalle ya no la pinta
      await pintar(r, senalesDueno(lista));
      expect([...detalle().querySelectorAll("[data-seccion]")].map((s) => s.getAttribute("data-seccion"))).toEqual(["probabilidad"]);
      expect(zona().querySelector("details[data-punta]")).toBeNull();
      const titulos = [...zona().querySelectorAll("h5")].map((h) => texto(h));
      expect(titulos).not.toContain("Equilibrio");
      expect(titulos).not.toContain("Dividendo");
      expect(texto(zona())).not.toMatch(/Punta de trii|Costo del spread|Precio para no perder|Costo de entrada|Bruto estimado/);
    },
  );
});

describe("el «?» de las señales (B4): botón, texto plegado y su apertura", () => {
  const boton = () => detalle().querySelector<HTMLButtonElement>("button[data-mas-boton='senales']");
  const ayuda = () => detalle().querySelector<HTMLElement>("#sim-mas-senales");
  it("con señales hay un botón «?» con aria-expanded=false y aria-controls al texto, que está oculto y es AYUDA_SENALES", async () => {
    await pintar(venta(), senalesDueno(LISTA_VENTA));
    const b = boton()!;
    expect(b).not.toBeNull();
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(b.getAttribute("aria-controls")).toBe("sim-mas-senales");
    expect(ayuda()!.hidden).toBe(true);
    expect(ayuda()!.textContent).toBe(AYUDA_SENALES);
  });
  it("al pulsarlo, el texto se muestra (aria-expanded=true) y al volver a pulsar se oculta", async () => {
    await pintar(venta(), senalesDueno(LISTA_VENTA));
    await act(async () => { boton()!.click(); });
    expect(boton()!.getAttribute("aria-expanded")).toBe("true");
    expect(ayuda()!.hidden).toBe(false);
    await act(async () => { boton()!.click(); });
    expect(ayuda()!.hidden).toBe(true);
  });
  it("control: sin señales (degradadas) no hay botón ni texto de ayuda; el chequeo de arriba muerde", async () => {
    await pintar(compra(), null);
    expect(boton()).toBeNull();
    expect(ayuda()).toBeNull();
  });
});

describe("sinCifras con señales con dato (react #1, opción a)", () => {
  const SIN_CIFRAS_OCUPADO = { sinCifras: "OCUPADO" } as const;
  const pintarSin = (s: SenalesDueno | null) => m.pintar(createElement(Decision, { decision: SIN_CIFRAS_OCUPADO, senales: aVistaSenales(s) }));
  it("el dueño ve el dividendo y la comisión en el detalle, y no hay cifras de la orden", async () => {
    await pintarSin(senalesDueno(LISTA_COMPRA));
    expect(zona().querySelector("[data-sin-cifras='OCUPADO']")).not.toBeNull();
    expect(zona().querySelectorAll("[data-cifra]")).toHaveLength(0);
    expect(texto(item("dividendo"))).toMatch(/Dividendo/);
    expect(texto(item("comision"))).toMatch(/Comisión \(tarifa de Trii\)/);
    expect(detalle().open).toBe(false);
  });
  it("con una señal SIN_DATO también sale la línea «Sin dato» a la vista", async () => {
    await pintarSin(senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS"))));
    expect(texto(zona().querySelector("[data-sin-dato-principal]"))).toBe("Sin dato: puntas");
  });
  it("control: sin señales (undefined) la zona sigue siendo solo la nota", async () => {
    await m.pintar(createElement(Decision, { decision: SIN_CIFRAS_OCUPADO }));
    expect(zona().querySelectorAll("details, [data-senal]")).toHaveLength(0);
  });
});

describe("B2 · el dueño sin tarifa de Trii: las señales 2, 3 y 4 SIN_DATO por tarifa", () => {
  const SIN_TARIFA = senalesDueno(LISTA_COMPRA.map((l) => (["comision", "no-perder", "ganancia-real"].includes(String(l.clave)) ? sinDato(String(l.clave), "TARIFA") : l)));
  it("«Paga: sin dato», «Para no perder: sin dato», el escenario sin dato y sin desglose", async () => {
    await pintar(compra({ tarifas: {} }), SIN_TARIFA);
    expect(cifra("paga")).toBe("Paga: sin dato");
    expect(cifra("no-perder")).toBe("Para no perder: sin dato");
    expect(cifra("escenario")).toMatch(/sin dato/);
    expect(zona().querySelector("[data-cifra='desglose']")).toBeNull();
  });
  it("la línea «Sin dato» a la vista dice los nombres y la del detalle el texto de su motivo (falta la tarifa de Trii)", async () => {
    await pintar(compra({ tarifas: {} }), SIN_TARIFA);
    expect(texto(zona().querySelector("[data-sin-dato-principal]"))).toMatch(/^Sin dato: comisión, para no perder, ganancia real/);
    expect(texto(detalle().querySelector("[data-sin-dato]"))).toMatch(/comisión, falta la tarifa/i);
  });
});
