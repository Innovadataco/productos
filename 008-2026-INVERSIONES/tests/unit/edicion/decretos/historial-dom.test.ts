// @vitest-environment jsdom
// El historial y la anulación de /edicion/decretos en el navegador (D1, R7): la tabla con los textos exactos del mockup, los
// chips Vigente / «Reemplazada el …» / Anulada, «Por», el enlace a editar un decreto vigente, y la anulación por cuota: el botón
// «Anular» desactivado sin nota, el pedido con los valores de la cuota vigente y su versión, un solo pedido por doble clic.
// Datos inventados.
import { readFileSync } from "node:fs";
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ir = vi.hoisted(() => vi.fn());
vi.mock("@/app/edicion/enviar", async (original) => ({ ...(await original<typeof import("@/app/edicion/enviar")>()), irA: ir }));

import { Historial } from "@/app/edicion/decretos/Historial";
import { TEXTOS_DECRETOS as T } from "@/app/edicion/decretos/textos-decretos";
import { MENSAJES } from "@/app/edicion/textos";
import { montar, texto, type Montaje } from "../../graficas/dom";
import { DATOS } from "./fixtures-decretos";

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

const pintar = (cambios: Partial<typeof DATOS> = {}) => m.pintar(createElement(Historial, { datos: { ...DATOS, ...cambios } }));
const filas = () => [...m.contenedor.querySelectorAll('[aria-label="Historial de versiones"] tbody tr')];
const celdas = (tr: Element) => [...tr.querySelectorAll("th, td")].map((c) => texto(c));
const anular = () => [...m.contenedor.querySelectorAll("button")].find((b) => texto(b) === "Anular") as HTMLButtonElement;
const notaAnular = () => m.contenedor.querySelector<HTMLTextAreaElement>("#decreto-nota-anulacion")!;
const cuotaAnular = () => m.contenedor.querySelector<HTMLSelectElement>("#decreto-cuota-anular")!;
const responder = async (cuerpo: unknown, estado: number) => {
  await act(async () => { respuestas.shift()!(new Response(JSON.stringify(cuerpo), { status: estado, headers: { "content-type": "application/json" } })); });
};
async function escribir(el: HTMLTextAreaElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function elegir(el: HTMLSelectElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, valor);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("Historial · la tabla", () => {
  it("título, región con nombre y los siete encabezados del mockup", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector("h3"))).toBe("Historial de versiones");
    const region = m.contenedor.querySelector('[role="region"]')!;
    expect(region.getAttribute("aria-label")).toBe("Historial de versiones");
    expect(region.getAttribute("tabindex")).toBe("0");
    expect([...region.querySelectorAll("thead th")].map((th) => texto(th))).toEqual(["Versión", "Estado", "Valor", "Fecha ex", "Registrada", "Por", "Nota"]);
  });

  it("cada versión: «FICTICIAA ord. 1 · v2», su chip, el valor, la fecha ex, cuándo se registró, «Por» y la nota (o «—»)", async () => {
    await pintar();
    expect(filas()).toHaveLength(3);
    expect(celdas(filas()[0]!).slice(0, 6)).toEqual(["FICTICIAA ord. 1 · v1", "Reemplazada el 20-ene-2027", "$ 40", "15-mar-2027", "12-ene-2027 09:10", "Dueño"]);
    expect(celdas(filas()[0]!)[6]).toBe("—");
    expect(celdas(filas()[1]!).slice(0, 2)).toEqual(["FICTICIAA ord. 1 · v2 Editar", "Vigente"]);
    expect(celdas(filas()[2]!)).toEqual(["FICTICIAB extra. 1 · v3", "Anulada", "$ 120", "2-mar-2027", "20-ene-2027 16:42", "—", "duplicado"]);
    expect(filas().map((tr) => tr.querySelector(".chip")?.className)).toEqual(["chip", "chip ok", "chip aviso"]);
  });

  it("solo la versión vigente ofrece «Editar»: enlaza a ?cargar= con el decreto, sin armar HTML con lo escrito", async () => {
    await pintar();
    const enlaces = [...m.contenedor.querySelectorAll("tbody a")];
    expect(enlaces).toHaveLength(1);
    expect(enlaces[0]!.getAttribute("href")).toBe(`/edicion/decretos?cargar=${encodeURIComponent("FICTICIAA|ORDINARIO|2027-01-12")}`);
    expect(texto(enlaces[0])).toBe("Editar");
  });

  it("DIV-USD · una versión en USD muestra «US$ 0,20» en la columna del valor", async () => {
    const v = { id: "hu", etiqueta: "FICTICIAA ord. 2 · v1", estado: "VIGENTE" as const, reemplazadaEl: null, valor: "US$ 0,20", fechaEx: "15-mar-2027", registrada: "12-ene-2027 09:10", por: "Dueño", nota: null, cargar: null };
    await pintar({ historial: [v] });
    expect(celdas(filas()[0]!)[2]).toBe("US$ 0,20");
  });

  it("la nota es texto: no se vuelve HTML ni enlace", async () => {
    await pintar({ historial: [{ ...DATOS.historial[2]!, nota: '<img src=x onerror="alert(1)"> https://x.invalid' }] });
    expect(m.contenedor.querySelector("tbody img")).toBeNull();
    expect(m.contenedor.querySelector("tbody a")).toBeNull();
    expect(texto(m.contenedor.querySelector("tbody"))).toContain('<img src=x onerror="alert(1)">');
  });

  it("sin versiones lo dice y no pinta la tabla; sin la nota vieja de «Por» (ya existe)", async () => {
    await pintar({ historial: [], anulables: [] });
    expect(texto(m.contenedor)).toContain(T.SIN_HISTORIAL);
    expect(m.contenedor.querySelector("table")).toBeNull();
    expect(m.contenedor.textContent).not.toContain('no existe hoy');
  });
});

