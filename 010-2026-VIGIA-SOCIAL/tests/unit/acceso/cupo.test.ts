/**
 * Cupo de operaciones a la vez (§3.2). «ocupado» (429) solo si nunca empezó; si empezó y venció el plazo es
 * «sin_respuesta» (503), y el lugar sigue tomado hasta que la operación termine de verdad.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { crearCupo, CUPO_POR_OPERACION, cupoDeEntrada, cupoDeRegistro, PLAZO_DE_CUPO_MS } from "@/acceso/cupo";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function pendiente<T = string>() {
  let resolver!: (valor: T) => void;
  let fallar!: (error: Error) => void;
  const promesa = new Promise<T>((si, no) => {
    resolver = si;
    fallar = no;
  });
  return { promesa, resolver, fallar };
}

const PLAZO = 1000;
const nuevo = (maximo = 2) => crearCupo({ maximo, plazoMs: PLAZO });

describe("con lugar", () => {
  test("entrega el valor y no deja relojes vivos", async () => {
    await expect(nuevo()(async () => "listo")).resolves.toEqual({ estado: "hecho", valor: "listo" });
    expect(vi.getTimerCount()).toBe(0);
  });

  test("los topes por omisión", () => {
    expect(CUPO_POR_OPERACION).toBe(8);
    // Por encima de lo que la transacción puede tardar (2 s de espera y 5 s de plazo, src/db/con-cliente.ts).
    expect(PLAZO_DE_CUPO_MS).toBe(10_000);
  });
});

describe("cupo lleno", () => {
  test("responde «ocupado» de una vez y no llama a la operación", async () => {
    const conCupo = nuevo(1);
    const primera = pendiente();
    const enCurso = conCupo(() => primera.promesa);
    const operacion = vi.fn(async () => "no");

    // Sin mover el reloj: no hay cola ni espera.
    await expect(conCupo(operacion)).resolves.toEqual({ estado: "ocupado" });
    expect(operacion).not.toHaveBeenCalled();

    primera.resolver("fin");
    await enCurso;
    await expect(conCupo(operacion)).resolves.toEqual({ estado: "hecho", valor: "no" });
  });

  test("por omisión entran 8 y la novena no", async () => {
    const conCupo = crearCupo();
    const operacion = vi.fn(() => pendiente().promesa);
    for (let i = 0; i < 8; i++) void conCupo(operacion);

    await expect(conCupo(operacion)).resolves.toEqual({ estado: "ocupado" });
    expect(operacion).toHaveBeenCalledTimes(8);
    await vi.advanceTimersByTimeAsync(PLAZO_DE_CUPO_MS);
  });
});

describe("vence el plazo", () => {
  test("es «sin_respuesta», nunca «ocupado»", async () => {
    const respuesta = nuevo()(() => pendiente().promesa);
    let lista = false;
    void respuesta.then(() => (lista = true));

    await vi.advanceTimersByTimeAsync(PLAZO - 1);
    expect(lista).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(respuesta).resolves.toEqual({ estado: "sin_respuesta" });
  });

  test("el lugar sigue tomado mientras la operación corra: no entran más reales que el tope", async () => {
    const conCupo = nuevo(1);
    const lenta = pendiente();
    const respuesta = conCupo(() => lenta.promesa);
    await vi.advanceTimersByTimeAsync(PLAZO);
    await respuesta;
    const operacion = vi.fn(async () => "x");

    await vi.advanceTimersByTimeAsync(100 * PLAZO);
    await expect(conCupo(operacion)).resolves.toEqual({ estado: "ocupado" });
    expect(operacion).not.toHaveBeenCalled();

    lenta.resolver("tarde");
    await vi.advanceTimersByTimeAsync(0);
    await expect(conCupo(operacion)).resolves.toEqual({ estado: "hecho", valor: "x" });
  });

  test("una que falla tarde libera el lugar y no deja un rechazo suelto", async () => {
    const conCupo = nuevo(1);
    const lenta = pendiente();
    const respuesta = conCupo(() => lenta.promesa);
    await vi.advanceTimersByTimeAsync(PLAZO);
    await expect(respuesta).resolves.toEqual({ estado: "sin_respuesta" });

    lenta.fallar(new Error("la base cortó"));
    await vi.advanceTimersByTimeAsync(0);
    await expect(conCupo(async () => 1)).resolves.toEqual({ estado: "hecho", valor: 1 });
  });

  test("avisa a la operación con la señal, para que pueda dejar de esperar", async () => {
    const conCupo = nuevo(1);
    const respuesta = conCupo(
      (senal) => new Promise((_si, no) => senal.addEventListener("abort", () => no(new Error("cortada")))),
    );
    await vi.advanceTimersByTimeAsync(PLAZO);

    await expect(respuesta).resolves.toEqual({ estado: "sin_respuesta" });
    await expect(conCupo(async () => 1)).resolves.toEqual({ estado: "hecho", valor: 1 });
  });

  test("a tiempo, la señal no se activa", async () => {
    let senal: AbortSignal | undefined;
    await nuevo()(async (s) => void (senal = s));
    await vi.advanceTimersByTimeAsync(PLAZO);
    expect(senal?.aborted).toBe(false);
  });
});

describe("la operación lanza", () => {
  test.each([
    ["rechaza", async () => Promise.reject(new Error("falló"))],
    [
      "lanza sin promesa",
      (): Promise<never> => {
        throw new Error("falló");
      },
    ],
  ])("si %s, el error sale y el lugar queda libre", async (_caso, operacion) => {
    const conCupo = nuevo(1);

    await expect(conCupo(operacion)).rejects.toThrow("falló");
    await expect(conCupo(async () => 1)).resolves.toEqual({ estado: "hecho", valor: 1 });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("los cupos de la web", () => {
  test("registro y entrada van aparte", async () => {
    const registro = Array.from({ length: 8 }, () => cupoDeRegistro(() => pendiente().promesa));

    await expect(cupoDeRegistro(async () => 1)).resolves.toEqual({ estado: "ocupado" });
    await expect(cupoDeEntrada(async () => 1)).resolves.toEqual({ estado: "hecho", valor: 1 });

    await vi.advanceTimersByTimeAsync(PLAZO_DE_CUPO_MS);
    await Promise.all(registro);
  });

  test("son uno por proceso, aunque el módulo se cargue dos veces", async () => {
    vi.resetModules();
    const otra = await import("@/acceso/cupo");
    // El de registro quedó lleno en la prueba anterior si es el mismo; se comprueba con el de entrada.
    for (let i = 0; i < 8; i++) void cupoDeEntrada(() => pendiente().promesa);

    await expect(otra.cupoDeEntrada(async () => 1)).resolves.toEqual({ estado: "ocupado" });
    await vi.advanceTimersByTimeAsync(PLAZO_DE_CUPO_MS);
  });
});
