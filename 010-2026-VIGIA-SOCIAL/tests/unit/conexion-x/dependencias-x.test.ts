/** Las dependencias de verdad de X: sobre todo, que la espera atienda la señal. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearDependenciasX } from "@/conexion-x/dependencias-x";

describe("crearDependenciasX", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("usa el fetch global de cada momento, sin llamarlo al armarse", async () => {
    const falso = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", falso);
    const d = crearDependenciasX();
    expect(falso).not.toHaveBeenCalled();
    await d.fetch("https://api.x.com/2/users/me");
    expect(falso).toHaveBeenCalledTimes(1);
  });

  test("la espera cumple su plazo, no antes", async () => {
    let lista = false;
    void crearDependenciasX().esperar(1_000).then(() => (lista = true));
    await vi.advanceTimersByTimeAsync(999);
    expect(lista).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(lista).toBe(true);
  });

  test("al abortarse rechaza en el acto y no deja temporizador", async () => {
    const corte = new AbortController();
    const espera = crearDependenciasX().esperar(60_000, corte.signal);
    const rechazo = expect(espera).rejects.toMatchObject({ name: "AbortError" });
    corte.abort();
    await rechazo;
    expect(vi.getTimerCount()).toBe(0);
  });

  test("con la señal ya abortada rechaza sin armar nada", async () => {
    await expect(crearDependenciasX().esperar(5, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    expect(vi.getTimerCount()).toBe(0);
  });

  test("el azar, la hora y los bytes son los del equipo", () => {
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const d = crearDependenciasX();
    expect(d.ahora().toISOString()).toBe("2030-01-01T00:00:00.000Z");
    expect(d.azar()).toBeLessThan(1);
    const bytes = d.bytesAleatorios(32);
    expect(bytes).toHaveLength(32);
    expect(bytes).not.toEqual(d.bytesAleatorios(32));
  });
});
