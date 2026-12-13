// Señal 4 · ganancia real al vender (D-039 §1). Informativa, sin umbral. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { resultadoDeVenta } from "@/operar/decision/equilibrio";
import { senalGananciaReal } from "@/operar/senales/ganancia-real";
import type { SenalGananciaReal, ValorGananciaReal } from "@/operar/senales/tipos";
import { D, dosLados, SIN_COMISION, tarifaTrii } from "./apoyo/tarifas.ficticio";

/** El valor de una venta calculada (aplica: true); si no lo es, la prueba falla aquí. */
const aplica = (s: SenalGananciaReal): Extract<ValorGananciaReal, { aplica: true }> => {
  if (s.valor === null || !s.valor.aplica) throw new Error("la señal no trae valor de venta");
  return s.valor;
};
const venta = (costoConComision: string, tenida: bigint, q: bigint, precio: string, tarifas = dosLados()) =>
  senalGananciaReal({ lado: "VENTA", cantidad: q, precio: D(precio), tarifas, costo: { costoConComision: D(costoConComision), cantidad: tenida } });

describe("señal 4 · en la venta", () => {
  it("la cuenta del boceto: 2.421.100 netos menos 2.235.000 de costo = 186.100", () => {
    const s = venta("2235000", 100n, 100n, "24211", dosLados(SIN_COMISION));
    expect(s).toMatchObject({ clave: "ganancia-real", estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    expect(s.valor).toMatchObject({ aplica: true, recibeNeto: "2421100", costoDeLoVendido: "2235000", costoPromedio: "22350", ganancia: "186100" });
  });
  it("con comisión: 100 a $ 15.200, costo $ 1.500.000 -> neto 1.505.125, ganancia 5.125", () => {
    const s = venta("1500000", 100n, 100n, "15200");
    expect(s.valor).toMatchObject({ recibeNeto: "1505125", ganancia: "5125", costoPromedio: "15000" });
  });
  it("una pérdida sale negativa", () => {
    const s = venta("1600000", 100n, 100n, "15200");
    expect(aplica(s).ganancia).toBe("-94875");
    expect(s.estado).toBe("INFORMATIVA");
  });
  it("vende menos de lo que tiene: el costo es el de las acciones vendidas (cantidad x promedio)", () => {
    const s = venta("3000000", 200n, 100n, "15200");
    expect(s.valor).toMatchObject({ costoDeLoVendido: "1500000", costoPromedio: "15000", ganancia: "5125" });
  });
  it("con un promedio que no termina el costo de lo vendido sigue exacto (Q x costo / tenidas)", () => {
    const s = venta("1000", 3n, 3n, "400", dosLados(SIN_COMISION));
    expect(aplica(s).costoDeLoVendido).toBe("1000");
    expect(aplica(s).ganancia).toBe("200");
  });
  it("coincide con resultadoDeVenta (neto) menos el costo", () => {
    const r = resultadoDeVenta({ cantidad: 37n, precioVenta: D("8430"), costoDeLotes: D("300000") }, dosLados());
    if (r.estado !== "CALCULADO") throw new Error("sin tarifa");
    const s = venta("300000", 37n, 37n, "8430");
    expect(aplica(s).recibeNeto).toBe(r.recibidoNeto.toFixed());
    expect(aplica(s).ganancia).toBe(r.gananciaRealizada.toFixed());
  });
  it("sin costo: SIN_DATO COSTO", () => {
    const s = senalGananciaReal({ lado: "VENTA", cantidad: 10n, precio: D("15200"), tarifas: dosLados(), costo: null });
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "COSTO", valor: null });
  });
  it("sin acciones o costo 0: SIN_DATO COSTO", () => {
    expect(venta("0", 10n, 10n, "15200").motivoSinDato).toBe("COSTO");
    expect(venta("1000", 0n, 10n, "15200").motivoSinDato).toBe("COSTO");
  });
  it("vende más acciones de las que tiene (150 sobre 100): SIN_DATO CANTIDAD_SOBRE_LO_TENIDO, sin cifras inventadas", () => {
    expect(venta("1500000", 100n, 150n, "15200")).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "CANTIDAD_SOBRE_LO_TENIDO" });
  });
  it("vende exactamente lo que tiene (100 sobre 100): sigue calculando", () => {
    expect(venta("1500000", 100n, 100n, "15200").estado).toBe("INFORMATIVA");
  });
  it("sin la tarifa de un lado: SIN_DATO TARIFA", () => {
    expect(venta("1500000", 100n, 100n, "15200", { VENTA: tarifaTrii("VENTA") })).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA" });
  });
  it("cantidad o precio inválidos lanzan", () => {
    expect(() => venta("1500000", 100n, 0n, "15200")).toThrow(RangeError);
    expect(() => venta("1500000", 100n, 1n, "0")).toThrow(RangeError);
  });
});

describe("señal 4 · en la compra", () => {
  it("no aplica: INFORMATIVA con el código NO_APLICA_EN_COMPRA (no un texto de pantalla), nunca SIN_DATO", () => {
    const s = senalGananciaReal({ lado: "COMPRA", cantidad: 10n, precio: D("15200"), tarifas: {} });
    expect(s).toMatchObject({ estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    expect(s.valor).toEqual({ aplica: false, nota: "NO_APLICA_EN_COMPRA" });
  });
});
