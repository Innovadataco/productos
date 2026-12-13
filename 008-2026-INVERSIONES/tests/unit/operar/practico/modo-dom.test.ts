// @vitest-environment jsdom
// S2 · el selector «Qué quiere ver»: «La acción sola» por omisión y «Con mi plan y portafolio» (lo de antes). Es solo presentación:
// cambiar de modo no vuelve a pedir nada (un solo fetch), el modo sobrevive entre simulaciones y se guarda en localStorage (si lanza o trae basura, vale
// «La acción sola»). En «La acción sola» no salen el plan (con su regla ficticia de $ 5.000.000), «Dónde mirar» con el botón de la IA, el riesgo del
// portafolio ni el detalle. Sin la vista práctica no hay selector. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLAVE_MODO, guardarModo, leerModo } from "@/app/operar/modo-resultado";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T, TEXTOS_EXPLICAR } from "@/app/operar/textos-simulador";
import type { VistaFamilia } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { prohibidasEn } from "../informe/lenguaje";
import { VISTA_PRACTICA_FICTICIA } from "./apoyo/vista-practica.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const vista = (practico: VistaFamilia["practico"]): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.137", pesoAntes: "21,13 %", pesoDespues: "18,02 %" }],
  valorOrden: "$ 461.327", comision: { fuente: "TARIFA", valor: "$ 230,66", texto: "calculada con su tarifa" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 499.007,81", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.250.000",
  reglas: [], avisos: [], notas: [],
  analisis: {
    filas: [], escenarios: [], partida: [], notaCaja: "Nota.", paraRevisar: [{ nivel: "ALTA", importancia: "Importancia alta", frase: "Frase ficticia", nota: "Nota" }], aparecen: [], desaparecen: [], frases: [], rotulo: "Rótulo.",
    huellaCambios: "11".repeat(32), puedeExplicar: true,
  },
  practico,
});

let m: Montaje;
let fetchFalso: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  fetchFalso = vi.fn(async () => new Response(JSON.stringify({ ok: true, vista: vista(VISTA_PRACTICA_FICTICIA) }), { status: 200 }));
  vi.stubGlobal("fetch", fetchFalso);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const enviar = async () => act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); });
const q = <T extends Element>(s: string) => m.contenedor.querySelector<T>(s);
const boton = (nombre: string) => [...m.contenedor.querySelectorAll<HTMLButtonElement>(".op-sim-modo button")].find((b) => b.textContent === nombre)!;
const clic = async (b: HTMLElement) => act(async () => { b.click(); });
/** Lo que se ve: el texto del resultado sin lo que lleva el atributo `hidden` (esconder no es desmontar). */
function visible(el: Element): string {
  if (el.hasAttribute("hidden")) return "";
  return el.children.length === 0 ? (el.textContent ?? "") : [...el.childNodes].map((n) => (n.nodeType === 1 ? visible(n as Element) : (n.textContent ?? ""))).join("");
}
const todo = () => visible(q(".op-sim-resultado")!);
const oculto = (el: Element | null) => el !== null && el.closest("[hidden]") !== null;
async function simular(opciones: { practico?: VistaFamilia["practico"]; explicar?: boolean } = {}) {
  if (opciones.practico !== undefined) fetchFalso.mockImplementation(async () => new Response(JSON.stringify({ ok: true, vista: vista(opciones.practico!) }), { status: 200 }));
  await m.pintar(createElement(Simulador, { especies: ESPECIES, explicar: opciones.explicar ?? false }));
  await enviar();
}

