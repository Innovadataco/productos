// La moneda de un decreto (DIV-USD): COP o USD, y el dólar se muestra tal cual, con su unidad, SIN convertir.
// Puro. Datos inventados.
import { describe, expect, it } from "vitest";
import { MONEDAS_DECRETO, NOTA_USD_SIN_CONVERTIR, dolares, esMonedaDecreto } from "@/datos-oficiales/decretos/moneda";

describe("moneda de un decreto", () => {
  it("solo COP y USD", () => {
    expect([...MONEDAS_DECRETO]).toEqual(["COP", "USD"]);
    expect(esMonedaDecreto("COP")).toBe(true);
    expect(esMonedaDecreto("USD")).toBe(true);
    for (const otra of ["EUR", "cop", "usd", "", " USD", null, undefined, 1]) expect(esMonedaDecreto(otra), String(otra)).toBe(false);
  });

  it("la nota que acompaña a todo monto en dólares", () => {
    expect(NOTA_USD_SIN_CONVERTIR).toBe("en USD, no se convierte");
  });
});

describe("dolares · «US$ 0,20», exacto y sin redondear", () => {
  it.each([
    ["0.2", "US$ 0,20"],
    ["0.20", "US$ 0,20"],
    ["0.123456", "US$ 0,123456"],
    ["1", "US$ 1,00"],
    ["1234.5", "US$ 1.234,50"],
    ["1234567.891", "US$ 1.234.567,891"],
    ["0.000317", "US$ 0,000317"],
    ["247.4", "US$ 247,40"],
  ])("%s → %s", (entrada, esperado) => {
    expect(dolares(entrada)).toBe(esperado);
  });

  it("un monto negativo lleva el signo delante y un texto que no es decimal da «—» (nunca «US$ 0»)", () => {
    expect(dolares("-3.5")).toBe("−US$ 3,50");
    for (const malo of ["", "abc", "1,5", "1e3", "NaN"]) expect(dolares(malo), malo).toBe("—");
  });
});

describe("dolares · bordes", () => {
  it("cero: «US$ 0,00», sin signo (también el cero negativo, que no existe en dinero)", () => {
    for (const cero of ["0", "0.0", "0.00", "0.000000", "-0", "-0.0", "-0.00"]) expect(dolares(cero), cero).toBe("US$ 0,00");
  });

  it("un valor enorme se agrupa de a miles y conserva todos sus dígitos (sin notación científica ni redondeo)", () => {
    expect(dolares("99999999999999.999999")).toBe("US$ 99.999.999.999.999,999999");
    expect(dolares("123456789012345678901234567890.5")).toBe("US$ 123.456.789.012.345.678.901.234.567.890,50");
  });

  it("los ceros a la izquierda se quitan; un cero entero se conserva", () => {
    expect(dolares("007.5")).toBe("US$ 7,50");
    expect(dolares("0000")).toBe("US$ 0,00");
    expect(dolares("000.250")).toBe("US$ 0,25");
    expect(dolares("-007.5")).toBe("−US$ 7,50");
  });
});
