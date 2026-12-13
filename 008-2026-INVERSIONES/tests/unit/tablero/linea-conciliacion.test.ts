// @vitest-environment jsdom
// Línea de la conciliación en el tablero (PR-C, GATE 1 aprobada): el primer elemento de <main> enlaza a
// /conciliacion y dice el resultado GUARDADO de la última conciliación (sin recalcular), en palabras.
// La lista «Lo que todavía no está» ya no promete el cuadre de A&V: remite a la conciliación. Datos inventados.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { aLineaDelTablero, dia as diaDe } from "@/app/tablero/linea-conciliacion";
import { aVista } from "@/app/tablero/serializar";
import { Tablero } from "@/app/tablero/Tablero";
import type { LineaConciliacionVista } from "@/app/tablero/tipos";
import { D, dia, especie, resumenDe } from "./ficticio";

const VISTA = aVista(resumenDe([especie({ nemotecnico: "FICT1", cantidad: 10n, costoVivo: D(1000) })]));

function pantalla(conciliacion?: LineaConciliacionVista): HTMLElement {
  const raiz = document.createElement("div");
  raiz.innerHTML = renderToStaticMarkup(createElement(Tablero, conciliacion === undefined ? { vista: VISTA } : { vista: VISTA, conciliacion }));
  return raiz;
}
const texto = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const linea = (raiz: HTMLElement) => raiz.querySelector("main")!.firstElementChild;

describe("línea de la conciliación en el tablero", () => {
  it.each<[string, LineaConciliacionVista, string]>([
    ["no cuadra", { fechaCorte: "2024-11-22", resultado: "NO_CUADRA", frescura: null }, "Conciliación con A&V al 22-nov-2024: no cuadra"],
    ["cuadra", { fechaCorte: "2024-11-22", resultado: "CUADRA", frescura: null }, "Conciliación con A&V al 22-nov-2024: cuadra"],
    ["parcial", { fechaCorte: "2024-11-14", resultado: "PARCIAL", frescura: null }, "Conciliación con A&V al 14-nov-2024: cuadra, con operaciones por liquidar"],
    ["sin conciliar", { fechaCorte: "2024-11-14", resultado: null, frescura: null }, "Conciliación con A&V al 14-nov-2024: todavía sin conciliar"],
    ["sin certificación", null, "Conciliación con A&V: todavía no hay certificación de A&V cargada"],
  ])("%s: el primer elemento de <main> enlaza al detalle en /datos-oficiales con el resultado en palabras", (_caso, conciliacion, esperado) => {
    const raiz = pantalla(conciliacion);
    const primero = linea(raiz)!;
    expect(primero.tagName).toBe("P");
    expect(primero.classList.contains("nota")).toBe(true);
    const enlace = primero.querySelector("a")!;
    expect(enlace.getAttribute("href")).toBe("/datos-oficiales#conciliacion");
    expect(texto(enlace)).toBe(esperado);
  });

  // BORRADO de /conciliacion: el estado «al día / desactualizada» con su fecha de corte es lo que más importa conservar.
  it.each<[string, "AL_DIA" | "DESACTUALIZADA" | "NO_SE_PUDO_COMPROBAR", string, boolean]>([
    ["al día", "AL_DIA", "Conciliación con A&V al 22-nov-2024: cuadra · al día", false],
    ["desactualizada", "DESACTUALIZADA", "Conciliación con A&V al 22-nov-2024: cuadra · desactualizada: hay que volver a conciliar", true],
    ["no se pudo comprobar", "NO_SE_PUDO_COMPROBAR", "Conciliación con A&V al 22-nov-2024: cuadra · no se pudo comprobar si está al día", true],
  ])("estado %s: la línea lo dice con texto y, si no está al día, se marca como aviso", (_caso, frescura, esperado, aviso) => {
    const primero = linea(pantalla({ fechaCorte: "2024-11-22", resultado: "CUADRA", frescura }))!;
    expect(texto(primero.querySelector("a"))).toBe(esperado);
    expect(primero.classList.contains("aviso")).toBe(aviso);
    expect(primero.classList.contains("nota")).toBe(true);
  });

  it("sin conciliar no hay estado que decir aunque llegara uno: no se inventa", () => {
    const primero = linea(pantalla({ fechaCorte: "2024-11-14", resultado: null, frescura: "AL_DIA" }))!;
    expect(texto(primero.querySelector("a"))).toBe("Conciliación con A&V al 14-nov-2024: todavía sin conciliar");
  });

  it("sin el dato (otras pantallas que usan el tablero) no pinta la línea", () => {
    const raiz = pantalla();
    expect(raiz.querySelector('main > p.nota > a[href^="/datos-oficiales"]')).toBeNull();
    expect(linea(raiz)!.tagName).toBe("SECTION");
  });

  it("la línea está fuera del encabezado y del título: no cambia el nombre accesible de «¿Gano?»", () => {
    const con = pantalla({ fechaCorte: "2024-11-22", resultado: "NO_CUADRA", frescura: "AL_DIA" });
    const sin = pantalla();
    expect(con.querySelector("header")!.innerHTML).toBe(sin.querySelector("header")!.innerHTML);
    expect(texto(con.querySelector("h1"))).toBe(texto(sin.querySelector("h1")));
  });

  it("«Lo que todavía no está» ya no promete el cuadre de A&V: remite al detalle en Datos oficiales", () => {
    const falta = pantalla().querySelector("ul.falta")!;
    expect(texto(falta)).not.toContain("y su cuadre");
    const item = [...falta.querySelectorAll("li")].find((li) => texto(li).startsWith("Caja oficial"))!;
    expect(texto(item)).toBe("Caja oficial de A&V en este resumen · su cuadre ya se ve en Datos oficiales");
    expect(item.querySelector("a")!.getAttribute("href")).toBe("/datos-oficiales#conciliacion");
  });

  it("ningún enlace del contenido del tablero apunta ya a /conciliacion (la pantalla se retira)", () => {
    const raiz = pantalla({ fechaCorte: "2024-11-22", resultado: "CUADRA", frescura: "AL_DIA" });
    expect(raiz.querySelector('main a[href^="/conciliacion"]')).toBeNull();
  });
});

