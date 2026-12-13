// @vitest-environment jsdom
// El formulario de /edicion/decretos en el navegador (D1, R7): los textos exactos del mockup aprobado, cada control con su
// etiqueta y su aria-label («Valor por acción, cuota 1»), agregar y quitar cuotas (hasta 12; una guardada no se quita), el envío
// de lo escrito a POST /api/decretos con la versión de partida de cada cuota, UN solo pedido aunque se haga doble clic, el
// resumen de errores que toma el foco y marca cada campo, el conflicto de otra pestaña y el aviso «Guardada». Datos inventados.
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ir = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));

import { FormularioDecreto } from "@/app/edicion/decretos/FormularioDecreto";
import { TEXTOS_DECRETOS as T } from "@/app/edicion/decretos/textos-decretos";
import type { DatosEdicionDecretos } from "@/app/edicion/decretos/tipos-decretos";
import { MENSAJES } from "@/app/edicion/textos";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { DATOS, GUARDADO, GUARDADO_USD, VACIO } from "./fixtures-decretos";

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

const pintar = (cambios: Partial<DatosEdicionDecretos> = {}) => m.pintar(createElement(FormularioDecreto, { datos: { ...DATOS, ...cambios } }));
const control = <E extends HTMLElement>(id: string) => m.contenedor.querySelector<E>(`#${id}`)!;
const porEtiqueta = <E extends HTMLElement>(aria: string) => m.contenedor.querySelector<E>(`[aria-label="${aria}"]`)!;
const botones = () => [...m.contenedor.querySelectorAll("button")];
const boton = (nombre: string) => botones().find((b) => texto(b) === nombre) as HTMLButtonElement | undefined;
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
async function escribir(el: HTMLInputElement | HTMLTextAreaElement, valor: string): Promise<void> {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function elegir(el: HTMLSelectElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
const clic = (b: HTMLElement | undefined) => act(async () => { b!.click(); });

/** Llena el decreto de una cuota con valores inventados. */
async function llenar(): Promise<void> {
  await elegir(control<HTMLSelectElement>("decreto-especie"), "FICTICIAB");
  await escribir(control<HTMLInputElement>("decreto-fecha-anuncio"), "2027-01-12");
  await escribir(control<HTMLInputElement>("decreto-referencia"), "sfc:ficticio-000002");
  await escribir(control<HTMLTextAreaElement>("decreto-nota"), "  una nota  ");
  await escribir(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 1"), "$ 44");
  await escribir(porEtiqueta<HTMLInputElement>("Fecha ex, cuota 1"), "2027-03-15");
  await escribir(porEtiqueta<HTMLInputElement>("Fecha de pago, cuota 1"), "2027-03-29");
}

describe("FormularioDecreto · lo que se ve (mockup aprobado)", () => {
  it("el encabezado, el formulario con nombre y cada campo con su etiqueta", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector(".eyebrow"))).toBe(T.EYEBROW);
    expect(texto(m.contenedor.querySelector("h2"))).toBe("Registrar un decreto de dividendo");
    expect(m.contenedor.querySelector("form")?.getAttribute("aria-label")).toBe("Formulario de decreto");
    const etiquetas = [...m.contenedor.querySelectorAll(".decretos-datos label")].map((l) => [texto(l), l.getAttribute("for")]);
    expect(etiquetas).toEqual([
      ["Especie", "decreto-especie"], ["Tipo", "decreto-tipo"], ["Fecha de anuncio", "decreto-fecha-anuncio"], ["Moneda", "decreto-moneda"],
      ["Referencia oficial", "decreto-referencia"], ["Nota", "decreto-nota"],
    ]);
    expect(m.contenedor.textContent).not.toContain("Propuesta, no construida");
  });

  it("especie: las acciones registradas; tipo: ordinario o extraordinario; moneda: COP o USD; la fecha es un calendario", async () => {
    await pintar();
    const opciones = (id: string) => [...control<HTMLSelectElement>(id).options].map((o) => [o.value, texto(o)]);
    expect(opciones("decreto-especie")).toEqual([["", "Elija la especie"], ["FICTICIAA", "FICTICIAA"], ["FICTICIAB", "FICTICIAB"], ["FICTICIAC", "FICTICIAC"]]);
    expect(opciones("decreto-tipo")).toEqual([["ORDINARIO", "Ordinario"], ["EXTRAORDINARIO", "Extraordinario"]]);
    expect(opciones("decreto-moneda")).toEqual([["COP", "COP"], ["USD", "USD"]]);
    expect(control<HTMLInputElement>("decreto-fecha-anuncio").type).toBe("date");
    expect(control<HTMLInputElement>("decreto-referencia").placeholder).toBe("https://… o sfc:radicado");
    expect(control<HTMLTextAreaElement>("decreto-nota").rows).toBe(2);
  });

  it("las cuotas: título, región con nombre, encabezados (el de acciones, solo para el lector de pantalla) y controles con su aria-label", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector("h3"))).toBe("Cuotas");
    const region = m.contenedor.querySelector('[role="region"]')!;
    expect(region.getAttribute("aria-label")).toBe("Cuotas del decreto");
    expect(region.getAttribute("tabindex")).toBe("0");
    expect([...region.querySelectorAll("thead th")].map((th) => texto(th))).toEqual(["Cuota", "Valor por acción", "Fecha ex", "Fecha de pago", "Acción"]);
    expect(region.querySelector("th .sr")).not.toBeNull();
    for (const nombre of ["Valor por acción, cuota 1", "Fecha ex, cuota 1", "Fecha de pago, cuota 1"]) expect(porEtiqueta(nombre), nombre).not.toBeNull();
    expect(porEtiqueta<HTMLInputElement>("Fecha ex, cuota 1").type).toBe("date");
    expect(region.querySelector("tbody th")?.textContent).toBe("1");
  });

  it("los botones y las dos notas: «Hasta 12 cuotas por decreto.» y que nada se sobrescribe", async () => {
    await pintar();
    expect(botones().map((b) => texto(b))).toEqual(["Quitar", "Agregar cuota", "Guardar como versión nueva"]);
    expect(boton("Guardar como versión nueva")?.className).toContain("principal");
    expect(texto(m.contenedor)).toContain("Hasta 12 cuotas por decreto.");
    expect(texto(m.contenedor.querySelector(".cuadro"))).toBe("Nada se sobrescribe: guardar crea la versión siguiente y retira la anterior.");
  });
});

