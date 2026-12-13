// @vitest-environment jsdom
// Caracterización de GraficaTiempo (HOJA-G-REV M6): la gráfica de tiempo, sin las props de la hoja (marcas, líneas,
// verticales, guía), sale idéntica byte a byte a como salía en bad45ece9, ANTES de agregarlas. Cubre el abanico con bandas y
// corte, la ventana, el dibujo, dos series con rellenos y todo null, con la tabla cerrada y abierta. Una refactorización
// de GraficaTiempo (hooks, subcomponentes) no puede mover ni un carácter. Datos inventados.
// Regenerar solo con una decisión explícita: el HTML sale de `git show bad45ece9:<ruta>`, no del código actual.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GraficaTiempo } from "@/app/_graficas";
import { alternar, montar, movimiento, type Montaje } from "../dom";
import { CASOS, normalizarHtml } from "./casos";

let m: Montaje;
beforeEach(() => {
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const esperado = (nombre: string): string => readFileSync(resolve(process.cwd(), "tests/unit/graficas/__caracterizacion__", `${nombre}.html`), "utf8");

describe("GraficaTiempo · caracterización contra bad45ece9", () => {
  it.each(Object.keys(CASOS))("%s · tabla cerrada", async (nombre) => {
    await m.pintar(createElement(GraficaTiempo, CASOS[nombre]!));
    expect(normalizarHtml(m.contenedor.innerHTML)).toBe(esperado(`${nombre}.cerrada`));
  });

  it.each(Object.keys(CASOS))("%s · tabla abierta", async (nombre) => {
    await m.pintar(createElement(GraficaTiempo, CASOS[nombre]!));
    await alternar(m.contenedor.querySelector("details")!, true);
    expect(normalizarHtml(m.contenedor.innerHTML)).toBe(esperado(`${nombre}.abierta`));
  });
});
