// @vitest-environment jsdom
// E3' · T6 · «Datos de trii (opcional)»: el plegado trae la hora prellenada en el CLIENTE (hora de Bogotá al montar) y la hora SOLA no crea una punta: el pedido solo lleva las tres
// claves de la punta si hay compra o venta (el servidor, con la hora sola, diría «escribió solo una»: leerPunta da FALTA_UNA). Rojo primero: hoy el campo nace vacío y el plegado
// se llama «Más datos (opcional)». Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { leerPunta } from "@/operar/pantalla/punta";
import { montar, type Montaje } from "../../graficas/dom";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const AHORA = new Date("2027-06-10T16:35:00Z"); // 11:35 en Bogotá (UTC−5)
let m: Montaje;
const llamadas: { url: string; init: RequestInit }[] = [];
const servidor = async (url: string, init: RequestInit = {}): Promise<Response> => {
  llamadas.push({ url, init });
  return new Response(JSON.stringify({ estado: "EN_CURSO" }), { status: 200 });
};
beforeEach(() => { llamadas.length = 0; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(AHORA); vi.stubGlobal("fetch", vi.fn(servidor)); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
async function cambiar(el: HTMLInputElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function pintar(): Promise<void> {
  await m.pintar(createElement(Simulador, { especies: ESPECIES, explicar: false }));
  await cambiar(control("sim-cantidad"), "3");
  await cambiar(control("sim-precio"), "4.613,27");
}
const simular = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const pedidos = () => llamadas.filter((l) => l.url === "/api/operar/simular").map((l) => JSON.parse(String(l.init.body)) as Record<string, string>);

describe("el plegado «Datos de trii (opcional)»", () => {
  it("se llama «Datos de trii (opcional)», sigue cerrado y trae los mismos cuatro campos", async () => {
    await pintar();
    const p = m.contenedor.querySelector<HTMLDetailsElement>("details.op-sim-mas-datos")!;
    expect(p.querySelector("summary")!.textContent).toBe("Datos de trii (opcional)");
    expect(T.MAS_DATOS).toBe("Datos de trii (opcional)");
    expect(p.open).toBe(false);
    for (const id of ["sim-precio-actual", "sim-punta-compra", "sim-punta-venta", "sim-punta-hora"]) expect(p.querySelector(`#${id}`), id).not.toBeNull();
  });
  it("la hora nace prellenada en el cliente con la hora de Bogotá; la compra y la venta, vacías", async () => {
    await pintar();
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("11:35");
    expect(control<HTMLInputElement>("sim-punta-compra").value).toBe("");
    expect(control<HTMLInputElement>("sim-punta-venta").value).toBe("");
  });
  it("lo que el usuario escribe en la hora manda: el prellenado no la pisa después", async () => {
    await pintar();
    await cambiar(control("sim-punta-hora"), "10:20");
    vi.setSystemTime(new Date("2027-06-10T18:00:00Z"));
    await cambiar(control("sim-cantidad"), "4");
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:20");
  });
});

describe("hidratación y hora vieja", () => {
  it("B3 · el HTML del servidor trae la hora vacía (el prellenado es solo del cliente: si no, la hidratación no coincide)", () => {
    const html = renderToString(createElement(Simulador, { especies: ESPECIES, explicar: false }));
    const campo = /<input[^>]*id="sim-punta-hora"[^>]*>/.exec(html)?.[0];
    expect(campo).toBeDefined();
    expect(campo).toMatch(/value=""/);
  });
  it("M1 · monta a las 10:00 y escribe compra y venta a las 10:40: el campo dice 10:40; simula a las 11:10 sin tocarla y viaja 10:40 (es la hora de la punta, no la de simular)", async () => {
    vi.setSystemTime(new Date("2027-06-10T15:00:00Z")); // 10:00 en Bogotá
    await pintar();
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:00");
    vi.setSystemTime(new Date("2027-06-10T15:40:00Z"));
    await cambiar(control("sim-punta-compra"), "1.295");
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:40");
    await cambiar(control("sim-punta-venta"), "1.305");
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:40");
    vi.setSystemTime(new Date("2027-06-10T16:10:00Z")); // 11:10: simular NO la cambia
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:40" });
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:40");
  });
  it("M1 · la renovación sigue a cada cambio de la compra o de la venta mientras no la toque (la última escritura manda)", async () => {
    vi.setSystemTime(new Date("2027-06-10T15:00:00Z"));
    await pintar();
    await cambiar(control("sim-punta-compra"), "1.295");
    vi.setSystemTime(new Date("2027-06-10T15:50:00Z"));
    await cambiar(control("sim-punta-venta"), "1.305");
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:50");
  });
  it("M1 · si la editó a 10:05, viaja 10:05 y escribir la punta DESPUÉS no la pisa", async () => {
    vi.setSystemTime(new Date("2027-06-10T15:00:00Z"));
    await pintar();
    await cambiar(control("sim-punta-hora"), "10:05");
    vi.setSystemTime(new Date("2027-06-10T15:40:00Z"));
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    expect(control<HTMLInputElement>("sim-punta-hora").value).toBe("10:05");
    vi.setSystemTime(new Date("2027-06-10T16:10:00Z"));
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaHora: "10:05" });
  });
  it("M1 · si la editó y la dejó vacía, viaja vacía (sin hora), no la del momento", async () => {
    vi.setSystemTime(new Date("2027-06-10T15:00:00Z"));
    await pintar();
    await cambiar(control("sim-punta-hora"), "");
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    vi.setSystemTime(new Date("2027-06-10T15:40:00Z"));
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaHora: "" });
  });
});

describe("la hora sola no crea una punta", () => {
  it("control: con la hora sola, el servidor la leería como «escribió solo una» (por eso el cliente no la manda)", () => {
    expect(leerPunta(undefined, undefined, "11:35")).toEqual({ estado: "IGNORADA", motivo: "FALTA_UNA" });
  });
  it("con la hora prellenada y sin compra ni venta, el pedido es el de siempre: sin ninguna clave de la punta", async () => {
    await pintar();
    await simular();
    expect(pedidos()).toHaveLength(1);
    expect(Object.keys(pedidos()[0]!).filter((k) => k.startsWith("punta"))).toEqual([]);
  });
  it("con la hora editada y sin compra ni venta, tampoco", async () => {
    await pintar();
    await cambiar(control("sim-punta-hora"), "09:45");
    await simular();
    expect(Object.keys(pedidos()[0]!).filter((k) => k.startsWith("punta"))).toEqual([]);
  });
  it("con compra y venta, las tres claves viajan, con la hora prellenada", async () => {
    await pintar();
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "11:35" });
  });
  it("con solo la compra escrita, las tres claves viajan (el servidor dice «escribió solo una», como hoy)", async () => {
    await pintar();
    await cambiar(control("sim-punta-compra"), "1.295");
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaCompra: "1.295", puntaVenta: "", puntaHora: "11:35" });
  });
  it("con la hora borrada y compra y venta escritas, viajan las tres con la hora vacía (sin hora)", async () => {
    await pintar();
    await cambiar(control("sim-punta-hora"), "");
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await simular();
    expect(pedidos()[0]).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "" });
  });
});
