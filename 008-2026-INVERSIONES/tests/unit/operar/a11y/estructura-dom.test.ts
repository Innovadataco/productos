// @vitest-environment jsdom
// Accesibilidad del simulador (/operar) y de la hoja de vida · frente «a11y-operar-hoja» (orch-fix-defect). Lo que se lee en el DOM:
//  A11Y-3  un 400 con los campos rechazados da un mensaje POR CAMPO (3.3.3), no solo el genérico.
//  A11Y-5  «Calculando…» va en un `role=status` que existe desde antes (4.1.3): un anuncio solo se da si la región ya estaba.
//  A11Y-9  las dos cifras de la hoja son una lista de descripción (dl/dt/dd): la etiqueta y el valor quedan relacionados (1.3.1).
//  A11Y-10 «3 m», «12 m»: el lector dice «meses» (3.1.4); lo visible no cambia.
//  A11Y-11 el ⚠ (oculto al lector) lleva «Aviso:» solo para el lector (1.3.1).
//  A11Y-12 sin dos hitos con el mismo nombre (el section y su form) ni regiones anidadas en la zona de decisión (4.1.2).
// Datos inventados.
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Decision } from "@/app/operar/decision/Decision";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { armarVistaHoja, type EstadoHoja } from "@/app/operar/hoja/vista";
import { CLAVE_MODO } from "@/app/operar/modo-resultado";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import type { VistaFamilia } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { calculoDe, datosCompletos, ID, YAHOO } from "../hoja/apoyo-vista.ficticio";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { VISTA_PRACTICA_FICTICIA } from "../practico/apoyo/vista-practica.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const VISTA_BASE: VistaFamilia = {
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.137", pesoAntes: "21,13 %", pesoDespues: "18,02 %" }],
  valorOrden: "$ 461.327", comision: { fuente: "TARIFA", valor: "$ 227,36", texto: "calculada con su tarifa" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 499.011", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.250.000",
  reglas: [], avisos: [], notas: [], analisis: null, practico: VISTA_PRACTICA_FICTICIA,
};

let m: Montaje;
let respuestas: ((r: Response) => void)[];
beforeEach(() => {
  localStorage.setItem(CLAVE_MODO, "portafolio");
  respuestas = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => respuestas.push(r))));
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});
const enviar = async () => act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
const q = <E extends Element>(s: string) => m.contenedor.querySelector<E>(s);

describe("A11Y-5 · «Calculando…» en una región de estado que ya estaba", () => {
  it("hay un role=status vacío antes de simular; es el mismo nodo mientras calcula y dice «Calculando…»; al terminar vuelve a quedar vacío", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    const estado = q<HTMLElement>(".op-sim-salida [role=status]");
    expect(estado, "falta el role=status permanente").not.toBeNull();
    expect(texto(estado)).toBe("");
    await enviar();
    expect(q(".op-sim-salida [role=status]")).toBe(estado);
    expect(texto(estado)).toBe(T.CALCULANDO);
    await responder({ ok: true, vista: VISTA_BASE }, 200);
    expect(q(".op-sim-salida [role=status]")).toBe(estado);
    expect(texto(estado)).toBe("");
  });

  it("es la única región de estado del simulador antes de pedir «Explicar con IA» (la lista de resultados sigue sin región viva)", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ ok: true, vista: VISTA_BASE }, 200);
    expect(m.contenedor.querySelectorAll("[role=status], [aria-live]")).toHaveLength(1);
    expect(q(".op-sim-resultado [role=status], .op-sim-resultado [aria-live]")).toBeNull();
  });
});

describe("A11Y-3 · el 400 dice qué campo falló", () => {
  it("con campos rechazados, la alerta trae el genérico y una línea por cada campo, con su nombre", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ error: "x", campos: ["cantidad", "precioLimite"] }, 400);
    const lineas = [...m.contenedor.querySelectorAll("[role=alert] li")].map((l) => texto(l));
    expect(lineas[0]).toBe(T.INVALIDO);
    expect(lineas).toHaveLength(3);
    expect(lineas[1]).toMatch(/^Cantidad\b/);
    expect(lineas[2]).toMatch(/^Precio por acción\b/);
  });

  it("sin campos (el servidor no los dio), solo el genérico", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ error: "x" }, 400);
    expect([...m.contenedor.querySelectorAll("[role=alert] li")].map((l) => texto(l))).toEqual([T.INVALIDO]);
  });
});

