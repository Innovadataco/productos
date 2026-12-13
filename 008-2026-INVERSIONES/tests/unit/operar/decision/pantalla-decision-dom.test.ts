// @vitest-environment jsdom
// D-039 fase 1 · la zona [data-decision] del dueño: a la vista, las líneas del boceto v2 (sin veredicto, sin plan, sin plazo mínimo); todo lo demás en
// <details> CERRADOS: las tres secciones con el salto de precio (el rótulo y el aviso del borde, una sola vez) y la punta. Datos inventados (FICTICIA-*, 2027).
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { calcularTodo } from "@/operar/decision/calcular";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { compra, conHorizontes, D, entradaCalcular, venta } from "./apoyo/calculos.ficticio";
import { controlPositivoDelToken, textoConBordes, tokensDelVeredictoViejo } from "./apoyo/veredicto-viejo";
import { vistaDe } from "./apoyo/senales-del-motor.ficticio";

const ROTULO_TICK = "inferida de la historia (2025-2026), sin fuente oficial";
const AVISO_BORDE = /borde.*paso mayor.*no está verificado/;
let m: Montaje;
beforeEach(() => { m = montar(); });
afterEach(() => { m.desmontar(); });

type R = Parameters<typeof aVistaDecision>[0];
const pintar = (r: R) => m.pintar(createElement(Decision, { decision: vistaDe(r) }));
const zona = () => m.contenedor.querySelector<HTMLElement>("[data-decision]")!;
const plegado = (clave: string) => zona().querySelector<HTMLDetailsElement>(`details[data-plegado='${clave}']`)!;
/** Lo que se ve sin abrir nada: el texto de la zona sin el contenido de los <details> cerrados (el <summary> sí se ve). */
function visible(el: Element): string {
  if (el.tagName === "DETAILS" && !(el as HTMLDetailsElement).open) return texto(el.querySelector("summary"));
  return el.children.length === 0 ? (el.textContent ?? "") : [...el.childNodes].map((n) => (n.nodeType === 1 ? visible(n as Element) : (n.textContent ?? ""))).join(" ");
}

