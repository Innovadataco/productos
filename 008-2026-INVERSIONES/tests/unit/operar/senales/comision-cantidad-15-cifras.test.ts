// E3' T5a · parte 2 · (d) el borde del dominio de `cantidadDesde` (security: comision.ts:41-55). Lo que se guarda en `cantidadDesde.cantidad` cabe en 15 cifras (formas-valor.ts, ENTERO_CANTIDAD_DESDE):
// con los extremos que admiten los rangos (el precio mínimo de 6 decimales, el cargo máximo de la tarifa y el umbral mínimo o un paso sobre la pendiente) la forma cerrada da una cantidad de 17 a 21 cifras.
// Decisión de producto (Fábrica): cuando la cantidad no cabe en 15 cifras, el dominio dice NUNCA_BAJA y no guarda una cantidad que la fila rechazaría. Rojo primero. Datos INVENTADOS.
import { describe, expect, it } from "vitest";
import { senalComision, CIFRAS_CANTIDAD_DESDE } from "@/operar/senales/comision";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

/** Sin porcentaje, sin IVA y sin fijo: solo el mínimo por orden (el mayor que admite la tarifa: menos de 100.000.000). */
const SOLO_MINIMO = { porcentaje: D("0"), ivaPct: D("0"), fijoPorOrden: D("0"), minimoPorOrden: D("99999999") };
const cantidadDe = async (precio: string, umbralPct: number, cambios: Parameters<typeof tarifaTrii>[1]) => {
  const s = senalComision({ lado: "COMPRA", cantidad: 1n, precio: D(precio), tarifas: { COMPRA: tarifaTrii("COMPRA", cambios) }, umbrales: await filaDe({ comisionPctAviso: umbralPct }) });
  if (s.estado === "SIN_DATO") throw new Error(`estado inesperado ${s.estado}`);
  return s.valor.cantidadDesde;
};

describe("señal 2 · cantidadDesde en el borde de las 15 cifras", () => {
  it("la constante son 15 cifras", () => {
    expect(CIFRAS_CANTIDAD_DESDE).toBe(15);
  });
  it("control positivo: una cantidad de 15 cifras se queda como DESDE (99999999 / (0,1 % × 0,0001) = 999999990000000)", async () => {
    const c = await cantidadDe("0.0001", 0.1, SOLO_MINIMO);
    expect(c).toEqual({ tipo: "DESDE", cantidad: "999999990000000" });
  });
  it("una cantidad de 16 cifras (precio 0,00009) da NUNCA_BAJA, no una cantidad que la fila rechazaría", async () => {
    expect(await cantidadDe("0.00009", 0.1, SOLO_MINIMO)).toEqual({ tipo: "NUNCA_BAJA" });
  });
  it("el precio mínimo (0,000001) con el mínimo por orden máximo y el umbral mínimo: 17 cifras dan NUNCA_BAJA", async () => {
    expect(await cantidadDe("0.000001", 0.1, SOLO_MINIMO)).toEqual({ tipo: "NUNCA_BAJA" });
  });
  it("el umbral un paso sobre la pendiente de la tarifa (0,0999 % de la tarifa contra 0,1 %) con el cargo fijo máximo y el precio mínimo: 21 cifras dan NUNCA_BAJA", async () => {
    const c = await cantidadDe("0.000001", 0.1, { porcentaje: D("0.0999"), ivaPct: D("0"), fijoPorOrden: D("99999999"), minimoPorOrden: D("0") });
    expect(c).toEqual({ tipo: "NUNCA_BAJA" });
  });
  it("control: con una tarifa y un precio de uso corriente, la cantidad sigue siendo DESDE y de pocas cifras", async () => {
    const c = await cantidadDe("2205", 1, {});
    expect(c.tipo).toBe("DESDE");
    if (c.tipo === "DESDE") expect(c.cantidad.length).toBeLessThanOrEqual(CIFRAS_CANTIDAD_DESDE);
  });
});
