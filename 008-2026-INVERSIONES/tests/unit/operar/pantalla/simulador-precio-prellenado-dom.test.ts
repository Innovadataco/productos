// @vitest-environment jsdom
// El simulador de /operar prellena «Precio por acción» con el último precio conocido, por prioridad: 1) el de trii escrito en «Precio actual», 2) el de Yahoo del día,
// 3) el último cierre; sin ninguno queda vacío. La única línea de ayuda visible del campo dice la fuente (y la hora); lo que el usuario escribe no se pisa; el aviso
// del ±20 % sigue igual; la línea va por aria-describedby. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";

const YAHOO = { precio: "2.345,50", rotulo: "Yahoo, 14:32; escriba el de trii si lo tiene", hora: "14:32", viejo: false };
const CIERRE = { precio: "2.300", fecha: "12-mar-2027" };
const A = { id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" };
const TODAS = [{ ...A, yahoo: YAHOO, cierre: CIERRE }];
const SOLO_CIERRE = [{ ...A, cierre: CIERRE }];
const NINGUNA = [A];

let m: Montaje;
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}));
beforeEach(() => { fetchFalso.mockClear(); vi.stubGlobal("fetch", fetchFalso); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
const precio = () => control<HTMLInputElement>("sim-precio");
async function cambiar(el: HTMLInputElement | HTMLSelectElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const salir = async (el: HTMLElement) => { await act(async () => { el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); }); };
const enviar = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); };
const linea = () => texto(m.contenedor.querySelector("#sim-ayuda-precio"));
const describe_ = () => (precio().getAttribute("aria-describedby") ?? "").split(" ").filter((x) => x !== "");
const visiblesDe = () => describe_().map((id) => m.contenedor.querySelector<HTMLElement>(`[id="${id}"]`)).filter((e): e is HTMLElement => e !== null && !e.hidden);

describe("prellenado con cada fuente", () => {
  it("1 · el de trii escrito en «Precio actual» (aunque haya Yahoo y cierre)", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-precio-actual"), "2.400");
    await salir(control("sim-precio-actual"));
    expect(precio().value).toBe("2.400");
    expect(linea()).toBe("Último precio: trii Pro");
  });
  it("2 · el de Yahoo del día, con su hora (sin el de trii)", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    expect(precio().value).toBe("2.345,50");
    expect(linea()).toBe("Último precio: Yahoo, 14:32");
  });
  it("3 · el último cierre (sin Yahoo ni trii)", async () => {
    await m.pintar(createElement(Simulador, { especies: SOLO_CIERRE }));
    expect(precio().value).toBe("2.300");
    expect(linea()).toBe("Último precio: cierre del 12-mar-2027");
  });
  it("vacío sin ningún precio, y la línea es la de siempre", async () => {
    await m.pintar(createElement(Simulador, { especies: NINGUNA }));
    expect(precio().value).toBe("");
    expect(linea()).toBe(T.AYUDA_PRECIO);
  });
  it("lo prellenado viaja en el pedido tal cual", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "3");
    await enviar();
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body))).toMatchObject({ precioLimite: "2.345,50", precioActual: "2.345,50" });
  });
  it("al cambiar de especie sin haber escrito el precio, sigue a la nueva; sin precio en la nueva queda vacío", async () => {
    await m.pintar(createElement(Simulador, { especies: [...TODAS, { id: "id-ficticia-b", nemotecnico: "FICTICIA-B", cantidad: "5", cierre: { precio: "11,71", fecha: null } }, { id: "id-ficticia-c", nemotecnico: "FICTICIA-C", cantidad: "1" }] }));
    await cambiar(control<HTMLSelectElement>("sim-especie"), "id-ficticia-b");
    expect(precio().value).toBe("11,71");
    expect(linea()).toBe("Último precio: último cierre");
    await cambiar(control<HTMLSelectElement>("sim-especie"), "id-ficticia-c");
    expect(precio().value).toBe("");
  });
});

describe("lo que el usuario escribe no se pisa", () => {
  it("un precio escrito sigue ahí aunque cambie «Precio actual»; la línea vuelve a la de siempre", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(precio(), "2.500");
    expect(linea()).toBe(T.AYUDA_PRECIO);
    await cambiar(control<HTMLInputElement>("sim-precio-actual"), "2.400");
    expect(precio().value).toBe("2.500");
    await cambiar(control<HTMLInputElement>("sim-precio-actual"), "");
    expect(precio().value).toBe("2.500");
  });
  it("si lo borra a mano, queda vacío (lo escrito, aun vacío, manda) y no vuelve el prellenado", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(precio(), "");
    expect(precio().value).toBe("");
    await cambiar(control<HTMLInputElement>("sim-precio-actual"), "2.400");
    expect(precio().value).toBe("");
  });
});

