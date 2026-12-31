// @vitest-environment jsdom
/** La vitrina simula la respuesta: piensa un momento y contesta con un mensaje inventado y nuevo. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DATOS_ALERTA, type NombreEscenario } from "@/app/vitrina/ejemplos.ficticio";
import { RETRASO_RESPUESTA_MS, VitrinaAhora } from "@/app/vitrina/VitrinaAhora";

let contenedor: HTMLDivElement;
let raiz: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  contenedor = document.body.appendChild(document.createElement("div"));
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const abrir = (inicial: NombreEscenario) => act(() => raiz.render(createElement(VitrinaAhora, { inicial })));
const dice = () => contenedor.querySelector("[data-dice]")!.textContent;
const respuesta = () => contenedor.querySelector("[data-respuesta]");
const PICO_ALERTA = "Entre las 9:00 y las 9:10: 21 menciones, 17 en contra.";
const PICO_CALMA = "Entre las 15:00 y las 15:20: 5 menciones, ninguna en contra.";
const esperar = (ms = RETRASO_RESPUESTA_MS) => act(() => void vi.advanceTimersByTime(ms));

function tocar(nombre: string) {
  const boton = [...contenedor.querySelectorAll("button")].find((b) => b.textContent === nombre)!;
  act(() => boton.click());
}

describe("vitrina de «Ahora»", () => {
  test("al preguntar piensa y después contesta, y la frase sigue", () => {
    abrir("alerta");
    tocar("¿A qué hora hablaron más?");
    expect(dice()).toContain("Estoy revisando su pregunta.«¿A qué hora hablaron más?»");
    esperar(RETRASO_RESPUESTA_MS - 1);
    expect(dice()).toContain("Estoy revisando su pregunta.");
    esperar(1);

    expect(dice()).toContain("En alerta");
    expect(respuesta()?.textContent).toBe(`«¿A qué hora hablaron más?»${PICO_ALERTA}Respuesta de las 9:10`);
    expect(dice()).toContain(DATOS_ALERTA.mensaje.texto);
    expect(dice()).not.toContain("Estoy revisando");
  });

  test("cada respuesta es otra, para que vuelva a entrar", () => {
    abrir("calma");
    tocar("¿A qué hora hablaron más?");
    esperar();
    const primera = respuesta();

    tocar("¿A qué hora hablaron más?");
    esperar();

    expect(respuesta()?.textContent).toContain(PICO_CALMA);
    expect(respuesta()).not.toBe(primera);
  });

  test("«Intentar otra vez» tras una pregunta fallida la vuelve a hacer", () => {
    abrir("error-pregunta");

    tocar("Intentar otra vez");
    expect(dice()).toContain("Estoy revisando su pregunta.«¿Qué le respondo a @cuenta_ejemplo?»");
    esperar();

    expect(dice()).toContain("Respuesta de muestra.");
  });

  test("«Intentar otra vez» tras una carga fallida vuelve a cargar", () => {
    abrir("error-carga");

    tocar("Intentar otra vez");
    expect(dice()).toContain("Estoy leyendo lo que dicen de usted.");
    esperar();

    expect(dice()).toContain("En calma");
    expect(dice()).not.toContain("Estoy");
  });

  test("«Intentar otra vez» tras fallar la actualización conserva la alerta mientras carga", () => {
    abrir("error-actualizar");

    tocar("Intentar otra vez");
    expect(dice()).toContain("En alerta");
    expect(dice()).toContain("Estoy actualizando la información.");
    esperar();

    expect(dice()).toContain("En alerta");
    expect(dice()).not.toContain("Estoy");
  });

  test.each(["pensando", "cargando", "actualizando"] as const)("el escenario «%s» se queda quieto para poder mirarlo", (nombre) => {
    abrir(nombre);
    const antes = dice();

    esperar(60_000);

    expect(dice()).toBe(antes);
    expect(vi.getTimerCount()).toBe(0);
  });

  const llegaLaAlerta = () => act(() => void window.dispatchEvent(new Event("vitrina:llega-alerta")));

  test("la alerta que llega mientras piensa cambia los datos, no la pregunta, y la respuesta sale con ellos", () => {
    abrir("calma");
    tocar("¿A qué hora hablaron más?");

    llegaLaAlerta();
    expect(dice()).toContain("En alerta");
    expect(dice()).toContain(DATOS_ALERTA.mensaje.texto);
    expect(dice()).toContain("Estoy revisando su pregunta.«¿A qué hora hablaron más?»");
    esperar();

    expect(dice()).toContain("En alerta");
    expect(respuesta()?.textContent).toContain(PICO_ALERTA);
  });

  test("la alerta que llega con una pregunta fallida no borra el fallo ni la pregunta", () => {
    abrir("error-pregunta");

    llegaLaAlerta();

    expect(dice()).toContain("No pude responder su pregunta.«¿Qué le respondo a @cuenta_ejemplo?»");
  });

  test("en cualquier otro estado, la alerta cancela la respuesta pendiente", () => {
    abrir("error-carga");
    tocar("Intentar otra vez");

    llegaLaAlerta();
    esperar();

    expect(dice()).toContain("En alerta");
    expect(respuesta()).toBeNull();
  });

  test("al desmontar cancela la respuesta pendiente", () => {
    abrir("alerta");
    const pedir = vi.spyOn(globalThis, "setTimeout");
    const cancelar = vi.spyOn(globalThis, "clearTimeout");
    tocar("¿A qué hora hablaron más?");
    const turno = pedir.mock.calls.findIndex(([, ms]) => ms === RETRASO_RESPUESTA_MS);
    const pendiente: unknown = pedir.mock.results[turno]?.value;
    expect(pendiente).toBeDefined();

    act(() => raiz.unmount());

    expect(cancelar).toHaveBeenCalledWith(pendiente);
  });
});

test("la vitrina puede simular que llega una alerta, para probarla con la esfera en pausa", () => {
  abrir("calma");
  expect(dice()).toContain("En calma");

  act(() => void window.dispatchEvent(new Event("vitrina:llega-alerta")));

  expect(dice()).toContain("En alerta");
});