describe("el selector", () => {
  it("es un grupo «Qué quiere ver» con dos botones que dicen cuál está activo; «La acción sola» es el de omisión", async () => {
    await simular();
    const grupo = q(".op-sim-modo")!;
    expect(grupo.getAttribute("role")).toBe("group");
    expect(grupo.getAttribute("aria-label")).toBe("Qué quiere ver");
    expect(T.MODO_GRUPO).toBe("Qué quiere ver");
    expect([...grupo.querySelectorAll("button")].map((b) => [b.textContent, b.getAttribute("aria-pressed"), b.type])).toEqual([["La acción sola", "true", "button"], ["Con mi plan y portafolio", "false", "button"]]);
  });

  it("va arriba del resultado: después del título y antes del titular", async () => {
    await simular();
    const h3 = q(".op-sim-resultado h3")!;
    const grupo = q(".op-sim-modo")!;
    const titular = q(".op-sim-titular")!;
    expect(h3.compareDocumentPosition(grupo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(grupo.compareDocumentPosition(titular) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.activeElement).toBe(h3);
  });

  it("sin la vista práctica no hay selector y la pantalla sigue como era", async () => {
    await simular({ practico: null });
    expect(q(".op-sim-modo")).toBeNull();
    expect(texto(q(".op-sim-resultado")!)).toContain("Para revisar");
  });

  it("el texto del selector no trae consejo (con control positivo)", () => {
    expect(prohibidasEn([T.MODO_GRUPO, T.MODO_ACCION, T.MODO_PORTAFOLIO].join(" "))).toEqual([]);
    expect(prohibidasEn("Le conviene ver todo")).not.toEqual([]);
  });
});

describe("«La acción sola» (por omisión)", () => {
  it("muestra el titular, el resumen sin caja ni peso, los datos sin caja ni plan, el precio límite, la tabla, la historia y la proyección", async () => {
    await simular({ explicar: true });
    const t = todo();
    for (const x of ["Vender 100 FICTICIA-A a $ 4.613,27", "Recibe $ 461.096,34", "FICTICIA-A 1.237 → 1.137 acciones", "Precios al cierre del 25-mar-2027 (hace 2 días hábiles)", "Fuentes de los datos", "Fuente yahoo", "Su precio límite", "A otros precios, con su comisión real", "FICTICIA-A en su historia", "Proyección de FICTICIA-A (no es una predicción)"]) expect(t, x).toContain(x);
    for (const x of ["Caja $", "Caja:", "pesa", "Plan vigente", "21,13 %"]) expect(t, x).not.toContain(x);
    expect(m.contenedor.querySelectorAll("table.op-sim-sensibilidad tbody tr")).toHaveLength(5);
  });

  it("no muestra su plan (ni el texto de la regla de $ 5.000.000), dónde mirar, el botón «Explicar con IA», el riesgo del portafolio ni el detalle", async () => {
    await simular({ explicar: true });
    const t = todo();
    for (const x of ["Su plan dice", "5.000.000", "Dónde mirar", "Riesgo del portafolio", "Ver detalle", "Importancia alta"]) expect(t, x).not.toContain(x);
    // Escondido, no desmontado: así cambiar de modo no pierde el detalle abierto ni la explicación de la IA.
    expect(oculto(q("details.op-sim-detalle"))).toBe(true);
    expect(oculto(q("ol.op-sim-revisar"))).toBe(true);
    const ia = [...m.contenedor.querySelectorAll("button")].find((b) => b.textContent === TEXTOS_EXPLICAR.ETIQUETA);
    expect(oculto(ia ?? null)).toBe(true);
  });

  it("los avisos de la acción sí se muestran, con su marca oculta al lector", async () => {
    const practico = { ...VISTA_PRACTICA_FICTICIA, resumen: { ...VISTA_PRACTICA_FICTICIA.resumen, avisosAccion: ["Sin cierre guardado de FICTICIA-A: no se calcula su valor."], avisos: ["Aviso de caja que no va aquí."] } };
    await simular({ practico });
    expect(todo()).toContain("Sin cierre guardado de FICTICIA-A: no se calcula su valor.");
    expect(todo()).not.toContain("Aviso de caja que no va aquí.");
    expect([...m.contenedor.querySelectorAll(".op-sim-resultado [aria-hidden='true']")].every((g) => g.textContent === "⚠")).toBe(true);
  });

  it("la tabla no lleva el aviso de caja aunque la compra pase de la caja", async () => {
    const filas = VISTA_PRACTICA_FICTICIA.sensibilidad.filas.map((f) => ({ ...f, superaCaja: true }));
    await simular({ practico: { ...VISTA_PRACTICA_FICTICIA, sensibilidad: { ...VISTA_PRACTICA_FICTICIA.sensibilidad, filas } } });
    expect(todo()).not.toContain("pasa la caja registrada");
  });
});

describe("«Con mi plan y portafolio» (lo de hoy)", () => {
  it("muestra todo: caja, peso, plan con su regla, dónde mirar con el botón, riesgo y detalle", async () => {
    await simular({ explicar: true });
    await clic(boton("Con mi plan y portafolio"));
    expect(boton("Con mi plan y portafolio").getAttribute("aria-pressed")).toBe("true");
    expect(boton("La acción sola").getAttribute("aria-pressed")).toBe("false");
    const t = todo();
    for (const x of ["Caja $ 37.911,47", "pesa 21,13 % → 18,02 %", "Caja: su saldo", "Su plan dice", "5.000.000", "Dónde mirar", "Riesgo del portafolio", "Ver detalle", "Plan vigente desde"]) expect(t, x).toContain(x);
    const ia = [...m.contenedor.querySelectorAll("button")].find((b) => b.textContent === TEXTOS_EXPLICAR.ETIQUETA);
    expect(ia && !oculto(ia)).toBe(true);
    expect(oculto(q("details.op-sim-detalle"))).toBe(false);
  });

  it("la tabla dice cuándo la compra pasa de la caja", async () => {
    const filas = VISTA_PRACTICA_FICTICIA.sensibilidad.filas.map((f, i) => ({ ...f, superaCaja: i === 4 }));
    await simular({ practico: { ...VISTA_PRACTICA_FICTICIA, sensibilidad: { ...VISTA_PRACTICA_FICTICIA.sensibilidad, filas } } });
    await clic(boton("Con mi plan y portafolio"));
    const celdas = [...m.contenedor.querySelectorAll("table.op-sim-sensibilidad tbody tr")].map((f) => f.querySelectorAll("td")[2]!.textContent);
    expect(celdas.map((c) => c!.endsWith(" · pasa la caja registrada"))).toEqual([false, false, false, false, true]);
  });

  it("nada de lo pintado en los dos modos trae consejo", async () => {
    await simular({ explicar: true });
    expect(prohibidasEn(todo())).toEqual([]);
    await clic(boton("Con mi plan y portafolio"));
    expect(prohibidasEn(todo())).toEqual([]);
  });
});

describe("cambiar de modo conserva lo que el dueño ya hizo", () => {
  const HASH = "ab".repeat(32);
  beforeEach(() => {
    fetchFalso.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes("/api/operar/explicar")) {
        return new Response(JSON.stringify((init?.method ?? "GET") === "POST" ? { estado: "ACEPTADO", lugar: "EN_CURSO", hash: HASH } : { estado: "EN_CURSO" }), { status: (init?.method ?? "GET") === "POST" ? 202 : 200 });
      }
      return new Response(JSON.stringify({ ok: true, vista: vista(VISTA_PRACTICA_FICTICIA) }), { status: 200 });
    });
  });

  it("el detalle abierto sigue abierto al ir a «La acción sola» y volver", async () => {
    await simular();
    await clic(boton("Con mi plan y portafolio"));
    const d = q<HTMLDetailsElement>("details.op-sim-detalle")!;
    d.open = true;
    await clic(boton("La acción sola"));
    expect(oculto(d)).toBe(true);
    await clic(boton("Con mi plan y portafolio"));
    expect(q<HTMLDetailsElement>("details.op-sim-detalle")).toBe(d);
    expect(d.open).toBe(true);
    expect(oculto(d)).toBe(false);
  });

  it("la explicación de la IA pedida sigue ahí, con su mismo estado, al cambiar de modo", async () => {
    await simular({ explicar: true });
    await clic(boton("Con mi plan y portafolio"));
    const pedir = [...m.contenedor.querySelectorAll("button")].find((b) => b.textContent === TEXTOS_EXPLICAR.ETIQUETA)!;
    await clic(pedir);
    const estado = q(".op-explicar-estado")!;
    expect(estado.textContent).toBe(TEXTOS_EXPLICAR.EN_CURSO);
    await clic(boton("La acción sola"));
    expect(oculto(estado)).toBe(true);
    await clic(boton("Con mi plan y portafolio"));
    expect(q(".op-explicar-estado")).toBe(estado);
    expect(estado.textContent).toBe(TEXTOS_EXPLICAR.EN_CURSO);
    expect(oculto(estado)).toBe(false);
  });
});

