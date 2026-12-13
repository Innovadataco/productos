// @vitest-environment jsdom
// «Mi plan» · «Se quita:» y especies de solo lectura, en el navegador. Cuando guardar (una especie o todo el plan) va a eliminar
// una condicional o una prohibición que existía, el diálogo de confirmación lo dice, una línea por regla («Se quita: …»); si no
// quita nada, guardar una especie sigue sin diálogo. Una especie de solo lectura no tiene «Guardar esta especie», remite al
// editor técnico y «Guardar todo» no la envía. El diálogo deja el fondo inerte y devuelve el foco por referencia. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const ir = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));

import { PlanEditable } from "@/app/mi-plan/PlanEditable";
import type { DatosMiPlan, EspecieMiPlan } from "@/app/mi-plan/tipos";
import { aSerie } from "@/plan/mi-plan/se-quita";
import { montar, texto, type Montaje } from "../graficas/dom";
import { DATOS, especie } from "./ficticio";
import { regla } from "../plan/mi-plan/base-falsa";

const TEXTO_COND = "Vender si el precio de su orden es mayor o igual que $ 1.200: 50 acciones (ficticia).";
const reglasA = [regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." }, "esp-a"), regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", cantidad: 50n, detalle: TEXTO_COND }, "esp-a")];
const FILA_A = { comprar: "SI", vender: "SOLO_SI", cuando: "PRECIO", sentido: "SOBRE", nivel: "1.200", cantidadModo: "NUMERO", cantidad: "50" } as const;
const A = especie("esp-a", "FICTA", FILA_A, { conReglas: true, reglas: reglasA.map(aSerie) });
const B = especie("esp-b", "FICTB", { comprar: "NO", vender: "SI" }, { reglas: [aSerie(regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." }, "esp-b"))] });
const RARA = especie("esp-r", "FICTR", { comprar: null, vender: "NO" }, {
  soloTecnico: true, conReglas: true, reglasTexto: ["Mi plan: no vender.", "No compro más este año (ficticia)"],
  reglas: [aSerie(regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." }, "esp-r")), aSerie(regla({ accion: "NO_COMPRAR", detalle: "No compro más este año (ficticia)" }, "esp-r"))],
});
const NOTA = regla({ accion: "NO_ACTUAR", detalle: "No tocar — ficticio" }, "esp-m");
const M = especie("esp-m", "FICTM", { comprar: "SI", vender: "SI" }, { conReglas: true, reglas: [aSerie(NOTA)] });
const datos = (especies: EspecieMiPlan[]): DatosMiPlan => ({ ...DATOS, especies });

let m: Montaje;
let respuestas: ((r: Response) => void)[];
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((r) => respuestas.push(r)));
beforeEach(() => { respuestas = []; fetchFalso.mockClear(); ir.mockClear(); vi.stubGlobal("fetch", fetchFalso); m = montar(); });
afterEach(() => { m.desmontar(); vi.unstubAllGlobals(); });

const pintar = (d: DatosMiPlan) => m.pintar(createElement(PlanEditable, { datos: d }));
const boton = (t: string, dentro: ParentNode = m.contenedor) => [...dentro.querySelectorAll("button")].find((b) => texto(b) === t) as HTMLButtonElement;
const formDe = (nemo: string) => [...m.contenedor.querySelectorAll("form.mi-plan-especie, section.mi-plan-especie")].find((f) => texto(f.querySelector("h3")) === nemo) as HTMLElement;
const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]');
const lineas = () => [...(dialogo()?.querySelectorAll("li") ?? [])].map((l) => texto(l));
const clic = (b: HTMLElement) => act(async () => { b.click(); });
async function elegir(nemo: string, etiqueta: string, valor: string) {
  const label = [...formDe(nemo).querySelectorAll("label")].find((l) => texto(l) === etiqueta)!;
  const el = document.getElementById(label.htmlFor) as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const cuerpo = () => JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { filas: { especie: string }[] };

describe("«Guardar esta especie» · el «Se quita»", () => {
  it("si guardar quita una condicional que existía, pide confirmación y dice «Se quita: <texto>»; Cancelar no envía", async () => {
    await pintar(datos([A, B]));
    await elegir("FICTA", "Vender", "NO");
    await clic(boton("Guardar esta especie", formDe("FICTA")));
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
    expect(lineas()).toEqual([`Se quita: ${TEXTO_COND}`]);
    await clic(boton("Cancelar"));
    expect(dialogo()).toBeNull();
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("confirmar envía UNA vez la especie", async () => {
    await pintar(datos([A, B]));
    await elegir("FICTA", "Vender", "NO");
    await clic(boton("Guardar esta especie", formDe("FICTA")));
    await clic(boton("Guardar y quitar", dialogo()!));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
  });

  it("si no quita nada, sigue sin diálogo y envía directo", async () => {
    await pintar(datos([A, B]));
    await clic(boton("Guardar esta especie", formDe("FICTB")));
    expect(dialogo()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("«Guardar todo» · el «Se quita»", () => {
  it("el diálogo lista, una línea por regla, lo que quitan las filas tal como están en pantalla", async () => {
    await pintar(datos([A, B]));
    await clic(boton("Guardar todo el plan"));
    expect(lineas()).toEqual([]); // sin cambios: nada se quita
    await clic(boton("Cancelar"));
    await elegir("FICTA", "Vender", "NO");
    await clic(boton("Guardar todo el plan"));
    expect(lineas()).toEqual([`Se quita: ${TEXTO_COND}`]);
  });
});

describe("una especie de solo lectura", () => {
  it("se ve con sus reglas tal cual, el aviso y el enlace al editor técnico, y sin «Guardar esta especie»", async () => {
    await pintar(datos([A, RARA]));
    const f = formDe("FICTR");
    expect(texto(f)).toContain("Esta acción tiene reglas que solo se editan en el editor técnico");
    expect(texto(f)).toContain("No compro más este año (ficticia)");
    expect(f.querySelector("a")?.getAttribute("href")).toBe("/edicion/plan");
    expect(f.querySelectorAll("select, input, textarea, button")).toHaveLength(0);
  });

  it("«Guardar todo» no la envía ni la valida (aunque esté «por definir») y guarda las demás", async () => {
    await pintar(datos([A, RARA, B]));
    await clic(boton("Guardar todo el plan"));
    expect(dialogo()).not.toBeNull();
    await clic(boton("Guardar el plan completo"));
    expect(cuerpo().filas.map((x) => x.especie)).toEqual(["esp-a", "esp-b"]);
  });
});

describe("el diálogo", () => {
  it("B2 · deja el resto de la página inerte mientras está abierto y la devuelve al cerrar", async () => {
    const fuera = document.createElement("button");
    fuera.textContent = "fuera";
    document.body.append(fuera);
    await pintar(datos([A, B]));
    await clic(boton("Guardar todo el plan"));
    expect(fuera.hasAttribute("inert")).toBe(true);
    expect(boton("Guardar esta especie", formDe("FICTB")).closest("[inert]")).not.toBeNull();
    expect(dialogo()!.closest("[inert]")).toBeNull();
    await clic(boton("Cancelar"));
    expect(fuera.hasAttribute("inert")).toBe(false);
    expect(m.contenedor.querySelector("[inert]")).toBeNull();
    fuera.remove();
  });

  it("B1 · el foco vuelve al botón que abrió el diálogo aunque el clic no lo haya enfocado (WebKit)", async () => {
    await pintar(datos([A, B]));
    const abre = boton("Guardar todo el plan");
    expect(document.activeElement).not.toBe(abre);
    await clic(abre);
    await clic(boton("Cancelar"));
    expect(document.activeElement).toBe(abre);
  });

  it("B3 · con un envío en curso, el botón no abre otro diálogo", async () => {
    await pintar(datos([A, B]));
    await clic(boton("Guardar todo el plan"));
    await clic(boton("Guardar el plan completo"));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    await clic(boton("Guardar todo el plan"));
    expect(dialogo()).toBeNull();
  });
});

describe("«Empieza a frenar»", () => {
  it("guardar una especie sin «Se quita» pero con un frenado nuevo abre el diálogo y dice el lado, bajo el «Se quita»", async () => {
    await pintar(datos([M, B]));
    await elegir("FICTM", "Vender", "NO");
    await clic(boton("Guardar esta especie", formDe("FICTM")));
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(lineas()).toEqual(["Empieza a frenar: FICTM · venta"]);
    await clic(boton("Cancelar"));
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it("confirmar envía UNA vez la especie", async () => {
    await pintar(datos([M, B]));
    await elegir("FICTM", "Vender", "NO");
    await clic(boton("Guardar esta especie", formDe("FICTM")));
    await clic(boton("Guardar y quitar", dialogo()!));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("sin frenado nuevo ni «Se quita», sigue sin diálogo", async () => {
    await pintar(datos([M, B]));
    await clic(boton("Guardar esta especie", formDe("FICTM")));
    expect(dialogo()).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("«Guardar todo»: una línea por lado, debajo de las «Se quita»", async () => {
    await pintar(datos([A, M, B]));
    await elegir("FICTA", "Vender", "NO");
    await elegir("FICTM", "Comprar", "NO");
    await elegir("FICTM", "Vender", "NO");
    await clic(boton("Guardar todo el plan"));
    expect(lineas()).toEqual([`Se quita: ${TEXTO_COND}`, "Empieza a frenar: FICTM · compra", "Empieza a frenar: FICTM · venta"]);
  });

  it("una especie de solo lectura no aparece", async () => {
    const T = especie("esp-t", "FICTT", { comprar: null, vender: "NO" }, { soloTecnico: true, conReglas: true, reglas: [aSerie(regla({ accion: "NO_ACTUAR", detalle: "No tocar — ficticio" }, "esp-t"))] });
    await pintar(datos([T, B]));
    await clic(boton("Guardar todo el plan"));
    expect(lineas()).toEqual([]);
  });
});
