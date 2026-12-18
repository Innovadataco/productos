// D-039 E2' (decisión de Fábrica, 10:41) · la señal 7 lleva la diferencia en % sobre el punto medio: UNA sola fórmula (`costoDePunta`); B toma el % del valor y no lo recalcula.
// E3' T3 (GATE #3): la señal 7 ya no sale INFORMATIVA sin fila (sale SIN_DATO «SIN_UMBRALES», sin valor): el % vive en la señal con fila y su valor trae las puntas.
import { describe, expect, it } from "vitest";
import { costoDePunta } from "@/operar/decision/punta";
import { leerPunta } from "@/operar/pantalla/punta";
import { senalPuntas } from "@/operar/senales/puntas";
import { D } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const punta = (compra: string, venta: string) => leerPunta(compra, venta, "10:35");
const sinFila = (compra: string, venta: string) => senalPuntas({ punta: punta(compra, venta), cantidad: 100n, umbrales: null });
const conUmbral = (compra: string, venta: string) => senalPuntas({ punta: punta(compra, venta), cantidad: 100n, umbrales: FILA_FICTICIA });

describe("señal 7 · diferenciaPct", () => {
  it("con fila trae compra, venta, diferencia, medio, diferenciaPct, hora y banda (400 sobre el punto medio 15320: 2,6 %)", () => {
    const s = conUmbral("15120", "15520");
    expect(s.estado).toBe("AVISO");
    expect(Object.keys(s.valor!).sort()).toEqual(["banda", "compra", "diferencia", "diferenciaPct", "hora", "medio", "venta"]);
    expect(D(s.valor!.diferenciaPct).toDecimalPlaces(1).toString()).toBe("2.6");
  });
  it("es el MISMO texto que calcula `costoDePunta` (una sola fórmula), en varias puntas", () => {
    for (const [c, v] of [["15120", "15520"], ["990", "1010"], ["2000", "2010"], ["15100", "15101"]] as const) {
      const lectura = punta(c, v);
      if (lectura?.estado !== "OK") throw new Error("la punta de la prueba debe ser válida");
      expect(conUmbral(c, v).valor!.diferenciaPct, `${c}/${v}`).toBe(costoDePunta(lectura.punta, 100n).spreadPct.toFixed());
    }
  });
  it("sin fila no hay valor ni % : SIN_DATO «SIN_UMBRALES», sin color ni umbral", () => {
    const s = sinFila("990", "1010");
    expect(s).toMatchObject({ estado: "SIN_DATO", color: "NEUTRO", umbral: null, valor: null, motivoSinDato: "SIN_UMBRALES" });
  });
});