describe("el aviso del ±20 % sigue igual", () => {
  it("prellenado y sin tocar, no avisa (es el mismo precio) y simula", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "3");
    await enviar();
    expect(m.contenedor.querySelector("[data-aviso-precio]")).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
  // Ajuste (antes: «… con solo el cierre (sin precio actual) no avisa»): la referencia del aviso ya es el último precio que conoce el sistema, también el cierre.
  it("un valor escrito lejos del último precio conocido avisa, con Yahoo y también con solo el cierre (aunque «Precio actual» esté vacío)", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "3");
    await cambiar(precio(), "9.999");
    await enviar();
    expect(m.contenedor.querySelector("[data-aviso-precio]")).not.toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
    m.desmontar();
    m = montar();
    await m.pintar(createElement(Simulador, { especies: SOLO_CIERRE }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "3");
    await cambiar(precio(), "9.999");
    await cambiar(control<HTMLInputElement>("sim-precio-actual"), "");
    await enviar();
    expect(m.contenedor.querySelector("[data-aviso-precio]")).not.toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("accesibilidad de la línea de fuente", () => {
  it("es la única línea de ayuda visible del campo, la cita su aria-describedby y es corta", async () => {
    for (const especies of [TODAS, SOLO_CIERRE, NINGUNA]) {
      await m.pintar(createElement(Simulador, { especies }));
      expect(visiblesDe().map((e) => e.id)).toEqual(["sim-ayuda-precio"]);
      expect(linea().length).toBeLessThanOrEqual(80);
      m.desmontar();
      m = montar();
    }
  });
});

describe("el precio no salta mientras se escribe el precio actual", () => {
  const actual = () => control<HTMLInputElement>("sim-precio-actual");
  it("letra a letra el precio prellenado no cambia; al salir del campo con un valor válido, sí", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    for (const parcial of ["1", "1.", "1.2", "1.23", "1.234", "1.234,", "1.234,5"]) {
      await cambiar(actual(), parcial);
      expect(precio().value, parcial).toBe("2.345,50");
      expect(linea(), parcial).toBe("Último precio: Yahoo, 14:32");
    }
    await salir(actual());
    expect(precio().value).toBe("1.234,5");
    expect(linea()).toBe("Último precio: trii Pro");
  });
  it("al salir con un valor que no es un precio (vacío, letras, más de 2 decimales) sigue Yahoo", async () => {
    for (const malo of ["", "abc", "2.345,567"]) {
      await m.pintar(createElement(Simulador, { especies: TODAS }));
      await cambiar(actual(), malo);
      await salir(actual());
      expect(precio().value, JSON.stringify(malo)).toBe("2.345,50");
      m.desmontar();
      m = montar();
    }
  });
  it("lo ya confirmado se queda mientras se reescribe: solo cambia al salir de nuevo", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(actual(), "2.400");
    await salir(actual());
    await cambiar(actual(), "2.500");
    expect(precio().value).toBe("2.400");
    await salir(actual());
    expect(precio().value).toBe("2.500");
  });
  it("Enviar con Enter dentro del campo, sin haber salido de él, simula con el precio de trii ya escrito", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "3");
    await cambiar(actual(), "2.400");
    await enviar();
    expect(m.contenedor.querySelector("[data-aviso-precio]")).toBeNull();
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body))).toMatchObject({ precioLimite: "2.400", precioActual: "2.400" });
  });
  it("si cambia la sugerencia con el aviso abierto (p. ej. llega un precio nuevo de Yahoo), el aviso se cierra", async () => {
    await m.pintar(createElement(Simulador, { especies: TODAS }));
    await cambiar(control<HTMLInputElement>("sim-cantidad"), "10");
    await cambiar(precio(), "99.999");
    await enviar();
    expect(m.contenedor.querySelector("[data-aviso-precio]")).not.toBeNull();
    await m.pintar(createElement(Simulador, { especies: [{ ...A, yahoo: { precio: "2.400", rotulo: "Yahoo, 14:40; escriba el de trii si lo tiene", hora: "14:40", viejo: false } }] }));
    expect(m.contenedor.querySelector("[data-aviso-precio]")).toBeNull();
    expect(precio().value).toBe("99.999");
  });
});
