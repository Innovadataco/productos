// @vitest-environment jsdom
// «Mi plan» (R4) en el navegador: cada especie es un formulario que NO envía nada hasta el clic en «Guardar esta especie».
// Escribir, elegir o enfocar no llama a fetch; el clic envía EXACTAMENTE lo que espera la ruta (con la última versión que vio);
// un segundo clic mientras va el primero se ignora; «por definir» no se envía; con 201 va a /mi-plan?guardada=N; con error, el
// resumen toma el foco. Con una versión programada, guardar queda deshabilitado. Datos inventados.
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const ir = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));

import { EspecieFormulario } from "@/app/mi-plan/EspecieFormulario";
import { GeneralesFormulario } from "@/app/mi-plan/GeneralesFormulario";
import { MENSAJES } from "@/app/edicion/textos";
import { montar, texto, type Montaje } from "../graficas/dom";
import { DATOS, especie } from "./ficticio";

let m: Montaje;
let respuestas: ((r: Response) => void)[];
const fetchFalso = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>((r) => respuestas.push(r)));

beforeEach(() => {
  respuestas = [];
  fetchFalso.mockClear();
  ir.mockClear();
  vi.stubGlobal("fetch", fetchFalso);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
});

const pintar = (e = DATOS.especies[0]!, bloqueada = false) => m.pintar(createElement(EspecieFormulario, { versionBase: 7, hoy: "2027-06-09", bloqueada, especie: e }));
const control = (etiqueta: string) => {
  const label = [...m.contenedor.querySelectorAll("label")].find((l) => texto(l) === etiqueta);
  if (!label) throw new Error(`sin etiqueta «${etiqueta}»`);
  return document.getElementById(label.htmlFor) as HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement;
};
const hay = (etiqueta: string) => [...m.contenedor.querySelectorAll("label")].some((l) => texto(l) === etiqueta);
const boton = (t: string) => [...m.contenedor.querySelectorAll("button")].find((b) => texto(b) === t) as HTMLButtonElement;
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
async function escribir(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, valor: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const clic = (b: HTMLElement) => act(async () => { b.click(); });
const guardar = () => clic(boton("Guardar esta especie"));
const cuerpoEnviado = () => JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as Record<string, unknown>;
const resumen = () => m.contenedor.querySelector<HTMLElement>(".edicion-resumen")!;

describe("EspecieFormulario · lo que muestra", () => {
  it("precarga la fila con palabras del dueño: Comprar, Vender, el solo-si con el rótulo del precio de su orden, hasta y nota", async () => {
    await pintar();
    expect(control("Comprar").value).toBe("NO");
    expect(control("Vender").value).toBe("SOLO_SI");
    expect(control("Condición para vender").value).toBe("PRECIO");
    expect(control("El precio de su orden es").value).toBe("BAJO");
    expect(control("Nivel ($)").value).toBe("1.250");
    expect(control("Cantidad a vender").value).toBe("NUMERO");
    expect(control("Cuántas acciones").value).toBe("300");
    expect(control("Hasta (ese día incluido)").value).toBe("2027-09-30");
    expect(control("Nota corta").value).toBe("revisar en junio");
    expect(texto(m.contenedor.querySelector(".mi-plan-resumen"))).toBe("Comprar: No · Vender: solo si el precio de su orden es menor o igual que $ 1.250 (300 acciones) · hasta el 30-sep-2027");
  });
  it("el rótulo sigue lo que se elige: «mayor o igual que» con SOBRE y nunca «cierra»", async () => {
    await pintar();
    await escribir(control("El precio de su orden es"), "SOBRE");
    expect(texto(m.contenedor.querySelector(".mi-plan-resumen"))).toContain("si el precio de su orden es mayor o igual que $ 1.250");
    expect([...control("El precio de su orden es").options].map((o) => o.text)).toEqual(["menor o igual que", "mayor o igual que"]);
    expect(m.contenedor.textContent!.toLowerCase()).not.toMatch(/cierra|cierre/);
  });
  it("«La mitad» es una nota: la cantidad ofrece solo «Todas» o «Un número»", async () => {
    await pintar();
    expect([...control("Cantidad a vender").options].map((o) => [o.value, o.text])).toEqual([["TODAS", "Todas"], ["NUMERO", "Un número"]]);
    expect(m.contenedor.textContent).toContain("«La mitad» no se calcula: si quiere vender la mitad, escríbalo en la nota.");
  });
  it("una condición de texto avisa que no tiene efecto y que, para el veredicto, vender está permitido", async () => {
    await pintar(especie("esp-d", "FICTD", { vender: "SOLO_SI", cuando: "TEXTO", texto: "lo decide el comité" }));
    expect(m.contenedor.textContent).toContain("Nota sin efecto: el sistema no puede comprobar «solo si lo decide el comité». Para el veredicto, vender está permitido.");
    expect(hay("Nivel ($)")).toBe(false);
  });
  it("lo «por definir» se ve y avisa; una propuesta lo dice", async () => {
    await pintar(DATOS.especies[1]);
    expect(control("Comprar").value).toBe("");
    expect(m.contenedor.textContent).toContain("Por definir");
    expect(m.contenedor.textContent).toContain("Propuesta leída de su plan");
    expect(m.contenedor.textContent).toContain("El plazo de su regla era un texto");
  });
  it("el plegado explica cómo lo lee el sistema (precio de la orden, compra a ese precio y fecha incluida)", async () => {
    await pintar();
    const t = texto(m.contenedor.querySelector("details"));
    expect(t).toContain("Se cumple si el precio de su orden queda en $ X o por debajo.");
    expect(t).toContain("Con este nivel, una compra a $ X o menos también sale NO.");
    expect(t).toContain("No vender hasta el día elegido, ese día incluido.");
  });
  it("con SOBRE el plegado dice «o por encima» y no la compra a ese precio", async () => {
    await pintar();
    await escribir(control("El precio de su orden es"), "SOBRE");
    const t = texto(m.contenedor.querySelector("details"));
    expect(t).toContain("Se cumple si el precio de su orden queda en $ X o por encima.");
    expect(t).not.toContain("o por debajo");
    expect(t).not.toContain("una compra a $ X o menos");
  });
});

describe("EspecieFormulario · las reglas que la fila no muestra", () => {
  it("se listan con su texto (no solo un contador) y las que pueden chocar con un «No» se avisan", async () => {
    await pintar(especie("esp-h", "FICTH", {}, { conservadas: [{ texto: "Vender si el precio de su orden es mayor o igual que $ 1.200: 50 acciones.", choca: true }, { texto: "mínimo propio (ficticio)", choca: false }] }));
    const t = m.contenedor.textContent!;
    expect(t).toContain("Vender si el precio de su orden es mayor o igual que $ 1.200: 50 acciones.");
    expect(t).toContain("mínimo propio (ficticio)");
    expect(t).toContain("Con un «No» o un «solo si» en ese lado, esa regla se reemplaza al guardar");
  });
  it("el rechazo CONDICIONAL_FUERA_DE_FILA se explica y remite a la lista", async () => {
    await pintar(especie("esp-h", "FICTH", {}, { conservadas: [{ texto: "regla suelta (ficticia)", choca: true }] }));
    await guardar();
    await responder({ error: "x", codigo: "DATOS_INVALIDOS", campos: [{ campo: "filas[0]", codigo: "CONDICIONAL_FUERA_DE_FILA" }] }, 400);
    expect(texto(resumen())).toContain(MENSAJES.CONDICIONAL_FUERA_DE_FILA);
    expect(m.contenedor.textContent).toContain("regla suelta (ficticia)");
  });
});

describe("EspecieFormulario · M1 · una nota que pasa de 2.000 caracteres", () => {
  it("se muestra completa con un aviso visible y no se envía hasta que se acorte", async () => {
    const larga = "n".repeat(2345);
    await pintar(especie("esp-l", "FICTL", { nota: larga }, { origen: "PROPUESTA" }));
    expect(control("Nota corta").value).toBe(larga);
    expect(m.contenedor.textContent).toContain("La nota junta el texto de varias reglas y pasa de 2.000 caracteres (tiene 2.345). Nada se cortó: acórtela antes de guardar.");
    await guardar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(resumen())).toContain(MENSAJES.DEMASIADO_LARGO);
  });
});

