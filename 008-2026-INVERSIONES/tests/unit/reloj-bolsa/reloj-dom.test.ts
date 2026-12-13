// @vitest-environment jsdom
// Componente del reloj (reloj de la bolsa, rebanada 8): hidratación sin desajuste, repinta solo al cambiar el minuto,
// anuncio solo en los umbrales, corrección contra el servidor y un Date del navegador corrido que no cambia lo mostrado.
// Fechas ficticias de 2027; el «servidor» es un reloj simulado con el reloj monótono (performance.now) falso.
import { act, createElement, Profiler } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RelojBolsa, type DatosReloj } from "@/app/_comun/reloj-bolsa/RelojBolsa";
import { montar, type Montaje } from "../graficas/dom";
import { CALENDARIO_2027, cot } from "../bolsa/ayudas";

const SEG = 1000;
const MIN = 60 * SEG;
const FALSOS = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] as const;

const props = (ahora: Date, extra: Partial<DatosReloj> = {}): DatosReloj => ({
  ahoraMs: ahora.getTime(),
  noHabiles: [...CALENDARIO_2027.noHabiles],
  aniosCubiertos: [...CALENDARIO_2027.aniosCubiertos],
  respaldo: false,
  ...extra,
});

let m: Montaje;
let inicioServidor = 0;
let inicioLocal = 0;
let respuesta: () => Promise<unknown>;
const fetchFalso = vi.fn();

/** Arranca con el reloj del navegador corrido `corrimientoMs` respecto del servidor. */
function iniciar(servidor: Date, corrimientoMs = 0): void {
  vi.useFakeTimers({ now: servidor.getTime() + corrimientoMs, toFake: [...FALSOS] });
  inicioServidor = servidor.getTime();
  inicioLocal = performance.now();
  const servidorAhora = (): number => inicioServidor + (performance.now() - inicioLocal);
  respuesta = async () => ({ ok: true, json: async () => ({ ahoraMs: servidorAhora() }) });
  fetchFalso.mockReset();
  fetchFalso.mockImplementation(() => respuesta());
  vi.stubGlobal("fetch", fetchFalso);
}

