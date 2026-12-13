// D-039 · magnitud de la orden y cuentas a 40 cifras (security BAJO 3, typescript M3). Rojo primero. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { avisaConUmbral, exigirOrden, valorDeLaOrden } from "@/operar/senales/construir";
import { senalComision } from "@/operar/senales/comision";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { filaDe, FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const MENSAJE = new RangeError("Señal: la orden pasa la magnitud que se calcula exacta (cantidad × precio).");

describe("exigirOrden · tope de magnitud", () => {
  it("el valor de la orden en el borde (10^18) entra y un poco más lanza", () => {
    expect(exigirOrden(10n ** 18n, D("1")).cantidad).toBe(10n ** 18n);
    expect(exigirOrden(1n, D("1000000000000000000")).precio.toFixed()).toBe("1000000000000000000");
    expect(() => exigirOrden(10n ** 18n + 1n, D("1"))).toThrow(MENSAJE);
    expect(() => exigirOrden(10n ** 18n + 1n, D("1"))).toThrow(RangeError);
    expect(() => exigirOrden(2n, D("500000000000000000.5"))).toThrow(MENSAJE);
  });
  it("un precio de exponente enorme (1e300) lanza, no se escribe entero", () => {
    expect(() => exigirOrden(1n, D("1e300"))).toThrow(MENSAJE);
  });
  it("más de 20 cifras significativas en el precio o en la cantidad lanzan (el producto no cabría exacto en 40)", () => {
    expect(() => exigirOrden(1n, D("12345678901234567.8901"))).toThrow(MENSAJE);
    expect(() => exigirOrden(123456789012345678901n, D("0.000001"))).toThrow(MENSAJE);
    expect(exigirOrden(1n, D("12345678901234.123456")).precio.sd()).toBe(20);
  });
  it("el precio no tiene más decimales que la escala con que se guarda (6: Decimal(20,6) de precioLimite): 1e-300 lanza", () => {
    const mensaje = new RangeError("Señal: el precio tiene más decimales de los que se guardan (6).");
    expect(() => exigirOrden(1n, D("1e-300"))).toThrow(RangeError);
    expect(() => exigirOrden(1n, D("1e-300"))).toThrow(mensaje);
    expect(() => exigirOrden(1n, D("0.0000001"))).toThrow(mensaje);
    expect(exigirOrden(1n, D("0.000001")).precio.toFixed()).toBe("0.000001");
  });
});

describe("valorDeLaOrden y pct · con 40 cifras", () => {
  it("el valor de la orden es el producto exacto aunque pase de 20 cifras", () => {
    // 98765 × 12345678,12345678 = 1.219…e12 con 8 decimales: 21 cifras significativas. Cuenta de enteros: 98765 × 1234567812345678 ÷ 10^8.
    const entero = (98765n * 1234567812345678n).toString().padStart(9, "0");
    const esperado = `${entero.slice(0, -8)}.${entero.slice(-8)}`.replace(/0+$/, "");
    expect(entero.length).toBeGreaterThan(20);
    expect(valorDeLaOrden(98765n, D("12345678.12345678")).toFixed()).toBe(esperado);
  });
  it("el pct de la comisión trae más de 20 cifras significativas (se calcula a 40)", () => {
    const s = senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: FILA_FICTICIA });
    expect(s.valor!.pct.replace(/\D/g, "").replace(/^0+/, "").length).toBeGreaterThan(20);
    expect(D(s.valor!.pct).toDecimalPlaces(4).toString()).toBe("1.0052");
  });
});

const FILA_AL_100 = await filaDe({ comisionPctAviso: 100 });

describe("cantidadDesde y la señal comparan igual en el borde (20 y 40 cifras dan distinto)", () => {
  // Tarifa de comisión fija F = 1234567890123456,789 (sin porcentaje, mínimo ni IVA) y umbral 100 %: la comisión pasa del umbral si F > V.
  // V = 2 × 617283945061728,39448 = 1234567890123456,78896 (21 cifras): es F − 0,00004. En exacto V < F y la orden de 2 acciones PASA.
  // Con 20 cifras V se redondea a F, y «F ≤ V» diría que no pasa: el oráculo de cantidadDesde daba 2 mientras la señal en 2 avisaba.
  const F = "1234567890123456.789";
  const tarifas = { COMPRA: tarifaTrii("COMPRA", { porcentaje: D("0"), minimoPorOrden: D("0"), ivaPct: D("0"), fijoPorOrden: D(F) }) };
  const evaluar = (q: bigint) => senalComision({ lado: "COMPRA", cantidad: q, precio: D("617283945061728.39448"), tarifas, umbrales: FILA_AL_100 });
  it("la señal en 2 acciones avisa y en 3 no", () => {
    expect(evaluar(2n).estado).toBe("AVISO");
    expect(evaluar(3n).estado).toBe("SIN_AVISO");
  });
  it("cantidadDesde es 3, el primer q que la propia señal deja sin aviso (no 2)", () => {
    expect(evaluar(2n).valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: "3" });
  });
});

describe("avisaConUmbral · la comparación cabe con margen (80 cifras)", () => {
  it("umbral de 7 cifras por un denominador de 40: el producto (47 cifras) no se redondea", () => {
    // umbral 1,234567 × den (40 cifras) = den × 1234567 / 10^6. La medida es ese producto ÷ 100 MÁS 1e-30: en exacto es mayor y avisa;
    // con 40 cifras ambos lados se redondean al mismo valor y diría que no.
    const den = 1234567890123456789012345678901234567891n;
    const producto = (den * 1234567n).toString().padStart(9, "0");
    const numerador = `${producto.slice(0, -8)}.${producto.slice(-8)}${"0".repeat(21)}1`;
    expect(avisaConUmbral("comision", { numerador: D(numerador), denominador: D(den.toString()) }, D("1.234567"))).toBe(true);
    const igual = `${producto.slice(0, -8)}.${producto.slice(-8)}`;
    expect(avisaConUmbral("comision", { numerador: D(igual), denominador: D(den.toString()) }, D("1.234567"))).toBe(false);
  });
});
