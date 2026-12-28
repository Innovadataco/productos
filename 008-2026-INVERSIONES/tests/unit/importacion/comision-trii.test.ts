// INV-SPEC-28 · la regla pura de la comisión que Trii descuenta de cada dividendo. Todas las cifras son inventadas.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { comisionEstimadaTrii, ErrorComisionTrii, MINIMO_COP, PORCENTAJE } from "@/importacion/trii/comision-trii";

const D = (v: string | number) => new Prisma.Decimal(v);
const estima = (valor: string | number) => comisionEstimadaTrii(D(valor), "COP");

describe("constantes de la regla", () => {
  it("el porcentaje es 1,19 % y el mínimo 238 pesos", () => {
    expect(PORCENTAJE.toString()).toBe("0.0119");
    expect(MINIMO_COP.toString()).toBe("238");
  });
});

describe("comisionEstimadaTrii · el descuento", () => {
  it("un valor chico paga el mínimo, no el porcentaje (mata max→min y mínimo→0)", () => {
    expect(estima(10000)).toEqual({ estima: true, descuento: D(238) });
  });

  it("un valor grande paga el porcentaje, no el mínimo (mata max→min y 0,0119→0,119)", () => {
    const r = estima(100000);
    expect(r).toEqual({ estima: true, descuento: D(1190) });
  });

  it.each([
    ["un centavo bajo el borde", "19999.99", "238"],
    ["el borde exacto: el 1,19 % es justo el mínimo", "20000", "238"],
    ["un centavo sobre el borde", "20000.01", "238"],
  ])("%s (%s) descuenta %s", (_caso, valor, esperado) => {
    const r = estima(valor);
    expect(r.estima && r.descuento.toString()).toBe(esperado);
  });

  it.each([
    ["el redondeo aún no alcanza 238,5 → sigue en 238", "20042.01", "238"],
    ["el redondeo pasa 238,5 → 239 (el porcentaje ya manda sobre el mínimo)", "20042.02", "239"],
  ])("el borde donde el porcentaje redondeado supera el mínimo: %s", (_caso, valor, esperado) => {
    const r = estima(valor);
    expect(r.estima && r.descuento.toString()).toBe(esperado);
  });

  it("redondea al peso con MITAD ARRIBA: un empate exacto sube (mata el redondeo a la baja y el par)", () => {
    // 35000 × 0,0119 = 416,5 exacto → 417 (el redondeo al par daría 416).
    const r = estima(35000);
    expect(r.estima && r.descuento.toString()).toBe("417");
  });

  it("una fracción de peso por debajo de la mitad baja y por encima sube (mata el techo y el redondeo a la baja)", () => {
    const abajo = estima("100010"); // 1190,119 → 1190
    const arriba = estima("100050"); // 1190,595 → 1191
    expect(abajo.estima && abajo.descuento.toString()).toBe("1190");
    expect(arriba.estima && arriba.descuento.toString()).toBe("1191");
  });

  it("el descuento sale entero, sin decimales", () => {
    const r = estima("123456.78");
    expect(r.estima && Number.isInteger(r.descuento.toNumber())).toBe(true);
  });

  it("no cambia el valor recibido (inmutable)", () => {
    const valor = D("50000.5");
    estima(valor.toString());
    comisionEstimadaTrii(valor, "COP");
    expect(valor.toString()).toBe("50000.5");
  });
});

describe("comisionEstimadaTrii · cuándo no estima", () => {
  it.each(["238", "237.99", "100", "0.01"])("un valor de %s no supera el mínimo: no estima", (valor) => {
    expect(estima(valor)).toEqual({ estima: false, motivo: "NO_SUPERA_MINIMO" });
  });

  it("238,01 sí estima: el descuento (238) todavía es menor que el valor", () => {
    expect(estima("238.01")).toEqual({ estima: true, descuento: D(238) });
  });

  it.each(["0", "-5", "-10000"])("un valor de %s (cero o negativo) no estima nunca", (valor) => {
    expect(estima(valor)).toEqual({ estima: false, motivo: "NO_SUPERA_MINIMO" });
  });

  it("un descuento que consume todo el valor no deja un neto en cero o negativo: nunca estima si descuento ≥ valor", () => {
    for (const valor of ["238", "239", "300", "20000", "25000"]) {
      const r = estima(valor);
      if (r.estima) expect(D(valor).minus(r.descuento).gt(0)).toBe(true);
    }
  });
});

describe("comisionEstimadaTrii · moneda", () => {
  it("una moneda que no es COP falla con MONEDA_NO_COP (nunca aplica la regla en pesos a otra moneda)", () => {
    expect(() => comisionEstimadaTrii(D(10000), "USD")).toThrowError(ErrorComisionTrii);
    expect(() => comisionEstimadaTrii(D(10000), "USD")).toThrowError(expect.objectContaining({ codigo: "MONEDA_NO_COP" }));
  });

  it.each(["", "cop", "EUR"])("la moneda «%s» tampoco es COP", (moneda) => {
    expect(() => comisionEstimadaTrii(D(10000), moneda)).toThrowError(expect.objectContaining({ codigo: "MONEDA_NO_COP" }));
  });

  it("la moneda se revisa aunque el valor no supere el mínimo", () => {
    expect(() => comisionEstimadaTrii(D(100), "USD")).toThrowError(expect.objectContaining({ codigo: "MONEDA_NO_COP" }));
  });
});
