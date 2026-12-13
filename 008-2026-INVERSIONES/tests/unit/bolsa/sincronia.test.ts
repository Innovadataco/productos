// Aritmética pura de la corrección del reloj del cliente contra el servidor (rebanada 7).
import { describe, expect, it } from "vitest";
import { RTT_MAXIMO_MS, VENCIMIENTO_MS, ahoraEstimado, medirSincronia, sincroniaVencida } from "@/bolsa/sincronia";

describe("medirSincronia", () => {
  it("toma la media del viaje: base = ahoraMs + RTT/2, medida en t1, con cota de error RTT/2", () => {
    const m = medirSincronia(1_000, 1_200, 5_000_000);
    expect(m).toEqual({ ok: true, base: { servidorMs: 5_000_100, localMs: 1_200, errorMs: 100 } });
  });

  it("rechaza un viaje de más de 3 s", () => {
    expect(RTT_MAXIMO_MS).toBe(3_000);
    expect(medirSincronia(0, 3_001, 5_000_000)).toEqual({ ok: false, motivo: "RTT_ALTO" });
  });

  it("acepta un viaje de exactamente 3 s", () => {
    expect(medirSincronia(0, 3_000, 5_000_000).ok).toBe(true);
  });

  it("rechaza medidas imposibles: t1 antes de t0 o una hora que no es número", () => {
    expect(medirSincronia(500, 400, 5_000_000)).toEqual({ ok: false, motivo: "INVALIDA" });
    expect(medirSincronia(0, 100, Number.NaN)).toEqual({ ok: false, motivo: "INVALIDA" });
    expect(medirSincronia(0, 100, Number.POSITIVE_INFINITY)).toEqual({ ok: false, motivo: "INVALIDA" });
    expect(medirSincronia(Number.NaN, 100, 5_000_000)).toEqual({ ok: false, motivo: "INVALIDA" });
  });
});

describe("ahoraEstimado", () => {
  it("avanza con el reloj monótono local, no con el reloj de pared", () => {
    const base = { servidorMs: 10_000, localMs: 2_000, errorMs: 0 };
    expect(ahoraEstimado(base, 2_000)).toBe(10_000);
    expect(ahoraEstimado(base, 62_000)).toBe(70_000);
  });
});

describe("sincroniaVencida", () => {
  const base = { servidorMs: 10_000, localMs: 2_000, errorMs: 0 };

  it("vence a los 3 minutos sin una medida nueva", () => {
    expect(VENCIMIENTO_MS).toBe(180_000);
    expect(sincroniaVencida(base, 2_000 + 179_999)).toBe(false);
    expect(sincroniaVencida(base, 2_000 + 180_000)).toBe(true);
  });
});
