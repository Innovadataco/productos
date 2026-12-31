/** F4: el reloj de verdad, con lo que usa de la ventana. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearReloj } from "@/conexion/entrada/reloj";

beforeEach(() => vi.useFakeTimers({ now: 1_000 }));
afterEach(() => vi.useRealTimers());

/** Como `window`: sus funciones fallan si se llaman sueltas. */
const ventana = {
  // Se lee al usarse: los relojes falsos lo cambian.
  get Date() {
    return Date;
  },
  setTimeout(hacer: () => void, ms: number) {
    if (this !== ventana) throw new TypeError("Illegal invocation");
    return setTimeout(hacer, ms) as unknown as number;
  },
  clearTimeout(id: number) {
    if (this !== ventana) throw new TypeError("Illegal invocation");
    clearTimeout(id);
  },
};

describe("reloj", () => {
  test("dice la hora y hace lo programado a su tiempo", () => {
    const reloj = crearReloj(ventana);
    const hacer = vi.fn();
    reloj.programar(500, hacer);

    vi.advanceTimersByTime(499);
    expect(hacer).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect([hacer.mock.calls.length, reloj.ahora()]).toEqual([1, 1_500]);
  });

  test("cancelar quita el temporizador", () => {
    const hacer = vi.fn();

    crearReloj(ventana).programar(500, hacer)();

    expect(vi.getTimerCount()).toBe(0);
  });
});
