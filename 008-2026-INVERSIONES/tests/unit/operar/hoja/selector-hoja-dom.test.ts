// @vitest-environment jsdom
// H10-REV MEDIO-1 · el selector de la hoja dice la verdad: si la hoja que se pinta es de una especie que no está en la lista (una sin cantidad,
// sin cierres o incompleta), el selector la trae como su opción ya elegida (no muestra la primera de la lista); y sin hoja (sin elegir, no
// encontrada o error) empieza en «Elija una acción», una opción vacía, deshabilitada y requerida, para que «Ver» no envíe nada vacío. Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HojaDeVida } from "@/app/operar/hoja/HojaDeVida";
import { armarVistaHoja, type EstadoHoja } from "@/app/operar/hoja/vista";
import { calculoDe, datosCompletos, ID, YAHOO } from "./apoyo-vista.ficticio";

const ID_B = "cm0000000000000000000id0b";
const ID_C = "cm0000000000000000000id0c";
const LISTA = [{ id: ID_B, nemotecnico: "FICTICIA-B", cantidad: "5" }, { id: ID_C, nemotecnico: "FICTICIA-C", cantidad: "7" }];
const CON_A = [{ id: ID, nemotecnico: "FICTICIA-A", cantidad: "60" }, ...LISTA];
const ID_CUID = "cm0000000000000000000id02";

function selector(estado: EstadoHoja, elegida: string | null, especies = LISTA): HTMLSelectElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado, especies, elegida }));
  return raiz.querySelector<HTMLSelectElement>("select[name=especie]")!;
}
const ok = (): EstadoHoja => {
  const datos = datosCompletos();
  return { tipo: "OK", vista: armarVistaHoja({ datos, yahoo: YAHOO, calculo: calculoDe(datos, YAHOO) }) };
};
const opciones = (s: HTMLSelectElement) => [...s.options].map((o) => ({ valor: o.value, texto: o.textContent, elegida: o.defaultSelected, apagada: o.disabled }));

describe("hoja de una especie que NO está en la lista", () => {
  it("el selector trae su opción, elegida, y no la primera de la lista", () => {
    const s = selector(ok(), ID);
    expect(opciones(s).filter((o) => o.elegida)).toEqual([{ valor: ID, texto: "FICTICIA-A", elegida: true, apagada: false }]);
    expect(s.value).toBe(ID);
    expect(opciones(s).map((o) => o.valor).sort()).toEqual([ID, ID_B, ID_C].sort());
  });

  it("no hay opción vacía ni requerida: hay hoja", () => {
    const s = selector(ok(), ID);
    expect(opciones(s).some((o) => o.valor === "")).toBe(false);
    expect(s.required).toBe(false);
  });

  it("la opción agregada no se duplica cuando la especie SÍ está en la lista", () => {
    const s = selector(ok(), ID, CON_A);
    expect(opciones(s).map((o) => o.valor)).toEqual([ID, ID_B, ID_C]);
    expect(s.value).toBe(ID);
  });

  it("la lista vacía no pinta selector (queda su aviso)", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = renderToStaticMarkup(createElement(HojaDeVida, { estado: ok(), especies: [], elegida: ID }));
    expect(raiz.querySelector("select")).toBeNull();
  });
});

describe("sin hoja: «Elija una acción» primero", () => {
  const SIN_HOJA: readonly (readonly [string, EstadoHoja, string | null])[] = [
    ["sin elegir", { tipo: "SIN_ELEGIR" }, null],
    ["especie no encontrada", { tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" }, "no-es-un-id"],
    ["error de carga de una especie que no está en la lista", { tipo: "ERROR", codigo: "LECTURA_FALLIDA" }, ID_CUID],
  ];
  it.each(SIN_HOJA)("%s: la primera opción es vacía, deshabilitada y la elegida; el campo es requerido", (_n, estado, elegida) => {
    const s = selector(estado, elegida);
    expect(opciones(s)[0]).toEqual({ valor: "", texto: "Elija una acción", elegida: true, apagada: true });
    expect(opciones(s).filter((o) => o.elegida)).toHaveLength(1);
    expect(s.value).toBe("");
    expect(s.required).toBe(true);
    expect(opciones(s).slice(1).map((o) => o.valor)).toEqual([ID_B, ID_C]);
  });

  it("un error de carga de una especie que SÍ está en la lista deja elegida esa, para reintentar", () => {
    const s = selector({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" }, ID_C);
    expect(opciones(s)[0]!.valor).toBe("");
    expect(s.value).toBe(ID_C);
    expect(s.required).toBe(true);
  });

  it("con la hoja puesta, ninguna opción apagada y ninguna vacía (el control negativo)", () => {
    expect(opciones(selector(ok(), ID, CON_A)).every((o) => !o.apagada && o.valor !== "")).toBe(true);
  });
});
