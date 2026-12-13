// Lo pagado (neto, últimos 12 meses) y la rentabilidad por dividendo = neto 12 m ÷ costo. Decimal exacto; costo cero da null (ni 0 ni infinito);
// la fracción de escisión no cuenta. Especies, pagos y costos inventados (FICTICIA-*), fechas de 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { MESES_PAGADO, pagadoNeto } from "@/dividendos/pagado";
import { rentabilidades } from "@/dividendos/rentabilidad";
import type { PagoCobrado } from "@/dividendos/tipos";

const D = (v: string | number) => new Prisma.Decimal(v);
const HOY = new Date("2027-07-01T00:00:00Z");
const pago = (instrumentoId: string, fechaPago: string, monto: string, tipo = "ORDINARIO"): PagoCobrado => ({ instrumentoId, tipo, fechaPago: new Date(`${fechaPago}T00:00:00Z`), montoNeto: D(monto) });

describe("pagadoNeto · la ventana de 12 meses (hoy − 12 meses, hoy]", () => {
  it("la ventana son 12 meses", () => {
    expect(MESES_PAGADO).toBe(12);
  });

  it("suma por especie, cuenta los pagos, da el último pago y el neto total; las especies van por id", () => {
    const r = pagadoNeto([pago("B", "2027-03-16", "24000"), pago("A", "2027-03-29", "20000.10"), pago("A", "2026-12-14", "15199.90")], HOY);
    expect(r.porEspecie.map((e) => [e.instrumentoId, e.pagos, e.ultimoPago, e.neto.toString()])).toEqual([
      ["A", 2, "2027-03-29", "35200"],
      ["B", 1, "2027-03-16", "24000"],
    ]);
    expect(r.netoTotal.toString()).toBe("59200");
    expect(r.pagosTotal).toBe(3);
  });

  it("el borde: el pago de hace exactamente 12 meses NO entra; el del día siguiente sí; el de hoy sí; el de mañana no", () => {
    const r = pagadoNeto([pago("A", "2026-07-01", "1"), pago("A", "2026-07-02", "10"), pago("A", "2027-07-01", "100"), pago("A", "2027-07-02", "1000")], HOY);
    expect(r.porEspecie[0]!.neto.toString()).toBe("110");
    expect(r.porEspecie[0]!.pagos).toBe(2);
  });

  it("el 29 de febrero: con hoy = 29-feb-2028 la ventana empieza después del 28-feb-2027", () => {
    const hoy = new Date("2028-02-29T00:00:00Z");
    const r = pagadoNeto([pago("A", "2027-02-28", "1"), pago("A", "2027-03-01", "10")], hoy);
    expect(r.netoTotal.toString()).toBe("10");
  });

  it("la fracción de escisión no es un dividendo en dinero: no cuenta, ni en el neto ni en el número de pagos", () => {
    const r = pagadoNeto([pago("A", "2027-03-29", "100"), pago("A", "2027-04-01", "5", "FRACCION_ESCISION")], HOY);
    expect(r.netoTotal.toString()).toBe("100");
    expect(r.pagosTotal).toBe(1);
  });

  it("sin pagos en la ventana: sin especies y ceros (no inventa filas)", () => {
    const r = pagadoNeto([pago("A", "2020-01-01", "100")], HOY);
    expect(r).toEqual({ porEspecie: [], netoTotal: D(0), pagosTotal: 0 });
    expect(pagadoNeto([], HOY).porEspecie).toEqual([]);
  });

  it("aritmética decimal exacta (0,1 + 0,2 = 0,3) y no muta la entrada", () => {
    const entrada = [pago("A", "2027-03-01", "0.1"), pago("A", "2027-03-02", "0.2")];
    const copia = JSON.stringify(entrada);
    expect(pagadoNeto(entrada, HOY).netoTotal.toString()).toBe("0.3");
    expect(JSON.stringify(entrada)).toBe(copia);
  });

  it("muchos pagos (10.000) en un instante razonable", () => {
    const muchos = Array.from({ length: 10_000 }, (_, i) => pago(`E${i % 50}`, "2027-03-01", "1"));
    const r = pagadoNeto(muchos, HOY);
    expect(r.pagosTotal).toBe(10_000);
    expect(r.netoTotal.toString()).toBe("10000");
    expect(r.porEspecie).toHaveLength(50);
  });
});

