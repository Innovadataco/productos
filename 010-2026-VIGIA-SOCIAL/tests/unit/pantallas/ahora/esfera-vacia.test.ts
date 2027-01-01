// @vitest-environment jsdom
/** Sin nivel no se sabe si hay calma: la esfera se vacía. Ningún `null` puede verse igual que «En calma». */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import { PantallaAhora } from "@/pantallas/ahora/PantallaAhora";
import { calcularVista } from "@/pantallas/ahora/vista";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";
import { contextoDoble } from "../esfera/apoyo/contexto-doble";

const nada = () => undefined;
const TODOS = Object.entries<EstadoAhora>({ ...ESCENARIOS, ...CASOS_DEL_CONTRATO });
const SIN_NIVEL = TODOS.filter(([, estado]) => calcularVista(estado).nivel === null);
const CUADROS = 90;

let lienzo = contextoDoble();
let raiz: Root;
let contenedor: HTMLDivElement;
let cuadro: FrameRequestCallback | undefined;

function preparar(reducido: boolean, conLienzo = true) {
  lienzo = contextoDoble();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  class Observador {
    observe = nada;
    disconnect = nada;
  }
  vi.stubGlobal("ResizeObserver", Observador);
  vi.stubGlobal("IntersectionObserver", Observador);
  vi.stubGlobal("matchMedia", () => ({ matches: reducido, addEventListener: nada, removeEventListener: nada }));
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => ((cuadro = fn), 1));
  vi.stubGlobal("cancelAnimationFrame", () => void (cuadro = undefined));
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(390);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(844);
  // jsdom no acomoda nada: el sitio libre de la esfera mide toda la ventana.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 0, bottom: 844 } as DOMRect);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => (conLienzo ? lienzo.contexto : null)) as never);
}

/** Lo que queda pintado en el último cuadro, ya asentado. */
function pintado(estado: EstadoAhora) {
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
  act(() => raiz.render(createElement(PantallaAhora, { estado, onPreguntar: nada, onReintentar: nada, onCambiarParte: nada })));
  for (let i = 0; i < CUADROS && cuadro; i += 1) {
    lienzo.limpiar();
    cuadro(i * 50);
  }
  // Solo el último dibujo: el fondo tapa lo anterior, y el doble no.
  const ultimoFondo = lienzo.rectangulos.findLastIndex((r) => r.x === 0 && r.y === 0);
  const visto = { rectangulos: lienzo.rectangulos.slice(ultimoFondo + 1), halo: lienzo.degradados.at(-1)?.paradas, texto: contenedor.textContent };
  act(() => raiz.unmount());
  return visto;
}

const enElCentro = ({ rectangulos }: ReturnType<typeof pintado>) =>
  rectangulos.filter((r) => Math.hypot(r.x - 195, r.y - 844 * 0.285) < 60 && r.alfa > 0.05).length;

beforeEach(() => void (cuadro = undefined));
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("hay casos sin nivel que mirar", () => {
  expect(SIN_NIVEL.map(([nombre]) => nombre)).toEqual(expect.arrayContaining(["pausa", "atrasada", "sin-analizar-sin-nivel"]));
});

describe.each([false, true])("con movimiento reducido: %s", (reducido) => {
  beforeEach(() => preparar(reducido));

  test.each(SIN_NIVEL)("«%s» no se ve igual que «En calma»: vacía en el centro y sin su color", (_nombre, estado) => {
    const vacia = pintado(estado);
    lienzo.limpiar();
    cuadro = undefined;
    const calma = pintado(ESCENARIOS.calma);

    expect(enElCentro(calma)).toBeGreaterThan(100);
    expect(enElCentro(vacia)).toBe(0);
    expect(vacia.rectangulos.length).toBeGreaterThan(200);
    expect(vacia.halo).not.toEqual(calma.halo);
    const grises = vacia.rectangulos.every((r) => {
      const [a, b, c] = /(\d+),(\d+),(\d+)/.exec(String(r.estilo))!.slice(1).map(Number) as [number, number, number];
      return Math.max(a, b, c) - Math.min(a, b, c) <= 12;
    });
    expect(grises).toBe(true);
  });

  test.each(["calma", "alerta"] as const)("con nivel («%s») sigue llena", (nombre) => {
    expect(enElCentro(pintado(ESCENARIOS[nombre]))).toBeGreaterThan(100);
  });
});

test.each(SIN_NIVEL)("sin lienzo, «%s» tampoco dice «En calma»: solo queda el texto", (_nombre, estado) => {
  preparar(false, false);

  expect(pintado(estado).texto).not.toMatch(/En calma|En alerta/);
});