describe("FormularioDecreto · cuotas", () => {
  it("agregar suma la siguiente (2, 3…) con sus controles; llegado a 12, «Agregar cuota» se desactiva", async () => {
    await pintar();
    await clic(boton("Agregar cuota"));
    expect(porEtiqueta("Valor por acción, cuota 2")).not.toBeNull();
    for (let i = 3; i <= 12; i += 1) await clic(boton("Agregar cuota"));
    expect(m.contenedor.querySelectorAll("tbody tr")).toHaveLength(12);
    expect(boton("Agregar cuota")?.disabled).toBe(true);
    expect(porEtiqueta("Fecha de pago, cuota 12")).not.toBeNull();
  });

  it("quitar saca solo esa cuota y conserva lo escrito en las demás (clave estable, no el índice)", async () => {
    await pintar();
    await clic(boton("Agregar cuota"));
    await escribir(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 1"), "10");
    await escribir(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 2"), "20");
    await clic(botones().filter((b) => texto(b) === "Quitar")[0]);
    expect(m.contenedor.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 2").value).toBe("20");
    expect(porEtiqueta("Valor por acción, cuota 1")).toBeNull();
  });

  it("no se quita la única cuota que queda", async () => {
    await pintar();
    expect(boton("Quitar")?.disabled).toBe(true);
  });

  it("un decreto guardado: sus cuotas vienen escritas, no se quitan (se anulan) y especie, tipo y anuncio no se cambian", async () => {
    await pintar({ formulario: GUARDADO });
    expect(control<HTMLSelectElement>("decreto-especie").value).toBe("FICTICIAA");
    expect(control<HTMLSelectElement>("decreto-especie").disabled).toBe(true);
    expect(control<HTMLSelectElement>("decreto-tipo").disabled).toBe(true);
    expect(control<HTMLInputElement>("decreto-fecha-anuncio").disabled).toBe(true);
    expect(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 2").value).toBe("1.234,5");
    for (const q of botones().filter((b) => texto(b) === "Quitar")) {
      expect(q.disabled).toBe(true);
      expect(q.title).toBe(T.QUITAR_GUARDADA);
    }
    // La cuota anulada (la 3) no se pinta y su número no se reutiliza: la siguiente es la 4.
    await clic(boton("Agregar cuota"));
    expect(porEtiqueta("Valor por acción, cuota 3")).toBeNull();
    expect(porEtiqueta("Valor por acción, cuota 4")).not.toBeNull();
  });
});

describe("FormularioDecreto · envío", () => {
  it("envía lo escrito a /api/decretos: el valor como lo escribió el dueño, la nota recortada, versionBase 0 en lo nuevo; con 201 recarga con «guardada»", async () => {
    await pintar();
    await llenar();
    await clic(boton("Guardar como versión nueva"));
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe("/api/decretos");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      especie: "FICTICIAB", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000002", nota: "una nota",
      cuotas: [{ cuota: 1, valorPorAccion: "$ 44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null }],
    });
    await responder({ estado: "APLICADO", conteos: {} }, 201);
    expect(ir).toHaveBeenCalledWith("/edicion/decretos?guardada=1");
  });

  it("un decreto guardado envía la versión de partida de cada cuota", async () => {
    await pintar({ formulario: GUARDADO });
    await escribir(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 1"), "45");
    await clic(boton("Guardar como versión nueva"));
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { cuotas: { cuota: number; versionBase: number; valorPorAccion: string }[]; nota: string };
    expect(cuerpo.cuotas.map((c) => [c.cuota, c.versionBase, c.valorPorAccion])).toEqual([[1, 2, "45"], [2, 1, "1.234,5"]]);
    expect(cuerpo.nota).toBe("primera nota");
  });

  it("con 200 SIN_CAMBIOS recarga diciendo que no cambió nada", async () => {
    await pintar();
    await llenar();
    await clic(boton("Guardar como versión nueva"));
    await responder({ estado: "SIN_CAMBIOS", conteos: {} }, 200);
    expect(ir).toHaveBeenCalledWith("/edicion/decretos?guardada=sin-cambios");
  });

  it("un doble clic manda UN solo pedido", async () => {
    await pintar();
    await llenar();
    await act(async () => { boton("Guardar como versión nueva")!.click(); boton("Guardar como versión nueva")!.click(); });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it("sin elegir la especie no envía nada: lo dice en el resumen, que toma el foco, y marca el campo", async () => {
    await pintar();
    await clic(boton("Guardar como versión nueva"));
    expect(fetchFalso).not.toHaveBeenCalled();
    const resumen = m.contenedor.querySelector<HTMLElement>(".edicion-resumen")!;
    expect(document.activeElement).toBe(resumen);
    expect(texto(resumen)).toContain(MENSAJES["ESPECIE_SIN_ELEGIR"]!);
    expect(control("decreto-especie").getAttribute("aria-invalid")).toBe("true");
    expect(resumen.querySelector("a")?.getAttribute("href")).toBe("#decreto-especie");
  });

  it("422: cada campo señalado queda marcado, con su mensaje (sin el valor) y enlazado desde el resumen que toma el foco", async () => {
    await pintar();
    await llenar();
    await clic(boton("Guardar como versión nueva"));
    await responder({ error: "Revise los datos marcados.", codigo: "DATOS_INVALIDOS", campos: [{ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" }, { campo: "cuota1.fechaEx", codigo: "FECHAS_INCOHERENTES" }] }, 422);
    const resumen = m.contenedor.querySelector<HTMLElement>(".edicion-resumen")!;
    expect(document.activeElement).toBe(resumen);
    expect([...resumen.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["#decreto-referencia", "#decreto-cuota-1-ex"]);
    expect(texto(resumen)).toContain(MENSAJES["REFERENCIA_NO_OFICIAL"]!);
    expect(control("decreto-referencia").getAttribute("aria-invalid")).toBe("true");
    expect(control("decreto-cuota-1-ex").getAttribute("aria-invalid")).toBe("true");
    expect(control("decreto-referencia").getAttribute("aria-describedby")).toContain("decreto-referencia-error");
    expect(ir).not.toHaveBeenCalled();
  });

  it("409: dice que otra pestaña se adelantó y no navega; el botón vuelve a quedar disponible", async () => {
    await pintar({ formulario: GUARDADO });
    await clic(boton("Guardar como versión nueva"));
    await responder({ error: "x", codigo: "CONFLICTO_CONCURRENTE", campos: [] }, 409);
    expect(texto(m.contenedor.querySelector(".edicion-resumen"))).toBe(MENSAJES["CONFLICTO_CONCURRENTE"]!);
    expect(ir).not.toHaveBeenCalled();
    await clic(boton("Guardar como versión nueva"));
    expect(fetchFalso).toHaveBeenCalledTimes(2);
  });

  it("«Guardada» (role=status) cuando la página vuelve de guardar; sin eso, la región de estado va vacía", async () => {
    await pintar({ guardada: "GUARDADA" });
    expect(texto(m.contenedor.querySelector('[role="status"].decretos-guardada'))).toBe("Guardada");
    m.desmontar();
    m = montar();
    await pintar({ guardada: "SIN_CAMBIOS" });
    expect(texto(m.contenedor.querySelector('[role="status"].decretos-guardada'))).toBe(T.SIN_CAMBIOS);
    m.desmontar();
    m = montar();
    await pintar();
    expect(texto(m.contenedor.querySelector('[role="status"].decretos-guardada'))).toBe("");
  });

  it("la referencia y la nota son texto: no se vuelven enlace ni HTML", async () => {
    await pintar({ formulario: { ...VACIO, referencia: "https://www.superfinanciera.gov.co/ficticio", nota: "<b>nota</b>" } });
    expect(control<HTMLInputElement>("decreto-referencia").value).toBe("https://www.superfinanciera.gov.co/ficticio");
    expect(control<HTMLTextAreaElement>("decreto-nota").value).toBe("<b>nota</b>");
    expect(m.contenedor.querySelector("a")).toBeNull();
    expect(m.contenedor.querySelector("b")).toBeNull();
  });
});

describe("FormularioDecreto · accesibilidad", () => {
  it("cada «Quitar» dice de qué cuota es (aria-label «Quitar cuota N»); el motivo de uno desactivado queda en aria-describedby", async () => {
    await pintar({ formulario: GUARDADO });
    const quitar = botones().filter((b) => texto(b) === "Quitar");
    expect(quitar.map((b) => b.getAttribute("aria-label"))).toEqual(["Quitar cuota 1", "Quitar cuota 2"]);
    for (const q of quitar) {
      const motivo = m.contenedor.querySelector(`#${q.getAttribute("aria-describedby")}`);
      expect(texto(motivo)).toBe(T.QUITAR_GUARDADA);
    }
    m.desmontar();
    m = montar();
    await pintar();
    const unica = boton("Quitar")!;
    expect(unica.getAttribute("aria-label")).toBe("Quitar cuota 1");
    expect(texto(m.contenedor.querySelector(`#${unica.getAttribute("aria-describedby")}`))).toBe(T.QUITAR_UNICA);
    await clic(boton("Agregar cuota"));
    expect(boton("Quitar")!.hasAttribute("aria-describedby")).toBe(false);
  });

  it("el foco no se pierde: «Agregar cuota» lo lleva al valor de la cuota nueva; «Quitar» al de la cuota vecina", async () => {
    await pintar();
    await clic(boton("Agregar cuota"));
    expect(document.activeElement).toBe(porEtiqueta("Valor por acción, cuota 2"));
    await clic(boton("Agregar cuota"));
    await clic(m.contenedor.querySelector<HTMLElement>('[aria-label="Quitar cuota 2"]')!);
    expect(document.activeElement).toBe(porEtiqueta("Valor por acción, cuota 3"));
    await clic(m.contenedor.querySelector<HTMLElement>('[aria-label="Quitar cuota 3"]')!);
    expect(document.activeElement).toBe(porEtiqueta("Valor por acción, cuota 1"));
  });

  it("la región «Guardada» nace vacía en el servidor y se llena al hidratar (así el lector de pantalla la anuncia)", async () => {
    const html = renderToStaticMarkup(createElement(FormularioDecreto, { datos: { ...DATOS, guardada: "GUARDADA" } }));
    const raiz = document.createElement("div");
    raiz.innerHTML = html;
    expect(texto(raiz.querySelector('[role="status"].decretos-guardada'))).toBe("");
    await pintar({ guardada: "GUARDADA" });
    expect(texto(m.contenedor.querySelector('[role="status"].decretos-guardada'))).toBe("Guardada");
  });

  it("la tabla de cuotas tiene título (caption), encabezados de columna con scope y el número de cuota como encabezado de fila", async () => {
    await pintar({ formulario: GUARDADO });
    const tabla = m.contenedor.querySelector('[aria-label="Cuotas del decreto"] table')!;
    expect(texto(tabla.querySelector("caption"))).toBe("Cuotas del decreto");
    expect([...tabla.querySelectorAll("thead th")].map((th) => th.getAttribute("scope"))).toEqual(Array(5).fill("col"));
    expect([...tabla.querySelectorAll("tbody th")].map((th) => [th.getAttribute("scope"), texto(th)])).toEqual([["row", "1"], ["row", "2"]]);
  });
});

describe("FormularioDecreto · moneda USD (DIV-USD)", () => {
  it("por omisión es COP y no se dice nada de dólares; al elegir USD aparece la nota de que se guarda y se muestra sin convertir", async () => {
    await pintar();
    expect(control<HTMLSelectElement>("decreto-moneda").value).toBe("COP");
    expect(texto(m.contenedor)).not.toContain("no se convierte");
    await elegir(control<HTMLSelectElement>("decreto-moneda"), "USD");
    expect(texto(m.contenedor.querySelector("#decreto-moneda-ayuda"))).toBe(T.NOTA_USD);
    expect(T.NOTA_USD).toContain("en USD, no se convierte");
    expect(T.NOTA_USD).toContain("6 decimales");
  });

  it("la nota de USD es la ayuda del campo de moneda: el lector de pantalla la lee con el control (aria-describedby); en COP el control no apunta a nada", async () => {
    await pintar();
    const moneda = control<HTMLSelectElement>("decreto-moneda");
    expect(moneda.getAttribute("aria-describedby")).toBeNull();
    expect(m.contenedor.querySelector("#decreto-moneda-ayuda")).toBeNull();
    await elegir(moneda, "USD");
    expect(moneda.getAttribute("aria-describedby")).toBe("decreto-moneda-ayuda");
    expect(m.contenedor.querySelector("#decreto-moneda-ayuda")!.parentElement).toBe(moneda.parentElement);
  });

  it("con un error de moneda, el control apunta a la nota y al error (la nota primero)", async () => {
    await pintar({ formulario: GUARDADO_USD });
    await clic(boton("Guardar como versión nueva"));
    await responder({ error: "Revise los datos marcados.", codigo: "DATOS_INVALIDOS", campos: [{ campo: "moneda", codigo: "MONEDA_NO_ADMITIDA" }] }, 422);
    expect(control<HTMLSelectElement>("decreto-moneda").getAttribute("aria-describedby")).toBe("decreto-moneda-ayuda decreto-moneda-error");
  });

  it("un valor que no es una moneda del decreto (ni COP ni USD) no entra al estado: se queda la moneda anterior y se envía esa", async () => {
    await pintar();
    await llenar();
    const moneda = control<HTMLSelectElement>("decreto-moneda");
    await elegir(moneda, "USD");
    await elegir(moneda, "EUR");
    expect(moneda.value).toBe("USD");
    await clic(boton("Guardar como versión nueva"));
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body)).moneda).toBe("USD");
  });

  it("la moneda de un decreto ya guardado SÍ se puede cambiar (decisión DIV-USD): el control está habilitado y se envía la nueva con la versión de partida, que el servidor guarda como versión nueva", async () => {
    await pintar({ formulario: GUARDADO });
    const moneda = control<HTMLSelectElement>("decreto-moneda");
    expect(moneda.disabled).toBe(false);
    expect(control<HTMLSelectElement>("decreto-tipo").disabled).toBe(true);
    await elegir(moneda, "USD");
    await clic(boton("Guardar como versión nueva"));
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { moneda: string; cuotas: { versionBase: number }[] };
    expect([cuerpo.moneda, cuerpo.cuotas.map((c) => c.versionBase)]).toEqual(["USD", [2, 1]]);
  });

  it("envía moneda USD con el valor tal como se escribió (hasta 6 decimales), sin convertirlo", async () => {
    await pintar();
    await llenar();
    await elegir(control<HTMLSelectElement>("decreto-moneda"), "USD");
    await escribir(porEtiqueta<HTMLInputElement>("Valor por acción, cuota 1"), "0,123456");
    await clic(boton("Guardar como versión nueva"));
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { moneda: string; cuotas: { valorPorAccion: string }[] };
    expect([cuerpo.moneda, cuerpo.cuotas[0]!.valorPorAccion]).toEqual(["USD", "0,123456"]);
  });

  it("un decreto guardado en USD se abre con USD elegido y lo manda de vuelta", async () => {
    await pintar({ formulario: GUARDADO_USD });
    expect(control<HTMLSelectElement>("decreto-moneda").value).toBe("USD");
    await clic(boton("Guardar como versión nueva"));
    expect(JSON.parse(String(fetchFalso.mock.calls[0]![1].body)).moneda).toBe("USD");
  });

  it("un error de moneda del servidor marca el campo de moneda", async () => {
    await pintar();
    await llenar();
    await clic(boton("Guardar como versión nueva"));
    await responder({ error: "Revise los datos marcados.", codigo: "DATOS_INVALIDOS", campos: [{ campo: "moneda", codigo: "MONEDA_NO_ADMITIDA" }] }, 422);
    expect(control<HTMLSelectElement>("decreto-moneda").getAttribute("aria-invalid")).toBe("true");
  });
});