describe("rentabilidades · neto 12 m ÷ costo", () => {
  const pagos = [pago("A", "2027-03-29", "35200"), pago("B", "2027-03-16", "24000"), pago("C", "2027-06-05", "12000")];
  const costos = new Map([["A", D("8000000")], ["B", D("5100000")], ["C", D("3000000")]]);

  it("por especie: fracción exacta y porcentaje con 2 decimales (mitad hacia arriba); del portafolio: la suma de netos ÷ la suma de costos", () => {
    const r = rentabilidades(pagadoNeto(pagos, HOY), costos);
    expect(r.porEspecie.map((e) => [e.instrumentoId, e.pct?.toString()])).toEqual([["A", "0.44"], ["B", "0.47"], ["C", "0.4"]]);
    expect(r.porEspecie[0]!.fraccion?.toString()).toBe("0.0044");
    expect(r.portafolio).toMatchObject({ especies: 3, sinPosicion: 0 });
    expect(r.portafolio.neto.toString()).toBe("71200");
    expect(r.portafolio.costo.toString()).toBe("16100000");
    expect(r.portafolio.pct?.toString()).toBe("0.44");
  });

  it("el porcentaje redondea la mitad hacia arriba: 0,445 % sube a 0,45 %", () => {
    const r = rentabilidades(pagadoNeto([pago("A", "2027-03-29", "890")], HOY), new Map([["A", D("200000")]]));
    expect(r.porEspecie[0]!.pct?.toString()).toBe("0.45");
    expect(r.portafolio.pct?.toString()).toBe("0.45");
  });

  it("costo cero o negativo: null (ni 0 ni infinito), y esa especie no entra en el portafolio, que lo dice con sinPosicion", () => {
    const r = rentabilidades(pagadoNeto(pagos, HOY), new Map([["A", D("8000000")], ["B", D(0)], ["C", D("-5")]]));
    const por = Object.fromEntries(r.porEspecie.map((e) => [e.instrumentoId, e]));
    expect(por.B!.fraccion).toBeNull();
    expect(por.B!.pct).toBeNull();
    expect(por.C!.pct).toBeNull();
    expect(r.portafolio).toMatchObject({ especies: 1, sinPosicion: 2 });
    expect(r.portafolio.neto.toString()).toBe("35200");
    expect(r.portafolio.costo.toString()).toBe("8000000");
  });

  it("una especie con posición y sin pagos en la ventana tiene 0 %, no null; una sin posición ni pagos no aparece", () => {
    const r = rentabilidades(pagadoNeto([], HOY), new Map([["A", D("1200000")], ["X", D(0)]]));
    expect(r.porEspecie.map((e) => [e.instrumentoId, e.pct?.toString()])).toEqual([["A", "0"]]);
    expect(r.portafolio.pct?.toString()).toBe("0");
  });

  it("sin ninguna posición: el portafolio es null (no 0 ni NaN)", () => {
    const r = rentabilidades(pagadoNeto(pagos, HOY), new Map());
    expect(r.portafolio).toMatchObject({ fraccion: null, pct: null, especies: 0, sinPosicion: 3 });
    expect(r.porEspecie.every((e) => e.pct === null)).toBe(true);
  });

  it("un pago enorme frente a un costo chico no se corta: el porcentaje supera 1 y el dial lo acotará, el texto dirá el valor real", () => {
    const r = rentabilidades(pagadoNeto([pago("A", "2027-03-29", "200000")], HOY), new Map([["A", D("10000000")]]));
    expect(r.porEspecie[0]!.pct?.toString()).toBe("2");
  });

  it("no muta lo que recibe", () => {
    const p = pagadoNeto(pagos, HOY);
    const copia = JSON.stringify(p);
    rentabilidades(p, costos);
    expect(JSON.stringify(p)).toBe(copia);
  });
});