describe("A11Y-11 · el ⚠ lleva «Aviso:» para el lector", () => {
  it("cada ⚠ visible va con un «Aviso:» solo para el lector, y el ⚠ sigue oculto al lector", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ ok: true, vista: VISTA_BASE }, 200);
    const glifos = [...m.contenedor.querySelectorAll('span[aria-hidden="true"]')].filter((g) => g.textContent === "⚠");
    expect(glifos.length, "el caso debe tener ⚠").toBeGreaterThan(0);
    for (const g of glifos) {
      const aviso = g.parentElement!.querySelector(".sr");
      expect(texto(aviso), "falta «Aviso:» junto al ⚠").toBe("Aviso:");
    }
  });
});

describe("A11Y-12 · sin hitos repetidos ni regiones anidadas", () => {
  it("el form del simulador no repite el nombre del section que lo contiene", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    const seccion = q<HTMLElement>("section#simulador")!;
    const forma = q<HTMLElement>("form")!;
    const nombre = (e: HTMLElement) => texto(document.getElementById(e.getAttribute("aria-labelledby") ?? "")) || e.getAttribute("aria-label") || "";
    expect(nombre(seccion)).not.toBe("");
    expect(nombre(forma) === nombre(seccion), "section y form con el mismo nombre").toBe(false);
  });

  it("la zona de decisión es una sola región: sin opinión no hay tarjeta de la IA dentro", async () => {
    await m.pintar(createElement(Decision, { decision: aVistaDecision(compra(), null) }));
    const zona = q<HTMLElement>("[data-decision]")!;
    expect(zona.querySelectorAll("section[aria-labelledby], section[aria-label], [role=region]"), "región con nombre dentro de otra").toHaveLength(0);
    expect(zona.querySelector("[data-opinion-ia]"), "sin opinión no hay tarjeta de la IA").toBeNull();
  });
});

const ESPECIES_HOJA = [{ id: ID, nemotecnico: "FICTICIA-A", cantidad: "60" }];
const pintarHoja = (): HTMLElement => {
  const raiz = document.createElement("div");
  const estado: EstadoHoja = { tipo: "OK", vista: armarVistaHoja({ datos: datosCompletos(), yahoo: YAHOO, calculo: calculoDe(datosCompletos(), YAHOO) }) };
  raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado, especies: ESPECIES_HOJA, elegida: ID }));
  return raiz;
};

describe("A11Y-9 · las cifras de la hoja son dl/dt/dd", () => {
  it("las dos cifras (resultado y costo) están en un dl; cada una con su dt (rótulo) y su dd (valor)", () => {
    const raiz = pintarHoja();
    const cifras = raiz.querySelectorAll("div[data-cifra]");
    expect(cifras).toHaveLength(2);
    for (const c of cifras) {
      expect(c.parentElement?.tagName, "las cifras van dentro de un dl").toBe("DL");
      expect(c.querySelectorAll(":scope > dt")).toHaveLength(1);
      expect(c.querySelectorAll(":scope > dd").length).toBeGreaterThanOrEqual(1);
      expect(c.querySelector("p.hoja-et, p.hoja-cifra"), "ya no son dos <p> sueltos").toBeNull();
    }
  });
});

describe("A11Y-10 · «3 m» y «12 m» se leen «meses»", () => {
  it("cada horizonte trae «N meses» solo para el lector y la «N m» visible va oculta al lector", () => {
    const raiz = pintarHoja();
    const filas = raiz.querySelectorAll("li[data-meses]");
    expect(filas.length, "el caso debe traer proyección").toBeGreaterThan(0);
    for (const li of filas) {
      const n = li.getAttribute("data-meses")!;
      expect(texto(li.querySelector(".hoja-meses"))).toBe(`${n} m`);
      expect(li.querySelector(".hoja-meses")?.getAttribute("aria-hidden")).toBe("true");
      expect(texto(li.querySelector(".hoja-solo-lector"))).toBe(`${n} meses`);
    }
  });
});
