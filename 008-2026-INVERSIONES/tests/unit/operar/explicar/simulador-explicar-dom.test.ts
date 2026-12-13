// @vitest-environment jsdom
// El Simulador de /operar con «Explicar con IA» (frente C, C6): el botón solo se monta si la página lo habilita (el dueño,
// con los dos interruptores: `explicar`) Y la simulación mostrada tiene al menos un punto del después (`puedeExplicar`);
// manda la simulación que se MUESTRA (no lo que haya quedado escrito después) con su huella; una simulación nueva lo
// reinicia; y la lista de «Para revisar» del paso 1 sigue sin región viva. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_EXPLICAR as T } from "@/app/operar/textos-simulador";
import type { VistaFamilia } from "@/app/operar/tipos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { PAQUETE } from "./apoyo.ficticio";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const HUELLA_1 = "11".repeat(32);
const HUELLA_2 = "22".repeat(32);
const REVISAR = [{ nivel: "ALTA" as const, importancia: "Importancia alta", frase: "El peso de «FICTICIA-A» pasa de elevado a muy elevado", nota: "Antes 30,00 % · después 45,13 % · umbral más de 40,00 %" }];
const vista = (extra: Partial<NonNullable<VistaFamilia["analisis"]>> = {}): VistaFamilia => ({
  especies: [{ nemotecnico: "FICTICIA-A", operada: true, cantidadAntes: "1.237", cantidadDespues: "1.240", pesoAntes: "20,00 %", pesoDespues: "30,00 %" }],
  valorOrden: "$ 13.839,81", comision: { fuente: "TARIFA", valor: "$ 49,95", texto: "calculada con su tarifa" },
  cajaAntes: "$ 37.911,47", cajaDespues: "$ 24.021,70", cajaFuente: "Caja certificada.", valorAccionesAntes: "$ 5.711.154", valorAccionesDespues: "$ 5.725.004",
  reglas: [], avisos: [], notas: [],
  analisis: {
    filas: [], escenarios: [], partida: [], notaCaja: "Nota.", paraRevisar: REVISAR, aparecen: [], desaparecen: [], frases: [], rotulo: "Rótulo.",
    huellaCambios: HUELLA_1, puedeExplicar: true, ...extra,
  },
});

let m: Montaje;
let resultados: VistaFamilia[];
let ocupado = false;
const llamadas: { url: string; init: RequestInit }[] = [];
const servidor = async (url: string, init: RequestInit = {}): Promise<Response> => {
  llamadas.push({ url, init });
  if (url === "/api/operar/simular") return new Response(JSON.stringify({ ok: true, vista: resultados.shift() ?? vista() }), { status: 200 });
  if ((init.method ?? "GET") === "POST") {
    if (ocupado && llamadas.filter((l) => l.url === "/api/operar/explicar" && l.init.method === "POST").length > 1) return new Response(JSON.stringify({ codigo: "OCUPADO" }), { status: 429 });
    return new Response(JSON.stringify({ estado: "ACEPTADO", lugar: "EN_CURSO", hash: PAQUETE.hash }), { status: 202 });
  }
  return new Response(JSON.stringify({ estado: "EN_CURSO" }), { status: 200 });
};

