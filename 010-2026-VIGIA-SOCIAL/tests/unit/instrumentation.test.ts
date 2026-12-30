import { afterEach, describe, expect, test, vi } from "vitest";
import { register } from "@/instrumentation";

describe("register (arranque del servidor web)", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("con un entorno válido no hace nada", () => {
    vi.stubEnv("VIGIA_PUERTO", "");
    vi.stubEnv("VIGIA_NIVEL_LOG", "debug");
    expect(() => register()).not.toThrow();
  });

  test.each([
    ["VIGIA_NIVEL_LOG", "raro"],
    ["VIGIA_PUERTO", "0"],
  ])("con %s inválido lanza y nombra la variable", (variable, valor) => {
    vi.stubEnv(variable, valor);
    expect(() => register()).toThrow(new RegExp(variable));
  });
});
