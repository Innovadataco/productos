// @vitest-environment jsdom
// E3b (a) · A3 · D1 · el formulario del dueño pone la clave `precioActualEscritoPorDueno` («SI») en el pedido SOLO cuando el dueño ESCRIBIÓ el precio actual de trii Pro.
// Nunca con el precio que Yahoo prellena, ni con el campo vacío, ni al cambiar de especie (lo escrito es de UNA especie), ni en la familia. Lo que viaja es lo que muestra el campo: el
// puntero `instanteYahoo` y la marca son excluyentes. Datos inventados (FICTICIA-*, 2027).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { CLAVE_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { montar, type Montaje } from "../../graficas/dom";

const INSTANTE = "2027-03-12T15:42:00.000Z";
const ESPECIES = [
  { id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237", yahoo: { precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene", instante: INSTANTE } },
  { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "379", yahoo: { precio: "11,71", rotulo: "Yahoo, 10:40; escriba el de trii si lo tiene", instante: "2027-03-12T15:40:00.000Z" } },
  { id: "id-ficticia-c", nemotecnico: "FICTICIA-C", cantidad: "5" },
];
let m: Montaje;
const llamadas: { url: string; init: RequestInit }[] = [];
const servidor = vi.fn(async (url: string, init: RequestInit = {}): Promise<Response> => { llamadas.push({ url, init }); return new Response(JSON.stringify({ ok: false, errores: ["x"] }), { status: 400 }); });
beforeEach(() => { llamadas.length = 0; vi.stubGlobal("fetch", servidor); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
async function cambiar(el: HTMLInputElement | HTMLSelectElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const simular = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const ultimo = () => JSON.parse(String(llamadas.at(-1)!.init.body)) as Record<string, string>;
async function pintar(esDueno: boolean, especies = ESPECIES): Promise<void> {
  await m.pintar(createElement(Simulador, { especies, ...(esDueno ? { esDueno } : {}) }));
  // El precio límite se deja sin escribir: sigue a la sugerencia y así el aviso de precio no frena el envío.
  await cambiar(control("sim-cantidad"), "3");
}
const campo = () => control<HTMLInputElement>("sim-precio-actual");

describe("el dueño: la marca viaja solo con lo que ESCRIBIÓ", () => {
  it("escribe el precio de trii: viaja la clave con «SI», el precio escrito y NINGÚN puntero de Yahoo", async () => {
    await pintar(true);
    await cambiar(campo(), "2.400");
    await simular();
    expect(llamadas).toHaveLength(1);
    expect(ultimo()).toMatchObject({ precioActual: "2.400", [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO });
    expect(ultimo()).not.toHaveProperty("instanteYahoo");
  });
  it("el precio sale de Yahoo (prellenado, sin tocar): viaja el puntero y NO la marca", async () => {
    await pintar(true);
    expect(campo().value).toBe("2.345,50");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "2.345,50", instanteYahoo: INSTANTE });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
  });
  it("sin Yahoo y sin escribir (campo vacío): ni marca ni puntero", async () => {
    await pintar(true);
    await cambiar(control("sim-especie"), "id-ficticia-c");
    expect(campo().value).toBe("");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "" });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
    expect(ultimo()).not.toHaveProperty("instanteYahoo");
  });
  it("escribió y borró el campo: el campo queda vacío y no viaja la marca", async () => {
    await pintar(true);
    await cambiar(campo(), "2.400");
    await cambiar(campo(), "");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "" });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
  });
  it("escribió el MISMO texto que Yahoo prellenaba: cuenta como escrito por él (marca, sin puntero)", async () => {
    await pintar(true);
    // Como al teclear: primero un texto distinto y luego el mismo que Yahoo traía (React no avisa de un `input` que deja el valor igual).
    await cambiar(campo(), "2.345,5");
    await cambiar(campo(), "2.345,50");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "2.345,50", [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO });
    expect(ultimo()).not.toHaveProperty("instanteYahoo");
  });
  it("lo escrito es de UNA especie: al cambiar de especie el campo vuelve a Yahoo (o vacío) y la marca se pierde; al volver tampoco reaparece", async () => {
    await pintar(true);
    await cambiar(campo(), "2.400");
    await cambiar(control("sim-especie"), "id-ficticia-b");
    expect(campo().value).toBe("11,71");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "11,71", instanteYahoo: "2027-03-12T15:40:00.000Z" });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
    await cambiar(control("sim-especie"), "id-ficticia-a");
    await simular();
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
  });
  it("escribir en otro campo (la punta, la cantidad) no pone la marca si el precio actual es el de Yahoo", async () => {
    await pintar(true);
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await simular();
    expect(ultimo()).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", instanteYahoo: INSTANTE });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
  });
  it("escribió el precio y también la punta: viajan las tres claves de la punta, la marca y ningún puntero", async () => {
    await pintar(true);
    await cambiar(campo(), "2.400");
    await cambiar(control("sim-punta-compra"), "1.295");
    await cambiar(control("sim-punta-venta"), "1.305");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "2.400", puntaCompra: "1.295", puntaVenta: "1.305", [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO });
    expect(ultimo()).not.toHaveProperty("instanteYahoo");
  });
});

describe("la familia no manda la marca", () => {
  it("escriba lo que escriba, el pedido de la familia no lleva la clave", async () => {
    await pintar(false, ESPECIES.map(({ yahoo: _y, ...e }) => e));
    await cambiar(campo(), "2.400");
    await simular();
    expect(ultimo()).toMatchObject({ precioActual: "2.400" });
    expect(ultimo()).not.toHaveProperty(CLAVE_PRECIO_ESCRITO);
  });
});