beforeEach(() => {
  resultados = [];
  ocupado = false;
  llamadas.length = 0;
  vi.stubGlobal("fetch", vi.fn(servidor));
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

const control = <T extends HTMLElement>(id: string) => m.contenedor.querySelector<T>(`#${id}`)!;
async function cambiar(el: HTMLInputElement | HTMLSelectElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const simular = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const botonExplicar = () => m.contenedor.querySelector<HTMLButtonElement>("button.op-explicar-boton");
async function pintar(explicar?: boolean): Promise<void> {
  await m.pintar(createElement(Simulador, explicar === undefined ? { especies: ESPECIES } : { especies: ESPECIES, explicar }));
  await cambiar(control("sim-cantidad"), "3");
  await cambiar(control("sim-precio"), "4.613,27");
}

describe("quién ve el botón", () => {
  it.each([
    ["sin la propiedad (la familia, o los interruptores apagados)", undefined, vista()],
    ["con `explicar` falso", false, vista()],
    ["con `explicar` pero sin puntos presentes en el después", true, vista({ puedeExplicar: false })],
  ])("%s: no hay botón ni región viva", async (_n, explicar, v) => {
    resultados = [v];
    await pintar(explicar);
    await simular();
    expect(m.contenedor.querySelector(".op-sim-resultado")).not.toBeNull();
    expect(botonExplicar()).toBeNull();
    // A11Y-5: el `role=status` permanente de «Calculando…» (data-sim-estado) no cuenta: es el del simulador, no el de «Explicar con IA».
    expect(m.contenedor.querySelector("[aria-live], [role=status]:not([data-sim-estado])")).toBeNull();
    expect(texto(m.contenedor)).not.toContain(T.ETIQUETA);
  });

  it("con `explicar` y al menos un punto del después: el botón, justo después de la lista de «Para revisar»", async () => {
    resultados = [vista()];
    await pintar(true);
    await simular();
    expect(texto(botonExplicar())).toBe(T.ETIQUETA);
    const lista = m.contenedor.querySelector("ol.op-sim-revisar")!;
    expect(lista.compareDocumentPosition(botonExplicar()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("antes de simular no hay botón (no hay nada que explicar)", async () => {
    await pintar(true);
    expect(botonExplicar()).toBeNull();
  });
});

describe("lo que se manda", () => {
  it("la simulación que se MUESTRA y su huella, aunque el formulario cambie después", async () => {
    resultados = [vista()];
    await pintar(true);
    await simular();
    await cambiar(control("sim-cantidad"), "999");
    await cambiar(control("sim-precio"), "1");
    await act(async () => { botonExplicar()!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const post = llamadas.find((l) => l.url === "/api/operar/explicar" && l.init.method === "POST")!;
    expect(JSON.parse(String(post.init.body))).toEqual({
      instrumentoId: "id-ficticia-a", lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", huellaCambios: HUELLA_1,
    });
  });
});

describe("una simulación nueva reinicia la explicación", () => {
  it("al simular otra vez, el botón vuelve a estar libre y sin el resultado anterior; la huella nueva es la que viaja", async () => {
    resultados = [vista(), vista({ huellaCambios: HUELLA_2 })];
    await pintar(true);
    await simular();
    await act(async () => { botonExplicar()!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(botonExplicar()!.getAttribute("aria-disabled")).toBe("true");
    expect(texto(m.contenedor.querySelector(".op-explicar-estado"))).toBe(T.EN_CURSO);
    await simular();
    expect(botonExplicar()!.getAttribute("aria-disabled")).not.toBe("true");
    expect(texto(m.contenedor.querySelector(".op-explicar-estado"))).toBe("");
    await act(async () => { botonExplicar()!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const posts = llamadas.filter((l) => l.url === "/api/operar/explicar" && l.init.method === "POST");
    expect(posts.map((p) => JSON.parse(String(p.init.body)).huellaCambios)).toEqual([HUELLA_1, HUELLA_2]);
  });

  it("MEDIO-3: con un pedido EN_CURSO se cambia la simulación: el botón nuevo parte libre y, si el servicio sigue ocupado, el texto explica por qué", async () => {
    resultados = [vista(), vista({ huellaCambios: HUELLA_2 })];
    ocupado = true;
    await pintar(true);
    await simular();
    await act(async () => { botonExplicar()!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(texto(m.contenedor.querySelector(".op-explicar-estado"))).toBe(T.EN_CURSO);
    await simular();
    expect(botonExplicar()!.getAttribute("aria-disabled")).toBe("false");
    await act(async () => { botonExplicar()!.click(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(texto(m.contenedor.querySelector(".op-explicar-estado"))).toBe(T.OCUPADO);
    expect(botonExplicar()!.getAttribute("aria-disabled")).toBe("false");
  });
});

describe("regiones vivas: solo el estado del pedido", () => {
  it("con el botón montado hay exactamente UNA región viva, la del estado del pedido; la lista del paso 1 no tiene ninguna", async () => {
    resultados = [vista()];
    await pintar(true);
    await simular();
    const vivas = m.contenedor.querySelectorAll("[aria-live], [role=status]:not([data-sim-estado])");
    expect(vivas).toHaveLength(1);
    expect(vivas[0]!.classList.contains("op-explicar-estado")).toBe(true);
    expect(m.contenedor.querySelector("ol.op-sim-revisar")!.closest("[aria-live], [role=status]")).toBeNull();
    expect(m.contenedor.querySelector("ol.op-sim-revisar [aria-live], ol.op-sim-revisar [role=status]")).toBeNull();
  });
});