const texto = (sel: string): string => m.contenedor.querySelector(sel)?.textContent ?? "";
const fecha = (): string => texto("time");
const estado = (): string => texto(".reloj-estado");
const anuncio = (): string => texto("[role=status]");
const avanzar = (ms: number): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("RelojBolsa", () => {
  it("es una sección con nombre, una hora con dateTime y una sola región de estado que anuncia con cortesía", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    const seccion = m.contenedor.querySelector("section");
    expect(seccion?.getAttribute("aria-label")).toBe("Hora de Colombia y estado de la bolsa");
    expect(m.contenedor.querySelector("time")?.getAttribute("datetime")).toBe("2027-02-10T15:42:00-05:00");
    const regiones = m.contenedor.querySelectorAll("[role=status]");
    expect(regiones).toHaveLength(1);
    expect(regiones[0]!.getAttribute("aria-live")).toBe("polite");
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:42 COT");
    expect(estado()).toBe("Cierre de la bolsa en 13 min");
  });

  it("hidrata el HTML del servidor sin desajuste", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    const datos = props(cot(2027, 2, 10, 15, 42, 10));
    const contenedor = document.createElement("div");
    document.body.append(contenedor);
    contenedor.innerHTML = renderToString(createElement(RelojBolsa, datos));
    const html = contenedor.innerHTML;
    const errores = vi.spyOn(console, "error").mockImplementation(() => {});
    let raiz!: Root;
    await act(async () => { raiz = hydrateRoot(contenedor, createElement(RelojBolsa, datos)); });
    expect(errores).not.toHaveBeenCalled();
    expect(contenedor.innerHTML).toBe(html);
    expect(contenedor.querySelector("time")?.textContent).toBe("Miércoles 10 de febrero de 2027 · 15:42 COT");
    act(() => raiz.unmount());
    contenedor.remove();
  });

  it("repinta solo al cambiar el minuto (sin segundero)", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    let pinturas = 0;
    await m.pintar(createElement(Profiler, { id: "r", onRender: () => { pinturas += 1; } }, createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10)))));
    await avanzar(SEG);
    const antes = pinturas;
    await avanzar(47 * SEG);
    expect(pinturas).toBe(antes);
    expect(fecha()).toContain("15:42");
    await avanzar(3 * SEG);
    expect(pinturas).toBeGreaterThan(antes);
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:43 COT");
    expect(estado()).toBe("Cierre de la bolsa en 12 min");
  });

  it("el anuncio solo cambia al cruzar 30, 15, 5 y 1 minutos y con el tipo de estado", async () => {
    iniciar(cot(2027, 2, 10, 15, 20, 5));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 20, 5))));
    const inicial = anuncio();
    expect(inicial).toContain("Cierre de la bolsa en 35 min");
    await avanzar(4 * MIN);
    expect(estado()).toBe("Cierre de la bolsa en 31 min");
    expect(anuncio()).toBe(inicial);
    await avanzar(MIN);
    expect(anuncio()).toContain("Cierre de la bolsa en 30 min");
    const treinta = anuncio();
    await avanzar(4 * MIN);
    expect(estado()).toBe("Cierre de la bolsa en 26 min");
    expect(anuncio()).toBe(treinta);
    await avanzar(11 * MIN);
    expect(anuncio()).toContain("Cierre de la bolsa en 15 min");
    await avanzar(10 * MIN);
    expect(anuncio()).toContain("Cierre de la bolsa en 5 min");
    await avanzar(4 * MIN);
    expect(anuncio()).toContain("Cierre de la bolsa en 1 min");
    await avanzar(MIN);
    expect(anuncio()).toContain("Subasta de cierre");
  });

  it("un Date del navegador corrido 3 horas no cambia lo mostrado", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10), 3 * 60 * MIN);
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:42 COT");
    await avanzar(5 * MIN);
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:47 COT");
    expect(estado()).toBe("Cierre de la bolsa en 8 min");
  });

  it("al montar se corrige contra el servidor: si la página llegó vieja, salta a la hora real", async () => {
    iniciar(cot(2027, 2, 10, 15, 50, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0]![0]).toBe("/api/bolsa/ahora");
    expect(fetchFalso.mock.calls[0]![1]).toMatchObject({ cache: "no-store" });
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:50 COT");
  });

  it("vuelve a sincronizar cada 60 s, al volver a la pestaña y al enfocar la ventana", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    await avanzar(60 * SEG);
    expect(fetchFalso).toHaveBeenCalledTimes(2);
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(fetchFalso).toHaveBeenCalledTimes(3);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(fetchFalso).toHaveBeenCalledTimes(4);
  });

  it("rechaza una medida con viaje de más de 3 s y reintenta a los 15 s", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    respuesta = () => new Promise((res) => setTimeout(() => res({ ok: true, json: async () => ({ ahoraMs: cot(2027, 2, 10, 17, 0).getTime() }) }), 4 * SEG));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    await avanzar(5 * SEG);
    expect(fecha()).toContain("15:42");
    const llamadas = fetchFalso.mock.calls.length;
    respuesta = async () => ({ ok: true, json: async () => ({ ahoraMs: inicioServidor + (performance.now() - inicioLocal) }) });
    await avanzar(15 * SEG);
    expect(fetchFalso.mock.calls.length).toBeGreaterThan(llamadas);
  });

  it("sin sincronía en 3 minutos dice «hora sin confirmar» y lo quita al volver a medir", async () => {
    iniciar(cot(2027, 2, 10, 15, 0, 10));
    respuesta = async () => { throw new Error("sin red"); };
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 0, 10))));
    await avanzar(170 * SEG);
    expect(estado()).not.toContain("hora sin confirmar");
    await avanzar(15 * SEG);
    expect(estado()).toContain("· hora sin confirmar");
    respuesta = async () => ({ ok: true, json: async () => ({ ahoraMs: inicioServidor + (performance.now() - inicioLocal) }) });
    await avanzar(60 * SEG);
    expect(estado()).not.toContain("hora sin confirmar");
  });

  it("una respuesta que no es válida no mueve la hora", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    respuesta = async () => ({ ok: true, json: async () => ({ ahoraMs: "mañana" }) });
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fecha()).toContain("15:42");
  });

  it("usa los festivos que le llegan: un festivo ficticio dice «Bolsa cerrada (festivo)»", async () => {
    iniciar(cot(2027, 3, 22, 11, 0, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 3, 22, 11, 0, 10))));
    expect(estado()).toBe("Bolsa cerrada (festivo) · abre mañana a las 8:30");
  });

  it("al desmontar no deja temporizadores ni oyentes", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    m.desmontar();
    expect(vi.getTimerCount()).toBe(0);
    const llamadas = fetchFalso.mock.calls.length;
    window.dispatchEvent(new Event("focus"));
    expect(fetchFalso.mock.calls.length).toBe(llamadas);
  });

  it("el intervalo de 60 s no sincroniza con la pestaña oculta y vuelve a hacerlo al verla", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    try {
      await avanzar(120 * SEG);
      expect(fetchFalso).toHaveBeenCalledTimes(1);
    } finally {
      delete (document as { visibilityState?: unknown }).visibilityState;
    }
    await avanzar(60 * SEG);
    expect(fetchFalso.mock.calls.length).toBeGreaterThan(1);
  });

  it("tras una suspensión (Date salta y el reloj monótono no) sincroniza en el siguiente minuto; Date solo detecta", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 10 * MIN);
    await avanzar(55 * SEG);
    expect(fetchFalso).toHaveBeenCalledTimes(2);
    expect(fecha()).toBe("Miércoles 10 de febrero de 2027 · 15:43 COT");
  });

  it("una respuesta sin ahoraMs numérico no mueve la hora y se reintenta a los 15 s", async () => {
    iniciar(cot(2027, 2, 10, 15, 42, 10));
    respuesta = async () => ({ ok: true, json: async () => null });
    await m.pintar(createElement(RelojBolsa, props(cot(2027, 2, 10, 15, 42, 10))));
    expect(fecha()).toContain("15:42");
    await avanzar(15 * SEG);
    expect(fetchFalso).toHaveBeenCalledTimes(2);
  });
});

