// Quién ve el botón «Explicar con IA» (frente C, C6): solo el dueño, con los dos interruptores (`analisisDemanda` y la tarea
// SIMULACION activa, con la puerta local). Lo decide el servidor al armar la página; la ruta lo vuelve a exigir en cada pedido.
import { describe, expect, it } from "vitest";
import type { ConfigIaVigente } from "@/ia/config/leer";
import { explicarHabilitado } from "@/operar/pantalla/explicar";
import { VIGENTE_FICTICIA } from "../../ia/config/apoyo/config.ficticio";

const ENCENDIDA = { ...VIGENTE_FICTICIA, modo: "local", analisisDemanda: true, tareas: { ...VIGENTE_FICTICIA.tareas, SIMULACION: { activo: true, modeloLocal: "qwen2.5:14b" } } } as ConfigIaVigente;

describe("explicarHabilitado", () => {
  it("el dueño con los dos interruptores: sí", () => {
    expect(explicarHabilitado(ENCENDIDA, false)).toBe(true);
    expect(explicarHabilitado({ ...ENCENDIDA, modo: "local-luego-nube" }, false)).toBe(true);
  });

  it("la familia (solo lectura): nunca, con todo encendido", () => {
    expect(explicarHabilitado(ENCENDIDA, true)).toBe(false);
  });

  it.each([
    ["sin configuración", null],
    ["con `analisisDemanda` apagado", { ...ENCENDIDA, analisisDemanda: false }],
    ["con la IA en modo apagado", { ...ENCENDIDA, modo: "apagado" }],
    ["con la tarea SIMULACION apagada", { ...ENCENDIDA, tareas: { ...ENCENDIDA.tareas, SIMULACION: { activo: false, modeloLocal: null } } }],
    ["con solo la nube (SIMULACION es solo local)", { ...ENCENDIDA, modo: "nube" }],
  ])("%s: no", (_n, config) => {
    expect(explicarHabilitado(config as ConfigIaVigente | null, false)).toBe(false);
  });
});