const enter = (el: HTMLElement) => {
  const ev = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return ev;
};

describe("EspecieFormulario · B3 · Enter en un campo no guarda", () => {
  it("Enter en un input no envía (se bloquea el envío implícito); en el área de texto escribe y en el botón sí actúa", async () => {
    await pintar();
    for (const campo of ["Nivel ($)", "Cuántas acciones", "Hasta (ese día incluido)"]) expect(enter(control(campo)).defaultPrevented, campo).toBe(true);
    expect(enter(control("Nota corta")).defaultPrevented).toBe(false);
    expect(enter(boton("Guardar esta especie")).defaultPrevented).toBe(false);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("EspecieFormulario · B5 · el «Hasta» oculto no se envía", () => {
  it("sin un «No» ni un «solo si», hasta va vacío aunque quedara una fecha escrita", async () => {
    await pintar(especie("esp-h", "FICTH", { comprar: "NO", vender: "SI", hasta: "2027-09-30", nota: "x" }));
    await escribir(control("Comprar"), "SI");
    await guardar();
    expect((cuerpoEnviado().filas as { hasta: string }[])[0]!.hasta).toBe("");
  });
  it("con un «No» la fecha sí va", async () => {
    await pintar(especie("esp-h", "FICTH", { comprar: "NO", vender: "SI", hasta: "2027-09-30" }));
    await guardar();
    expect((cuerpoEnviado().filas as { hasta: string }[])[0]!.hasta).toBe("2027-09-30");
  });
});

describe("EspecieFormulario · B6 · el plan quedaría sin reglas", () => {
  it("una fila Sí · Sí sin nota explica con SIN_REGLAS que el sistema no frena nada, y deja de decirlo al elegir «No»", async () => {
    await pintar(especie("esp-s", "FICTS", {}, { otrasReglas: 4 }));
    expect(m.contenedor.textContent).toContain("El plan no tiene reglas de esta especie: el sistema no frena ninguna acción.");
    await escribir(control("Vender"), "NO");
    expect(m.contenedor.textContent).not.toContain("El plan no tiene reglas de esta especie");
  });
  it("si además el plan entero quedaría vacío, lo dice antes de enviar y no envía", async () => {
    await pintar(especie("esp-s", "FICTS", {}, { otrasReglas: 0 }));
    expect(m.contenedor.textContent).toContain("Con esto el plan entero quedaría sin ninguna regla");
    await guardar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(resumen())).toContain("Con esto el plan entero quedaría sin ninguna regla");
    await escribir(control("Nota corta"), "una nota");
    await guardar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe("EspecieFormulario · nada se envía sin el clic", () => {
  it("pintar, escribir, elegir y enfocar no llaman a fetch", async () => {
    await pintar();
    await escribir(control("Comprar"), "SI");
    await escribir(control("Nota corta"), "otra nota");
    await escribir(control("Vender"), "NO");
    await act(async () => { control("Hasta (ese día incluido)").focus(); control("Hasta (ese día incluido)").blur(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
  it("el clic envía lo que espera la ruta, con la versión que vio y sin enums", async () => {
    await pintar();
    await guardar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    expect(fetchFalso.mock.calls[0]![0]).toBe("/api/plan/mi-plan");
    expect(cuerpoEnviado()).toEqual({
      versionBase: 7,
      especie: "esp-a",
      filas: [{ comprar: "NO", vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "BAJO", nivel: "1.250", cantidad: "300" }, hasta: "2027-09-30", hastaPorDefinir: false, nota: "revisar en junio" }],
      generales: null,
    });
  });
  it("«Todas» manda la cantidad vacía; vender Sí no manda solo-si", async () => {
    await pintar();
    await escribir(control("Cantidad a vender"), "TODAS");
    await guardar();
    expect((cuerpoEnviado().filas as { soloSi: { cantidad: string } }[])[0]!.soloSi.cantidad).toBe("");
    fetchFalso.mockClear();
    await responder({ error: "x", codigo: "PLAN_CAMBIO", campos: [] }, 409);
    await escribir(control("Vender"), "SI");
    await guardar();
    expect((cuerpoEnviado().filas as { soloSi: unknown }[])[0]!.soloSi).toBeNull();
  });
  it("un segundo clic mientras va el primero se ignora; con 201 va a la versión guardada", async () => {
    await pintar();
    await guardar();
    await guardar();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    await responder({ version: 8 }, 201);
    expect(ir).toHaveBeenCalledWith("/mi-plan?guardada=8");
  });
  it("«por definir» no se envía: el resumen toma el foco y dice qué falta", async () => {
    await pintar(DATOS.especies[1]);
    await guardar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(resumen())).toContain(MENSAJES.FILA_POR_DEFINIR);
    expect(document.activeElement).toBe(resumen());
  });
  it("un número que falta no se envía como «todas»", async () => {
    await pintar();
    await escribir(control("Cuántas acciones"), "");
    await guardar();
    expect(fetchFalso).not.toHaveBeenCalled();
    expect(texto(resumen())).toContain(MENSAJES.CANTIDAD_NO_RECONOCIDA);
  });
  it("un error del servidor (otra versión entró en medio) se dice sin perder lo escrito", async () => {
    await pintar();
    await guardar();
    await responder({ error: "x", codigo: "PLAN_CAMBIO", campos: [] }, 409);
    expect(texto(resumen())).toContain(MENSAJES.PLAN_CAMBIO);
    expect(control("Nota corta").value).toBe("revisar en junio");
    expect(ir).not.toHaveBeenCalled();
  });
  it("con una versión programada, guardar queda deshabilitado y se explica", async () => {
    await pintar(DATOS.especies[0], true);
    expect(boton("Guardar esta especie").disabled).toBe(true);
    expect(m.contenedor.textContent).toContain(MENSAJES.PLAN_PROGRAMADO);
    await guardar();
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("GeneralesFormulario · B1 · el texto propio del mínimo se ve", () => {
  it("se muestra como nota, con aviso de que al guardar se reemplaza", async () => {
    await m.pintar(createElement(GeneralesFormulario, { versionBase: 7, bloqueada: false, generales: DATOS.generales, origen: "PROPUESTA", conservadas: [], textoMinimo: "no vender por menos de cien mil (ficticio)", otrasReglas: 3 }));
    expect(m.contenedor.textContent).toContain("Su regla del mínimo decía: «no vender por menos de cien mil (ficticio)».");
    expect(m.contenedor.textContent).toContain("Al guardar se reemplaza por el texto del sistema");
  });
});

describe("GeneralesFormulario · B3 · Enter no guarda", () => {
  it("Enter en el mínimo o en una excepción no envía", async () => {
    await m.pintar(createElement(GeneralesFormulario, { versionBase: 7, bloqueada: false, generales: DATOS.generales, origen: "GUARDADA", conservadas: [], textoMinimo: null, otrasReglas: 3 }));
    expect(enter(control("Mínimo por orden ($)")).defaultPrevented).toBe(true);
    expect(enter(control("Excepción 1")).defaultPrevented).toBe(true);
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("GeneralesFormulario", () => {
  const pintarG = (bloqueada = false) => m.pintar(createElement(GeneralesFormulario, { versionBase: 7, bloqueada, generales: DATOS.generales, origen: "GUARDADA", conservadas: [], textoMinimo: null, otrasReglas: 3 }));
  it("precarga el mínimo, las excepciones y «sin tope»; no envía hasta el clic", async () => {
    await pintarG();
    expect(control("Mínimo por orden ($)").value).toBe("100.000");
    expect(control("Excepción 1").value).toBe("una venta total");
    expect(control("Sin tope de peso por especie").checked).toBe(true);
    await escribir(control("Mínimo por orden ($)"), "120.000");
    expect(fetchFalso).not.toHaveBeenCalled();
  });
  it("agregar y quitar excepciones; el clic envía especie nula, sin filas y los generales", async () => {
    await pintarG();
    await clic(boton("Agregar una excepción"));
    await escribir(control("Excepción 2"), "con aviso del dueño");
    await clic(boton("Quitar la excepción 1"));
    await clic(boton("Guardar las reglas generales"));
    expect(cuerpoEnviado()).toEqual({ versionBase: 7, especie: null, filas: [], generales: { minimo: "100.000", excepciones: ["con aviso del dueño"], sinTopeDePeso: true } });
    await responder({ version: 9 }, 201);
    expect(ir).toHaveBeenCalledWith("/mi-plan?guardada=9");
  });
});
