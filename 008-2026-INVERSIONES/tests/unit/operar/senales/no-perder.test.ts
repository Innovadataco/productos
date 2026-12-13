// Señal 3 · precio para no perder (D-039 §1). Informativa, sin umbral. Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { equilibrioDeCompra } from "@/operar/decision/equilibrio";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import { alTickAnterior } from "@/bolsa/tick";
import { D, dosLados, SIN_COMISION, tarifaTrii } from "./apoyo/tarifas.ficticio";

describe("señal 3 · en la compra", () => {
  it("sale de equilibrioDeCompra: 100 a $ 15.200 con la forma de trii -> $ 15.500 (+1,97 %)", () => {
    const s = senalNoPerder({ lado: "COMPRA", cantidad: 100n, precio: D("15200"), tarifas: dosLados() });
    expect(s).toMatchObject({ clave: "no-perder", estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    expect(s.valor!.precio).toBe("15500");
    expect(D(s.valor!.distanciaPct).toDecimalPlaces(2).toString()).toBe("1.97");
  });
  it("es el mismo número que equilibrioDeCompra", () => {
    const r = equilibrioDeCompra({ cantidad: 37n, precioCompra: D("8430") }, dosLados());
    if (r.estado !== "CALCULADO") throw new Error("sin tarifa");
    const s = senalNoPerder({ lado: "COMPRA", cantidad: 37n, precio: D("8430"), tarifas: dosLados() });
    expect(s.valor!.precio).toBe(r.precioEquilibrio.toFixed());
  });
  it("sin comisión el equilibrio es el precio de la orden y la distancia es 0", () => {
    const s = senalNoPerder({ lado: "COMPRA", cantidad: 10n, precio: D("15200"), tarifas: dosLados(SIN_COMISION) });
    expect(s.valor!.precio).toBe("15200");
    expect(D(s.valor!.distanciaPct).isZero()).toBe(true);
  });
  it("sin la tarifa de un lado: SIN_DATO TARIFA", () => {
    const s = senalNoPerder({ lado: "COMPRA", cantidad: 10n, precio: D("15200"), tarifas: { COMPRA: tarifaTrii() } });
    expect(s).toMatchObject({ estado: "SIN_DATO", valor: null, motivoSinDato: "TARIFA", umbral: null });
  });
  it("una tarifa que se come todo el valor (>= 100 %) es SIN_DATO TARIFA_INVIABLE, no una excepción ni «tarifa que falta»", () => {
    const s = senalNoPerder({ lado: "COMPRA", cantidad: 10n, precio: D("15200"), tarifas: dosLados({ porcentaje: D("100"), ivaPct: D("0"), minimoPorOrden: D("0") }) });
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA_INVIABLE" });
  });
  it("cantidad o precio inválidos lanzan (defecto de quien llama)", () => {
    expect(() => senalNoPerder({ lado: "COMPRA", cantidad: 0n, precio: D("15200"), tarifas: dosLados() })).toThrow(RangeError);
    expect(() => senalNoPerder({ lado: "COMPRA", cantidad: 1n, precio: D("0"), tarifas: dosLados() })).toThrow(RangeError);
  });
});

describe("señal 3 · en la venta", () => {
  const venta = (costoConComision: string, cantidadTenida: bigint, cantidad: bigint, precio: string, tarifas = dosLados()) =>
    senalNoPerder({ lado: "VENTA", cantidad, precio: D(precio), tarifas, costo: { costoConComision: D(costoConComision), cantidad: cantidadTenida } });

  it("la cuenta del boceto: costo promedio 15.460 frente a 15.200 da +1,7 % (sin comisión de venta)", () => {
    const s = venta("1546000", 100n, 100n, "15200", dosLados(SIN_COMISION));
    expect(s.valor!.precio).toBe("15460");
    expect(D(s.valor!.distanciaPct).toDecimalPlaces(1).toString()).toBe("1.7");
  });
  it("la otra cuenta del boceto: 8.120 frente a 7.500 da 8,3 %", () => {
    const s = venta("812000", 100n, 100n, "7500", dosLados(SIN_COMISION));
    expect(s.valor!.precio).toBe("8120");
    expect(D(s.valor!.distanciaPct).toDecimalPlaces(1).toString()).toBe("8.3");
  });
  it("con la comisión de venta: costo $ 1.500.000 por 100 -> $ 15.160 (negativo frente a 15.200)", () => {
    const s = venta("1500000", 100n, 100n, "15200");
    expect(s.valor!.precio).toBe("15160");
    expect(D(s.valor!.distanciaPct).isNegative()).toBe(true);
    expect(D(s.valor!.distanciaPct).toDecimalPlaces(2).toString()).toBe("-0.26");
  });
  it("es el menor tick que recupera el costo y el anterior no (oráculo)", () => {
    const t = tarifaTrii("VENTA");
    const casos: ReadonlyArray<[string, bigint, bigint]> = [["1500000", 100n, 100n], ["777777", 53n, 29n], ["12345", 3n, 1n], ["98765432", 9000n, 7000n]];
    for (const [costo, tenida, q] of casos) {
      const s = venta(costo, tenida, q, "15200");
      const precio = D(s.valor!.precio);
      const costoLotes = D(costo).mul(q.toString()).div(tenida.toString());
      const neto = (p: typeof precio) => {
        const v = D(q.toString()).mul(p);
        return v.sub(desgloseConTarifa(v, t).total);
      };
      expect(neto(precio).gte(costoLotes)).toBe(true);
      expect(neto(alTickAnterior(precio.sub("0.0001"))).lt(costoLotes)).toBe(true);
    }
  });
  it("sin costo (null): SIN_DATO COSTO", () => {
    const s = senalNoPerder({ lado: "VENTA", cantidad: 10n, precio: D("15200"), tarifas: dosLados(), costo: null });
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "COSTO", valor: null });
  });
  it("costo 0 o sin acciones: SIN_DATO COSTO", () => {
    expect(venta("0", 10n, 10n, "15200").motivoSinDato).toBe("COSTO");
    expect(venta("1000", 0n, 10n, "15200").motivoSinDato).toBe("COSTO");
  });
  it("vende más acciones de las que tiene (150 sobre 100): SIN_DATO CANTIDAD_SOBRE_LO_TENIDO, sin precio inventado", () => {
    expect(venta("1500000", 100n, 150n, "15200")).toMatchObject({ estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "CANTIDAD_SOBRE_LO_TENIDO" });
  });
  it("sin tarifa de la venta: SIN_DATO TARIFA", () => {
    const s = venta("1500000", 100n, 100n, "15200", { COMPRA: tarifaTrii() });
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "TARIFA" });
  });
  it("la tarifa inviable (>= 100 %) es SIN_DATO TARIFA_INVIABLE, distinta de la tarifa que falta", () => {
    const s = venta("1500000", 100n, 100n, "15200", dosLados({ porcentaje: D("100"), ivaPct: D("0"), minimoPorOrden: D("0") }));
    expect(s.motivoSinDato).toBe("TARIFA_INVIABLE");
  });
});
