// @vitest-environment jsdom
// El formulario del simulador de /operar, mínimo: cada campo con COMO MUCHO UNA línea de ayuda visible y corta; el resto de la ayuda, en un «?» plegado por campo
// (un botón con aria-expanded que muestra su texto); los campos opcionales (precio actual, punta) dentro de «Más datos». La accesibilidad se mantiene: la ayuda
// visible está en aria-describedby y, con el «?» abierto, también su texto; cada error va en su línea (sim-err-<campo>) ligada a su campo. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Simulador } from "@/app/operar/Simulador";
import { TEXTOS_SIMULADOR as T } from "@/app/operar/textos-simulador";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { prohibidasEn } from "../informe/lenguaje";

const ESPECIES = [{ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "1.237" }];
const CON_YAHOO = [{ ...ESPECIES[0]!, yahoo: { precio: "2.345,50", rotulo: "Yahoo, 10:42; escriba el de trii si lo tiene" } }];
const LARGO_MAXIMO_LINEA = 80;
const OPCIONALES = ["sim-precio-actual", "sim-punta-compra", "sim-punta-venta", "sim-punta-hora"];
const OBLIGATORIOS = ["sim-especie", "sim-lado", "sim-cantidad", "sim-precio", "sim-comisionista"];
const CAMPOS_CON_MAS = ["cantidad", "precio", "precio-actual", "punta"];

let m: Montaje;
let respuestas: ((r: Response) => void)[];
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((r) => respuestas.push(r)));
beforeEach(() => { respuestas = []; fetchFalso.mockClear(); vi.stubGlobal("fetch", fetchFalso); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
const todos = () => [...m.contenedor.querySelectorAll<HTMLElement>("form input, form select")];
const ids = (el: Element) => (el.getAttribute("aria-describedby") ?? "").split(" ").filter((x) => x !== "");
const porId = (id: string) => m.contenedor.querySelector<HTMLElement>(`[id="${id}"]`);
const boton = (campo: string) => m.contenedor.querySelector<HTMLButtonElement>(`button[data-mas-boton="${campo}"]`)!;
const masTexto = (campo: string) => m.contenedor.querySelector<HTMLElement>(`#sim-mas-${campo}`)!;
const pulsar = async (b: HTMLElement) => { await act(async () => { b.click(); }); };
const enviar = async () => { await act(async () => { m.contenedor.querySelector("form")!.requestSubmit(); }); };
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
/** Las líneas de ayuda VISIBLES de un campo: lo que cita su aria-describedby, sin lo oculto y sin las líneas de error. */
const ayudasVisibles = (c: Element) => ids(c).map(porId).filter((e): e is HTMLElement => e !== null && !e.hidden && !e.id.startsWith("sim-err-") && e.id !== "sim-errores");

describe("una línea de ayuda visible, corta, por campo", () => {
  it("cada campo tiene como máximo una línea de ayuda visible, de no más de 80 caracteres", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(todos().length).toBeGreaterThanOrEqual(9);
    for (const c of todos()) {
      const lineas = ayudasVisibles(c);
      expect(lineas.length, c.id).toBeLessThanOrEqual(1);
      for (const l of lineas) expect(texto(l).length, `${c.id}: ${texto(l)}`).toBeLessThanOrEqual(LARGO_MAXIMO_LINEA);
    }
  });

  it("con el precio de Yahoo, la línea visible del precio actual es su rótulo (no se suma otra)", async () => {
    await m.pintar(createElement(Simulador, { especies: CON_YAHOO }));
    const lineas = ayudasVisibles(control("sim-precio-actual"));
    expect(lineas.map((l) => l.id)).toEqual(["sim-yahoo"]);
  });

  it("los campos con ayuda corta la citan: el precio, el precio actual y la punta", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(ayudasVisibles(control("sim-precio")).map((l) => texto(l))).toEqual([T.AYUDA_PRECIO]);
    expect(ayudasVisibles(control("sim-precio-actual")).map((l) => texto(l))).toEqual([T.AYUDA_PRECIO_ACTUAL_CORTA]);
    for (const id of ["sim-punta-compra", "sim-punta-venta", "sim-punta-hora"]) expect(ayudasVisibles(control(id)).map((l) => texto(l)), id).toEqual([T.AYUDA_PUNTA_CORTA]);
  });

  it("los textos nuevos no aconsejan (candado de lenguaje)", () => {
    for (const t of [T.AYUDA_PRECIO, T.AYUDA_PRECIO_ACTUAL_CORTA, T.AYUDA_PUNTA_CORTA, T.AYUDA_NUMERO]) expect(prohibidasEn(t), t).toEqual([]);
  });
});

