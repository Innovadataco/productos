// Defensa de rangos.ts: si el último día de la historia armada no tiene cierre propio (no pasa con entradas sanas), los
// rangos no lanzan: dicen «datos insuficientes» con su motivo. Se fuerza con un armado que agrega un día sin cierre.
// Datos inventados (FICTICIA-*).
import { describe, expect, it, vi } from "vitest";

vi.mock("@/analisis/historia-propia", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/analisis/historia-propia")>();
  return {
    ...original,
    armarHistoriaPropia: (...args: Parameters<typeof original.armarHistoriaPropia>) => {
      const armado = original.armarHistoriaPropia(...args);
      return { ...armado, historia: { ...armado.historia, dias: [...armado.historia.dias, "2099-01-04"] } };
    },
  };
});

const { comportamientoDeRangos, RANGOS, TEXTO_DATOS_INSUFICIENTES } = await import("@/operar/hoja/rangos");
const { accion, DIAS_300, entradasDe, serieDePrecios } = await import("./apoyo.ficticio");

describe("rangos · el último día de la historia sin cierre propio", () => {
  const a = accion("FICTICIA-A", 10, serieDePrecios(DIAS_300, DIAS_300.map((_, j) => 1000 + j)));

  it("no lanza RangeError: los cinco rangos dicen «datos insuficientes» con el motivo SIN_CIERRE_FINAL", () => {
    expect(() => comportamientoDeRangos(entradasDe([a]), a)).not.toThrow();
    const r = comportamientoDeRangos(entradasDe([a]), a);
    for (const k of RANGOS) expect(r[k]).toEqual({ estado: "DATOS_INSUFICIENTES", rango: k, motivo: "SIN_CIERRE_FINAL", ruedas: 300, texto: TEXTO_DATOS_INSUFICIENTES });
  });
});