describe("dia (columnas DATE: el día UTC es el día del dato)", () => {
  it("de una fecha a «AAAA-MM-DD», en UTC", () => {
    expect(diaDe(new Date("2024-11-22T00:00:00Z"))).toBe("2024-11-22");
    expect(diaDe(new Date("2024-11-22T23:59:59Z"))).toBe("2024-11-22");
  });
});

describe("aLineaDelTablero", () => {
  it("serializa la última conciliación (o su ausencia) para el tablero, con su estado de frescura", () => {
    expect(aLineaDelTablero({ fechaCorte: dia("2024-11-22"), resultado: "PARCIAL" }, "AL_DIA")).toEqual({ fechaCorte: "2024-11-22", resultado: "PARCIAL", frescura: "AL_DIA" });
    expect(aLineaDelTablero({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" }, "DESACTUALIZADA")).toEqual({ fechaCorte: "2024-11-22", resultado: "CUADRA", frescura: "DESACTUALIZADA" });
    expect(aLineaDelTablero(null, null)).toBeNull();
  });

  it("sin estado de frescura (no se leyó o no hay conciliación) queda en null: no se inventa «al día»", () => {
    expect(aLineaDelTablero({ fechaCorte: dia("2024-11-22"), resultado: null }, null)).toEqual({ fechaCorte: "2024-11-22", resultado: null, frescura: null });
    expect(aLineaDelTablero({ fechaCorte: dia("2024-11-22"), resultado: "CUADRA" }, null)).toEqual({ fechaCorte: "2024-11-22", resultado: "CUADRA", frescura: null });
  });
});