describe("Historial · la tabla es accesible", () => {
  it("título (caption), encabezados de columna con scope y la versión como encabezado de fila", async () => {
    await pintar();
    const tabla = m.contenedor.querySelector('[aria-label="Historial de versiones"] table')!;
    expect(texto(tabla.querySelector("caption"))).toBe("Historial de versiones");
    expect([...tabla.querySelectorAll("thead th")].map((th) => th.getAttribute("scope"))).toEqual(Array(7).fill("col"));
    const filasTh = [...tabla.querySelectorAll("tbody th")];
    expect(filasTh).toHaveLength(3);
    for (const th of filasTh) expect(th.getAttribute("scope")).toBe("row");
    expect(texto(filasTh[0])).toBe("FICTICIAA ord. 1 · v1");
  });
});

describe("Historial · anular una cuota", () => {
  it("la nota (obligatoria) con su ejemplo, la cuota vigente a elegir y el botón «Anular», desactivado sin nota", async () => {
    await pintar();
    expect(texto(m.contenedor.querySelector('label[for="decreto-nota-anulacion"]'))).toBe("Nota de anulación (obligatoria)");
    expect(notaAnular().placeholder).toBe("Explique por qué anula este decreto");
    expect(notaAnular().rows).toBe(2);
    expect(texto(m.contenedor.querySelector('label[for="decreto-cuota-anular"]'))).toBe("Cuota vigente a anular");
    expect([...cuotaAnular().options].map((o) => [o.value, texto(o)])).toEqual([["", "Elija la cuota"], ["a1", "FICTICIAA ord. 1 · v2"]]);
    expect(anular().disabled).toBe(true);
    await elegir(cuotaAnular(), "a1");
    expect(anular().disabled).toBe(true);
    await escribir(notaAnular(), "   ");
    expect(anular().disabled).toBe(true);
    await escribir(notaAnular(), "registrada con la cuota equivocada");
    expect(anular().disabled).toBe(false);
  });

  it("envía la anulación con los valores de la cuota vigente, su versión y su propia nota; con 201 recarga con «guardada»", async () => {
    await pintar();
    await elegir(cuotaAnular(), "a1");
    await escribir(notaAnular(), "  registrada con la cuota equivocada ");
    await act(async () => { anular().click(); });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0]!;
    expect(url).toBe("/api/decretos");
    expect(JSON.parse(String(init.body))).toEqual({
      especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001", nota: null,
      cuotas: [{ cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 2, anulada: true, nota: "registrada con la cuota equivocada" }],
    });
    await responder({ estado: "APLICADO", conteos: {} }, 201);
    expect(ir).toHaveBeenCalledWith("/edicion/decretos?guardada=1");
  });

  it("DIV-USD · anular una cuota de un decreto en USD manda moneda USD (no la cambia a COP) y el valor tal cual", async () => {
    const usd = { id: "u1", etiqueta: "FICTICIAA ord. 1 · v1", decreto: { especie: "FICTICIAA", tipo: "ORDINARIO" as const, fechaAnuncio: "2027-01-12", moneda: "USD" as const, referencia: "sfc:ficticio-usd-1" }, cuota: { cuota: 1, valor: "0,2", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 1 } };
    await pintar({ anulables: [usd] });
    await elegir(cuotaAnular(), "u1");
    await escribir(notaAnular(), "duplicado");
    await act(async () => { anular().click(); });
    const cuerpo = JSON.parse(String(fetchFalso.mock.calls[0]![1].body)) as { moneda: string; cuotas: { valorPorAccion: string; anulada: boolean }[] };
    expect([cuerpo.moneda, cuerpo.cuotas[0]!.valorPorAccion, cuerpo.cuotas[0]!.anulada]).toEqual(["USD", "0,2", true]);
  });

  it("un doble clic manda UN solo pedido; con 409 lo dice y el botón vuelve a quedar disponible", async () => {
    await pintar();
    await elegir(cuotaAnular(), "a1");
    await escribir(notaAnular(), "duplicado");
    await act(async () => { anular().click(); anular().click(); });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    await responder({ error: "x", codigo: "CONFLICTO_CONCURRENTE", campos: [] }, 409);
    expect(texto(m.contenedor.querySelector(".edicion-resumen"))).toBe(MENSAJES["CONFLICTO_CONCURRENTE"]!);
    expect(anular().disabled).toBe(false);
  });

  it("sin cuotas vigentes lo dice y no hay botón", async () => {
    await pintar({ anulables: [] });
    expect(texto(m.contenedor)).toContain(T.SIN_ANULABLES);
    expect(anular()).toBeUndefined();
  });
});

