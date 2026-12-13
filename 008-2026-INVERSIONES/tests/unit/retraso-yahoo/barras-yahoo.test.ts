// Defecto a): Yahoo no manda `exchangeDataDelayedBy` para la BVC (.CL), pero su retraso es real: toda barra de Yahoo va con retraso.
// Respuestas inventadas, sin ese campo, como las reales. Precios y fechas ficticios (2027).
import { describe, expect, it } from "vitest";
import { parsearBarrasIntradia } from "@/precios/intradia/yahoo";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();
const AHORA = new Date(cot("2027-02-09 11:50"));
const sinCampo = (ts: number[], close: number[]) => ({
  chart: { result: [{ meta: { currency: "COP" }, timestamp: ts, indicators: { quote: [{ close, volume: ts.map(() => 100) }] } }], error: null },
});

describe("parsearBarrasIntradia · retraso de Yahoo", () => {
  it("una respuesta SIN exchangeDataDelayedBy (como las reales) trae las barras con retraso", () => {
    const r = parsearBarrasIntradia(sinCampo([cot("2027-02-09 09:30") / 1000, cot("2027-02-09 09:31") / 1000], [10, 11]), AHORA);
    expect(r.ok && r.barras).toHaveLength(2);
    expect(r.ok && r.conRetraso).toBe(true);
  });

  it("con exchangeDataDelayedBy en 0 también va con retraso: el campo ya no decide", () => {
    const cuerpo = sinCampo([cot("2027-02-09 09:30") / 1000], [10]);
    (cuerpo.chart.result[0]!.meta as Record<string, unknown>).exchangeDataDelayedBy = 0;
    const r = parsearBarrasIntradia(cuerpo, AHORA);
    expect(r.ok && r.conRetraso).toBe(true);
  });
});
