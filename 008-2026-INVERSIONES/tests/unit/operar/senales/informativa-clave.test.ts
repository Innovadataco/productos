// E3' T3 · N1 del type-design: una INFORMATIVA en una clave con umbral (1, 2, 5, 7) no existe (GATE #3: «Nunca INFORMATIVA»). La segunda capa la rechaza y `senalInformativa`
// solo acepta claves sin umbral. Las directivas `@ts-expect-error` son el candado de tipos: si el tipo vuelve a aceptar la clave, tsc da TS2578. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { invariantesOk, senalInformativa, validarSenal } from "@/operar/senales/construir";
import type { Senal } from "@/operar/senales/tipos";

const VALOR_TENDENCIA = { tendencia: "SUBE", media50: "10", media200: "9", diferenciaPct: "11.1", volatilidadMensualPct: "2.5" } as const;

describe("N1 · INFORMATIVA en una clave con umbral", () => {
  it("validarSenal la rechaza en dividendo, comision y puntas", () => {
    // @ts-expect-error · dividendo tiene umbral: senalInformativa no la acepta (en ejecución el constructor la emite; la segunda capa la rechaza)
    const dividendo = senalInformativa("dividendo", { moneda: "USD", fechaEx: "2026-12-15", dias: 8, fechaPago: "2026-12-23", valorPorAccion: "1", total: "1", acciones: "1", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" });
    // @ts-expect-error · comision tiene umbral
    const comision = senalInformativa("comision", { total: "1", pct: "1" });
    // @ts-expect-error · puntas tiene umbral
    const puntas = senalInformativa("puntas", { compra: "1", venta: "2", diferencia: "1", diferenciaPct: "66.6" });
    for (const s of [dividendo, comision, puntas]) {
      expect(() => validarSenal(s), s.clave).toThrow(TypeError);
      expect(invariantesOk(s as unknown as Senal), s.clave).toBe(false);
    }
  });
  it("CONTROL · una INFORMATIVA de una clave sin umbral (tendencia) sigue pasando", () => {
    const s = senalInformativa("tendencia", VALOR_TENDENCIA);
    expect(() => validarSenal(s)).not.toThrow();
    expect(invariantesOk(s)).toBe(true);
  });
});