describe("la zona de decisión · a la vista", () => {
  const lineas = () => [...zona().querySelectorAll<HTMLElement>("[data-cifra]")];
  it("COMPRA: las cuatro líneas del boceto, en este orden, la primera grande, fuera de todo plegado", async () => {
    await pintar(compra());
    expect(lineas().map((c) => c.getAttribute("data-cifra"))).toEqual(["paga", "desglose", "no-perder", "escenario"]);
    expect(texto(lineas()[0])).toMatch(/^Paga \$ 48\.\d{3}/);
    expect(lineas()[0]!.className).toContain("op-decision-grande");
    expect(lineas().slice(1).every((c) => !c.className.includes("op-decision-grande"))).toBe(true);
    expect(texto(lineas()[2])).toMatch(/^Para no perder: vender sobre \$ 1\.\d{3}/);
    expect(texto(lineas()[3])).toMatch(/^Con la historia: .* de estar sobre \$ 1\.\d{3}.* en 3 meses$/);
    for (const c of lineas()) expect(c.closest("details")).toBeNull();
  });
  it("la cifra grande lleva el monto entero en su span sin corte (R3) y el texto de la línea no cambia", async () => {
    await pintar(compra());
    const g = lineas()[0]!;
    const monto = g.querySelector<HTMLElement>("span.op-monto")!;
    expect(monto).not.toBeNull();
    expect(texto(monto)).toMatch(/^\$ 48\.\d{3}(,\d{1,2})?$/);
    expect(texto(g)).toBe(`Paga ${texto(monto)}`);
    expect(g.querySelectorAll("span.op-monto")).toHaveLength(1);
    await pintar(venta("1000"));
    const v = lineas()[0]!;
    expect(texto(v)).toBe(`Recibe ${texto(v.querySelector("span.op-monto"))}`);
    await pintar(compra({ tarifas: {} }));
    expect(lineas()[0]!.querySelector("span.op-monto")).toBeNull();
    expect(texto(lineas()[0])).toBe("Paga: sin dato");
    for (const c of lineas().slice(1)) expect(c.querySelector("span.op-monto")).toBeNull();
  });
  it("el escenario pinta la probabilidad del MES 3, exacta, con meses 1, 3 y 6 distintos (M1), en compra y en venta", async () => {
    const meses = { 1: 0.31, 3: 0.62, 6: 0.88 };
    await pintar(conHorizontes(compra(), meses));
    expect(texto(lineas()[3])).toMatch(/^Con la historia: 62 % de estar sobre \$ [\d.,]+ en 3 meses$/);
    await pintar(conHorizontes(venta("1000"), meses));
    expect(texto(lineas()[2])).toMatch(/^Si espera 3 meses: 62 % de recibir más que hoy \(\$ [\d.,]+\)$/);
  });
  it("VENTA: Recibe (grande), ganancia real y escenario; el borde de cero y el sin dato se pintan tal cual", async () => {
    await pintar(venta("1000"));
    expect(lineas().map((c) => c.getAttribute("data-cifra"))).toEqual(["recibe", "ganancia", "escenario"]);
    expect(lineas()[0]!.className).toContain("op-decision-grande");
    expect(texto(lineas()[1])).toMatch(/^Ganancia real \$ [\d.,]+ frente a su costo, ya con comisiones$/);
    await pintar(venta("61250"));
    expect(texto(lineas()[1])).toMatch(/^Pérdida real /);
    await pintar(compra({ tarifas: {} }));
    expect(lineas().map((c) => texto(c))).toEqual(["Paga: sin dato", "Para no perder: sin dato", "Con la historia, a 3 meses: sin dato"]);
  });
  it("sin veredicto ni plan ni plazo mínimo en ninguna parte de la zona, ni siquiera plegados", async () => {
    for (const r of [compra(), venta(), compra({ tarifas: {} })]) {
      await pintar(r);
      expect(zona().querySelector("[data-veredicto], [data-plegado='motivo'], [data-espera], [data-seccion='plan']")).toBeNull();
      expect(zona().textContent).not.toMatch(/Su plan|Plazo mínimo|no venda antes|Motivo completo|SIN VEREDICTO|ESPERAR|umbral/);
    }
  });
  it("V1 · ningún token suelto del veredicto viejo (SÍ, SI, NO, ESPERAR, SIN VEREDICTO) en TODO el texto de la zona, plegados incluidos, en compra y en venta", async () => {
    controlPositivoDelToken(expect as never);
    const casos = [compra(), venta("1000"), venta("61250"), venta("1000", { tarifas: {} }), compra({ tarifas: {} }), compra({ punta: { compra: D("1295"), venta: D("1305"), hora: "10:35" } })];
    for (const r of casos) {
      await pintar(r);
      const todo = textoConBordes(zona());
      expect(todo.length).toBeGreaterThan(100);
      expect(tokensDelVeredictoViejo(todo), todo).toEqual([]);
    }
  });
  it("el encabezado es neutro y la zona no trae <dl>, <dt> ni <dd> de la versión vieja", async () => {
    await pintar(compra());
    expect(texto(zona().querySelector("h4"))).toBe("Cifras de la orden");
    // F3: solo para lectores de pantalla (la clase .sr del tablero), sin ocupar lugar a la vista
    expect(zona().querySelector("h4")!.classList.contains("sr")).toBe(true);
    expect(zona().querySelectorAll("dl, dt, dd")).toHaveLength(0);
  });
  // Opinión de la IA: sin opinión no hay tarjeta; el caso con opinión se prueba en opinion-ia-dom.test.ts.
  it("sin opinión de la IA no hay tarjeta: ni plegada ni con un texto vacío", async () => {
    await pintar(compra());
    expect(zona().querySelector("[data-opinion-ia]")).toBeNull();
    expect(texto(zona())).not.toContain("Opinión de la IA");
  });
  it("el orden: las líneas y luego el plegado del cálculo (la punta ya no tiene plegado propio, D5)", async () => {
    await pintar(compra({ punta: { compra: D("1295"), venta: D("1305"), hora: "10:35" } }));
    const hijos = [...zona().children].map((e) => e.hasAttribute("data-cifras") ? "cifras" : e.hasAttribute("data-opinion-ia") ? "ia" : e.getAttribute("data-plegado") ?? (e.hasAttribute("data-punta") ? "punta" : e.tagName));
    expect(hijos).toEqual(["H4", "cifras", "calculo"]);
  });
  it("las secciones del detalle no se ven con el plegado cerrado: ninguna cifra de equilibrio, probabilidad por plazo ni dividendo a la vista", async () => {
    await pintar(compra());
    const t = visible(zona());
    for (const no of ["Probabilidad y plazo", "Dividendo", "Fecha ex", "Costo de entrada", ROTULO_TICK, "Tabla del salto de precio"]) expect(t, no).not.toContain(no);
    expect(zona().querySelectorAll("section[data-seccion]")).not.toHaveLength(0);
    for (const s of zona().querySelectorAll("section[data-seccion]")) expect(s.closest("details:not([open])"), s.getAttribute("data-seccion")!).not.toBeNull();
  });
  it("sin adornos: sin íconos, sin imágenes ni SVG en la zona", async () => {
    await pintar(compra());
    expect(zona().querySelectorAll("svg, img, [aria-hidden='true']")).toHaveLength(0);
  });
});