// INV-SPEC-17 / D-042: el historial NO pinta la referencia oficial; lo único que parece un enlace ahí es «Editar» (una ruta propia).
describe("el historial nunca produce un enlace a una página externa (D-042)", () => {
  const conTexto = (nota: string) => DATOS.historial.map((h) => ({ ...h, nota }));

  it("aunque la nota de una versión sea un https de un emisor, de la SFC o de la BVC, sale como texto: ningún <a> externo", async () => {
    for (const nota of ["https://emisor-ficticio.test/ir/aviso", "https://www.bvc.com.co/ficticio/x", "https://www.superfinanciera.gov.co/ficticio/x", "<a href=\"https://emisor-ficticio.test/x\">x</a>"]) {
      await pintar({ historial: conTexto(nota) });
      const hrefs = [...m.contenedor.querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
      expect(hrefs.length, nota).toBeGreaterThan(0);
      for (const href of hrefs) expect(href.startsWith("/edicion/decretos?cargar="), `${nota} → ${href}`).toBe(true);
      expect(m.contenedor.querySelectorAll('a[target], a[href^="http"]'), nota).toHaveLength(0);
    }
  });

  it("el componente no importa nada de la referencia oficial (fuentes.ts, dominio-emisor): no tiene con qué pintar un enlace externo", () => {
    const fuente = readFileSync(`${process.cwd()}/src/app/edicion/decretos/Historial.tsx`, "utf8");
    expect(fuente).not.toMatch(/referenciaOficial|datos-oficiales\/fuentes|dominio-emisor|dominioEmisor/);
    expect(fuente).not.toMatch(/target=|rel=/);
  });
});