describe("el «?» plegado de cada campo", () => {
  it("cada campo con ayuda larga tiene su botón «?»: cerrado por omisión, con aria-expanded y aria-controls a su texto oculto", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    for (const campo of CAMPOS_CON_MAS) {
      const b = boton(campo);
      expect(b, campo).not.toBeNull();
      expect(b.type).toBe("button");
      expect(b.getAttribute("aria-expanded")).toBe("false");
      expect(b.getAttribute("aria-controls")).toBe(`sim-mas-${campo}`);
      expect(texto(b)).toContain("?");
      expect(texto(b)).toContain("Más ayuda");
      // El «?» visible va aria-hidden; lo que oye el lector es solo «Más ayuda: <campo>», sin un segundo «?» (el lector no lo dice dos veces ni se copia «??»).
      const [visible, oculto] = [...b.querySelectorAll<HTMLElement>("span")];
      expect(visible!.getAttribute("aria-hidden")).toBe("true");
      expect(visible!.textContent).toBe("?");
      expect(oculto!.classList.contains("sr")).toBe(true);
      expect(oculto!.getAttribute("aria-hidden")).toBeNull();
      expect(oculto!.textContent, campo).toMatch(/^Más ayuda: \S/);
      expect(oculto!.textContent, campo).not.toContain("?");
      expect(masTexto(campo).hidden).toBe(true);
    }
  });

  it("el ejemplo «Como en la ficha: 3.172 o 4.613,27.» no está visible por defecto y sí al abrir el «?»", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(T.AYUDA_NUMERO).toBe("Como en la ficha: 3.172 o 4.613,27.");
    const visibles = [...m.contenedor.querySelectorAll<HTMLElement>("p")].filter((p) => !p.hidden && texto(p).includes("Como en la ficha"));
    expect(visibles).toEqual([]);
    await pulsar(boton("cantidad"));
    expect(boton("cantidad").getAttribute("aria-expanded")).toBe("true");
    expect(masTexto("cantidad").hidden).toBe(false);
    expect(texto(masTexto("cantidad"))).toContain(T.AYUDA_NUMERO);
    await pulsar(boton("cantidad"));
    expect(masTexto("cantidad").hidden).toBe(true);
  });

  it("el «?» del precio actual y de la punta traen su ayuda completa de antes", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    for (const [campo, completo] of [["precio-actual", T.AYUDA_PRECIO_ACTUAL], ["punta", T.AYUDA_PUNTA]] as const) {
      await pulsar(boton(campo));
      expect(texto(masTexto(campo)), campo).toBe(completo);
    }
  });

  it("abrir un «?» no abre los demás, y su texto se suma al aria-describedby del campo solo mientras está abierto", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(ids(control("sim-precio"))).toEqual(["sim-ayuda-precio"]);
    await pulsar(boton("precio"));
    expect(ids(control("sim-precio"))).toEqual(["sim-ayuda-precio", "sim-mas-precio"]);
    expect(boton("cantidad").getAttribute("aria-expanded")).toBe("false");
    expect(ids(control("sim-cantidad")).includes("sim-mas-cantidad")).toBe(false);
    await pulsar(boton("precio"));
    expect(ids(control("sim-precio"))).toEqual(["sim-ayuda-precio"]);
  });

  it("la punta comparte su «?» con los tres campos: todos citan su texto al abrirlo", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await pulsar(boton("punta"));
    for (const id of ["sim-punta-compra", "sim-punta-venta", "sim-punta-hora"]) expect(ids(control(id)), id).toEqual(["sim-ayuda-punta", "sim-mas-punta"]);
  });

  it("todo id citado existe y es único", async () => {
    await m.pintar(createElement(Simulador, { especies: CON_YAHOO }));
    for (const campo of CAMPOS_CON_MAS) await pulsar(boton(campo));
    for (const c of todos()) for (const ref of ids(c)) expect(m.contenedor.querySelectorAll(`[id="${ref}"]`), `${c.id} → ${ref}`).toHaveLength(1);
  });
});

describe("los opcionales, bajo «Más datos»", () => {
  const plegado = () => m.contenedor.querySelector<HTMLDetailsElement>("details.op-sim-mas-datos")!;

  it("precio actual y la punta están dentro de «Más datos», cerrado; lo obligatorio, fuera", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    expect(m.contenedor.querySelectorAll("details.op-sim-mas-datos")).toHaveLength(1);
    expect(plegado().open).toBe(false);
    for (const id of OPCIONALES) expect(plegado().querySelector(`#${id}`), id).not.toBeNull();
    for (const id of OBLIGATORIOS) expect(plegado().querySelector(`#${id}`), id).toBeNull();
  });

  it("el «?» de cada opcional también va dentro del plegado", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    for (const campo of ["precio-actual", "punta"]) expect(plegado().contains(boton(campo)), campo).toBe(true);
  });

  it("un error en un opcional abre «Más datos» para que se vea su línea (sim-err-<campo>)", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ error: "x", campos: ["precioActual"] }, 400);
    expect(plegado().open).toBe(true);
    expect(ids(control("sim-precio-actual"))).toEqual(["sim-ayuda-precio-actual", "sim-err-precioActual"]);
    expect(plegado().ownerDocument.querySelector("#sim-err-precioActual")).not.toBeNull();
  });

  it("un error solo en un campo obligatorio deja «Más datos» como estaba", async () => {
    await m.pintar(createElement(Simulador, { especies: ESPECIES }));
    await enviar();
    await responder({ error: "x", campos: ["cantidad"] }, 400);
    expect(plegado().open).toBe(false);
    expect(ids(control("sim-cantidad"))).toEqual(["sim-err-cantidad"]);
  });
});