describe("cambiar de modo es solo presentación", () => {
  it("no vuelve a pedir nada: un solo fetch en todo el recorrido", async () => {
    await simular();
    for (const n of ["Con mi plan y portafolio", "La acción sola", "Con mi plan y portafolio", "La acción sola"]) await clic(boton(n));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("el foco se queda en el botón que se pulsó", async () => {
    await simular();
    const b = boton("Con mi plan y portafolio");
    b.focus();
    await clic(b);
    expect(document.activeElement).toBe(boton("Con mi plan y portafolio"));
  });

  it("el modo no se reinicia entre simulaciones; la nueva simulación lleva el foco al título", async () => {
    await simular();
    await clic(boton("Con mi plan y portafolio"));
    await enviar();
    expect(boton("Con mi plan y portafolio").getAttribute("aria-pressed")).toBe("true");
    expect(todo()).toContain("Su plan dice");
    expect(document.activeElement).toBe(q(".op-sim-resultado h3"));
    expect(fetchFalso).toHaveBeenCalledTimes(2);
  });
});

describe("el modo en localStorage", () => {
  it("se guarda al cambiar y se recupera al volver", async () => {
    await simular();
    await clic(boton("Con mi plan y portafolio"));
    expect(localStorage.getItem(CLAVE_MODO)).toBe("portafolio");
    m.desmontar();
    m = montar();
    await simular();
    expect(boton("Con mi plan y portafolio").getAttribute("aria-pressed")).toBe("true");
    await clic(boton("La acción sola"));
    expect(localStorage.getItem(CLAVE_MODO)).toBe("accion");
  });

  it("un valor basura cae a «La acción sola»", async () => {
    localStorage.setItem(CLAVE_MODO, "{basura}");
    await simular();
    expect(boton("La acción sola").getAttribute("aria-pressed")).toBe("true");
    expect(leerModo()).toBe("accion");
  });

  it("si leer lanza, queda «La acción sola»; si guardar lanza, el modo cambia igual", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("sin almacenamiento"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("lleno"); });
    await simular();
    expect(boton("La acción sola").getAttribute("aria-pressed")).toBe("true");
    await clic(boton("Con mi plan y portafolio"));
    expect(boton("Con mi plan y portafolio").getAttribute("aria-pressed")).toBe("true");
    expect(todo()).toContain("Su plan dice");
    expect(() => guardarModo("accion")).not.toThrow();
  });

  it("sin localStorage (el servidor), leerModo da «La acción sola»", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(leerModo()).toBe("accion");
  });
});
