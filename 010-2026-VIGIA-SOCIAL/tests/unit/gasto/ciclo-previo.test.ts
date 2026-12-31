/** Sin gasto previo registrado no se lee: ni se llama a X ni se toca el estado. Todo en memoria. */
import { describe, expect, test, vi } from "vitest";
import { ejecutarCiclo, type DepsCiclo, type Leer } from "@/gasto/ciclo";
import { MENSAJE_SIN_GASTO_PREVIO } from "@/gasto/mensajes";
import { ErrorXSinSaldo } from "@/x/errores";
import { montarCiclo } from "./apoyo/montaje";

const FIN = new Date("2030-01-07T00:00:00.000Z");
const SIN_PREVIO = { modo: "esperar", motivo: "sin_gasto_previo", hasta: null, proximoSondeo: null, finDeCiclo: FIN };

describe("sin gasto previo registrado", () => {
  test("no llama a X, no toca la pausa ni cuenta falla", async () => {
    const m = montarCiclo({ gastoPrevio: null });
    const antes = m.estado();
    const leer = vi.fn<Leer<void>>(async () => {});
    expect(await ejecutarCiclo(m.deps, leer)).toEqual({ resultado: "sin_gasto_previo", situacion: SIN_PREVIO });
    expect(leer).not.toHaveBeenCalled();
    expect(m.estado()).toBe(antes);
    expect(m.registrado).toEqual([]);
    expect(m.apuntes).toEqual([]);
  });

  test("registrado en cero, lee", async () => {
    const m = montarCiclo({ gastoPrevio: 0 });
    expect((await ejecutarCiclo(m.deps, async () => 1)).resultado).toBe("leido");
  });

  test("si la reserva se niega por eso a media lectura, no es falta de tope ni falla", async () => {
    const m = montarCiclo();
    const contador: DepsCiclo["contador"] = {
      ...m.contador,
      para: () => ({ reservar: async () => null, negadaPor: () => "sin_gasto_previo" }),
    };
    const resultado = await ejecutarCiclo({ ...m.deps, contador }, async () => {
      throw new ErrorXSinSaldo();
    });
    expect(resultado).toMatchObject({ resultado: "sin_gasto_previo", situacion: { motivo: "sin_gasto_previo" } });
    expect(m.estado().pausa).toEqual({ fallas: 0, hasta: null, motivo: null });
  });

  test("el mensaje para quien administra", () => {
    expect(MENSAJE_SIN_GASTO_PREVIO).toBe(
      "Falta registrar lo ya gastado en X en este ciclo; hasta entonces no se lee.",
    );
  });
});

describe("lo propio detenido a media lectura", () => {
  test.each(["tope_propio", "tope_propio_mal_puesto"] as const)(
    "«%s» es su propio resultado: no es falla ni detiene la lectura siguiente",
    async (negada) => {
      const m = montarCiclo();
      const contador: DepsCiclo["contador"] = {
        ...m.contador,
        para: () => ({ reservar: async () => null, negadaPor: () => negada }),
      };
      const resultado = await ejecutarCiclo({ ...m.deps, contador }, async () => {
        throw new ErrorXSinSaldo();
      });
      expect(resultado).toMatchObject({ resultado: negada, situacion: { modo: "normal", motivo: negada } });
      expect(m.estado().pausa).toEqual({ fallas: 0, hasta: null, motivo: null });
    },
  );
});