describe("la zona de decisión · los plegados, todos cerrados", () => {
  it("el cálculo trae solo la probabilidad (D5: sin equilibrio ni dividendo próximo), con su encabezado", async () => {
    await pintar(compra());
    const p = plegado("calculo");
    expect(p.open).toBe(false);
    expect(texto(p.querySelector("summary"))).toBe("Ver detalle");
    expect(zona().textContent).not.toContain("Lo que calcula el sistema");
    expect([...p.querySelectorAll("section[data-seccion]")].map((s) => s.getAttribute("data-seccion"))).toEqual(["probabilidad"]);
    expect([...p.querySelectorAll("section[data-seccion] h5")].map((h) => texto(h))).toEqual(["Probabilidad"]);
    expect(p.querySelector("[data-seccion='equilibrio']")).toBeNull();
    expect(texto(p)).not.toMatch(/Equilibrio: |Costo de entrada|Fecha ex/);
    expect(texto(p.querySelector("[data-seccion='probabilidad']"))).not.toMatch(/Plazo mínimo/);
  });
  it("la punta ya no tiene plegado propio: todos los plegados siguen cerrados", async () => {
    await pintar(compra({ punta: { compra: D("1295"), venta: D("1305"), hora: "10:35" } }));
    expect(zona().querySelector("details[data-punta]")).toBeNull();
    expect([...zona().querySelectorAll("details")].every((d) => !d.open)).toBe(true);
  });
  it("ningún plegado de más: el cálculo (y la punta solo si la escribió)", async () => {
    await pintar(compra());
    expect([...zona().querySelectorAll("details")].map((d) => d.getAttribute("data-plegado"))).toEqual(["calculo"]);
  });
  it("sin dato (sin tarifa): el motivo queda dentro del detalle plegado, no en una línea a la vista", async () => {
    await pintar(compra({ tarifas: {} }));
    expect(texto(plegado("calculo"))).toContain("Sin tarifa de comisión no se calcula la probabilidad ni la ganancia");
    expect(visible(zona())).not.toContain("cárguela");
  });
});

describe("la zona de decisión · el salto de precio (S-TICK), una sola vez", () => {
  it("el rótulo literal está dentro del plegado del cálculo, con su etiqueta, y no en la sección del equilibrio", async () => {
    for (const r of [compra(), venta()]) {
      await pintar(r);
      const t = zona().querySelectorAll("[data-tick]");
      expect(t).toHaveLength(1);
      expect(t[0]!.closest("details")).toBe(plegado("calculo"));
      expect(texto(t[0])).toContain("Tabla del salto de precio:");
      expect(texto(t[0])).toContain(ROTULO_TICK);
      expect(zona().querySelector("[data-seccion='equilibrio']")).toBeNull();
      expect(texto(zona()).split(ROTULO_TICK)).toHaveLength(2);
    }
  });
  it("lejos de un borde no hay aviso; en un borde sí, una sola vez", async () => {
    await pintar(compra());
    expect(texto(zona())).not.toMatch(/paso mayor/);
    await pintar(calcularTodo(entradaCalcular({}, { precioLimite: D(10000) })));
    expect(texto(zona()).match(new RegExp(AVISO_BORDE.source, "g"))).toHaveLength(1);
    expect(zona().querySelectorAll("[data-tick-borde]")).toHaveLength(1);
  });
  it("sin tarifa no hay precios redondeados y no se pinta el rótulo", async () => {
    await pintar(compra({ tarifas: {} }));
    expect(texto(m.contenedor)).not.toContain(ROTULO_TICK);
    expect(zona().querySelector("[data-tick]")).toBeNull();
  });
});

describe("la zona de decisión · estados sin cifras", () => {
  it("sin cifras: solo la nota de por qué, sin líneas ni plegados", async () => {
    await m.pintar(createElement(Decision, { decision: { sinCifras: "OCUPADO" } }));
    expect(zona().querySelector("[data-sin-cifras='OCUPADO']")).not.toBeNull();
    expect(zona().querySelectorAll("details, [data-cifra]")).toHaveLength(0);
  });
  it("sin decisión (la familia), no pinta nada", async () => {
    await m.pintar(createElement(Decision, { decision: undefined }));
    expect(m.contenedor.querySelector("[data-decision]")).toBeNull();
  });
});
