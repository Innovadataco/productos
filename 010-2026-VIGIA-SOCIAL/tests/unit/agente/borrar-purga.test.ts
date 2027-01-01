/** El ciclo de borrar purga los avisos antes de repartir clientes, y ninguno de los dos detiene al otro. */
import { describe, expect, test } from "vitest";
import { crearTareaBorrar } from "@/agente/borrar";
import type { Registro } from "@/registro/log";

function montar({ purga, clientes }: { purga?: () => Promise<number>; clientes?: () => Promise<readonly string[]> } = {}) {
  const pasos: string[] = [];
  const errores: Array<[string, Record<string, unknown>]> = [];
  const registro = {
    debug: () => {}, info: () => {}, warn: () => {},
    error: (mensaje: string, datos: Record<string, unknown> = {}) => void errores.push([mensaje, datos]),
  } as unknown as Registro;
  const tarea = crearTareaBorrar({
    purgarAvisos: () => {
      pasos.push("purga");
      return purga ? purga() : Promise.resolve(0);
    },
    clientes: () => {
      pasos.push("clientes");
      return clientes ? clientes() : Promise.resolve([]);
    },
    enCliente: () => () => Promise.reject(new Error("aquí no hay clientes")),
    reloj: { ahora: () => new Date(0), esperar: async () => {} },
    registro,
  });
  return { correr: () => tarea(new AbortController().signal), pasos, errores };
}

describe("la purga de avisos", () => {
  test("corre en cada vuelta antes de pedir los clientes, aunque no haya ninguno", async () => {
    const { correr, pasos, errores } = montar();
    await correr();
    await correr();
    expect(pasos).toEqual(["purga", "clientes", "purga", "clientes"]);
    expect(errores).toEqual([]);
  });

  test("si falla, se registra sin su mensaje y la vuelta sigue", async () => {
    const { correr, pasos, errores } = montar({ purga: () => Promise.reject(new TypeError("un dato")) });
    await expect(correr()).resolves.toBeUndefined();
    expect(pasos).toEqual(["purga", "clientes"]);
    expect(errores).toEqual([["falló la purga de avisos", { ciclo: "borrar", error: "TypeError" }]]);
  });

  test("si pedir los clientes falla, ya corrió", async () => {
    const { correr, pasos } = montar({ clientes: () => Promise.reject(new Error("caída")) });
    await expect(correr()).rejects.toThrow("caída");
    expect(pasos).toEqual(["purga", "clientes"]);
  });
});
