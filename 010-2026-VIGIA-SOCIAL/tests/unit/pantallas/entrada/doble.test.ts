// @vitest-environment jsdom
/** El doble de la vitrina cumple los puertos y cada caso de su lista llega a una pantalla. */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS, crearDoble, type Caso } from "@/app/vitrina/entrada/servicio.ficticio";
import type { Inicio } from "@/pantallas/entrada/puertos";
import { useEntrada } from "@/pantallas/entrada/useEntrada";

let raiz: Root;
let entrada: ReturnType<typeof useEntrada>;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  raiz = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => raiz.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pasar = () => act(async () => void (await vi.advanceTimersByTimeAsync(10)));

async function recorrer(caso: Caso, inicio: Inicio, toque: "onRegistrar" | "onEntrar") {
  const puertos = crearDoble(caso);
  function Anfitrion() {
    entrada = useEntrada({ puertos, inicio, equipo: "celular" });
    return null;
  }
  await act(async () => raiz.render(createElement(Anfitrion)));
  await pasar();
  if (!("esperando" in entrada.estado)) return entrada.estado.tipo;
  await act(async () => entrada.acciones[toque]());
  await pasar();
  return entrada.estado.tipo;
}

describe("el doble", () => {
  test.each<readonly [Caso, string, string]>([
    ["acierta", "registrado", "dentro"],
    ["falla", "registro_fallido", "entrada_fallida"],
    ["cancela", "registro_fallido", "entrada_fallida"],
    ["ya_registrado", "ya_registrado", "dentro"],
    ["equipo_no_sirve", "equipo_no_sirve", "equipo_no_sirve"],
    ["sin_conexion", "sin_conexion", "sin_conexion"],
    ["no_disponible", "no_responde", "no_responde"],
    ["no_sirve", "enlace_no_sirve", "dentro"],
    ["sin_cliente", "registrado", "sin_cliente"],
    ["varios_clientes", "registrado", "varios_clientes"],
    ["sin_respuesta_al_registrar", "registro_incierto", "dentro"],
  ])("%s: al registrar queda en %s y al entrar en %s", async (caso, registro, entradaFinal) => {
    expect(await recorrer(caso, { pagina: "primera_vez" }, "onRegistrar")).toBe(registro);
    act(() => raiz.unmount());
    raiz = createRoot(document.createElement("div"));

    expect(await recorrer(caso, { pagina: "raiz", sesion: "ninguna" }, "onEntrar")).toBe(entradaFinal);
  });

  test("la lista es cerrada: la tabla de arriba la recorre entera", () => {
    expect(CASOS).toHaveLength(11);
  });
});
