import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { relojReal } from "@/agente/reloj";

describe("relojReal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function esperando(ms: number, senal: AbortSignal) {
    const estado = { resuelta: false };
    void relojReal.esperar(ms, senal).then(() => (estado.resuelta = true));
    return estado;
  }

  test("dice la hora del equipo", () => {
    vi.setSystemTime(new Date("2026-03-04T05:06:07Z"));
    expect(relojReal.ahora().toISOString()).toBe("2026-03-04T05:06:07.000Z");
  });

  test("resuelve al cumplirse el plazo, no antes, y suelta temporizador y oyente", async () => {
    const control = new AbortController();
    const quitar = vi.spyOn(control.signal, "removeEventListener");
    const estado = esperando(1000, control.signal);
    await vi.advanceTimersByTimeAsync(999);
    expect(estado.resuelta).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(estado.resuelta).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(quitar).toHaveBeenCalledWith("abort", expect.any(Function));
  });

  test("al abortar resuelve sin rechazar y no deja temporizador", async () => {
    const control = new AbortController();
    const estado = esperando(1000, control.signal);
    control.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(estado.resuelta).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("con la señal ya abortada resuelve sin crear temporizador", async () => {
    await expect(relojReal.esperar(1000, AbortSignal.abort())).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
