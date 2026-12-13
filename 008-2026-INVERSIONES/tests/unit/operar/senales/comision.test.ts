// Señal 2 · peso de la comisión (D-039 §1). Rojo primero. Oráculo: desgloseConTarifa. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { senalComision } from "@/operar/senales/comision";
import { desgloseConTarifa } from "@/operar/simulador/tarifa";
import type { TarifaSimulada } from "@/operar/simulador/tipos";
import { D, dosLados, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

const UMBRAL = D("1");
// E3' T3 (A6): la fila sale del lector (doble), así que `evaluar` es asíncrona.
const evaluar = async (q: bigint, precio: string, tarifa: TarifaSimulada | undefined, umbral = UMBRAL, lado: "COMPRA" | "VENTA" = "COMPRA") =>
  senalComision({ lado, cantidad: q, precio: D(precio), tarifas: tarifa === undefined ? {} : { [lado]: tarifa }, umbrales: await filaDe({ comisionPctAviso: umbral.toNumber() }) });

/** El menor q con pct(q) <= umbral, a fuerza bruta con el oráculo (nada de forma cerrada). */
function menorQBruto(precio: string, t: TarifaSimulada, umbral: Prisma.Decimal, tope = 200_000): bigint | null {
  for (let q = 1n; q <= BigInt(tope); q++) {
    const v = D(q.toString()).mul(precio);
    if (desgloseConTarifa(v, t).total.mul(100).lte(umbral.mul(v))) return q;
  }
  return null;
}
import type { Prisma } from "@prisma/client";

describe("señal 2 · comisión · el borde exacto (tarifa con la forma de trii a $ 15.100)", () => {
  const t = tarifaTrii();
  it("98 acciones pasan del 1 %: aviso en rojo, 1,0052 %, y baja desde 99", async () => {
    const s = await evaluar(98n, "15100", t);
    expect(s.estado).toBe("AVISO");
    expect(s.color).toBe("ROJO");
    expect(D(s.valor!.pct).toDecimalPlaces(4).toString()).toBe("1.0052");
    expect(s.valor!.total).toBe("14875");
    expect(s.valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: "99" });
    expect(s.umbral).toEqual({ clave: "comision", valor: "1", unidad: "%" });
  });
  it("99 acciones no pasan (0,99505 %): sin aviso, neutro, y el umbral sigue a la vista", async () => {
    const s = await evaluar(99n, "15100", t);
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.color).toBe("NEUTRO");
    expect(D(s.valor!.pct).toDecimalPlaces(5).toString()).toBe("0.99505");
    expect(s.umbral).toEqual({ clave: "comision", valor: "1", unidad: "%" });
    expect(s.motivoSinDato).toBeNull();
  });
  it("la cantidad desde la que baja coincide con la fuerza bruta (98 -> 99, 97 -> 99)", async () => {
    expect(menorQBruto("15100", t, UMBRAL)).toBe(99n);
    expect((await evaluar(97n, "15100", t)).valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: "99" });
  });
  it("a $ 15.200 el borde está en 97/98", async () => {
    expect((await evaluar(97n, "15200", t)).estado).toBe("AVISO");
    expect((await evaluar(98n, "15200", t)).estado).toBe("SIN_AVISO");
    expect((await evaluar(97n, "15200", t)).valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: "98" });
  });
});

describe("señal 2 · comisión · estricto: la igualdad exacta no avisa", () => {
  const exacta = tarifaTrii("COMPRA", { porcentaje: D("1"), minimoPorOrden: D("0"), ivaPct: D("0") });
  it("pct = 1 % exacto con umbral 1 % no avisa", async () => {
    const s = await evaluar(10n, "1000", exacta);
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: "1" });
  });
  it("un poco sobre el umbral avisa", async () => {
    expect((await evaluar(10n, "1000", exacta, D("0.9999"))).estado).toBe("AVISO");
  });
  it("igualdad exacta con un fijo > 0 nunca baja (sería siempre mayor)", async () => {
    const conFijo = tarifaTrii("COMPRA", { porcentaje: D("1"), minimoPorOrden: D("0"), ivaPct: D("0"), fijoPorOrden: D("100") });
    const s = await evaluar(10n, "1000", conFijo);
    expect(s.estado).toBe("AVISO");
    expect(s.valor!.cantidadDesde).toEqual({ tipo: "NUNCA_BAJA" });
  });
});

describe("señal 2 · comisión · nunca baja", () => {
  it("la parte proporcional con IVA ya pasa el umbral: nunca baja", async () => {
    const s = await evaluar(1000n, "1000", tarifaTrii("COMPRA", { porcentaje: D("0.9"), minimoPorOrden: D("0") }));
    expect(s.estado).toBe("AVISO"); // 0,9 % x 1,19 = 1,071 %
    expect(s.valor!.cantidadDesde).toEqual({ tipo: "NUNCA_BAJA" });
  });
  it("un otro cargo en porcentaje que lleva el total al umbral también", async () => {
    const t = tarifaTrii("COMPRA", { porcentaje: D("0.25"), minimoPorOrden: D("0"), ivaPct: D("0"), otrosCargos: [{ nombre: "x", tipo: "PCT", valor: D("0.8") }] });
    expect((await evaluar(10n, "1000", t)).valor!.cantidadDesde).toEqual({ tipo: "NUNCA_BAJA" });
  });
});

describe("señal 2 · comisión · cambio de tramo (cuál rama manda)", () => {
  it("manda el mínimo por orden", async () => {
    const t = tarifaTrii("COMPRA", { fijoPorOrden: D("50"), ivaPct: D("0"), porcentaje: D("0.25"), minimoPorOrden: D("12500") });
    const u = D("0.5");
    const s = await evaluar(10n, "1000", t, u);
    expect(s.valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: String(menorQBruto("1000", t, u)) });
  });
  it("manda la rama proporcional cuando el umbral queda apenas sobre su pendiente", async () => {
    const t = tarifaTrii("COMPRA", { fijoPorOrden: D("50"), ivaPct: D("0"), porcentaje: D("0.25"), minimoPorOrden: D("12500") });
    const u = D("0.2501");
    const esperado = menorQBruto("1000", t, u);
    expect(esperado).not.toBeNull();
    expect((await evaluar(10n, "1000", t, u)).valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: String(esperado) });
  });
});

describe("señal 2 · comisión · propiedad contra el oráculo", () => {
  it("la cantidad desde la que baja es el menor q que cumple, para tarifas y precios variados", async () => {
    let semilla = 12345;
    const azar = (max: number): number => {
      semilla = (semilla * 1103515245 + 12345) % 2 ** 31;
      return semilla % max;
    };
    for (let i = 0; i < 40; i++) {
      const t = tarifaTrii("COMPRA", {
        porcentaje: D(String(azar(40) / 100)),
        minimoPorOrden: D(String(azar(20000))),
        fijoPorOrden: D(String(azar(3) === 0 ? azar(500) : 0)),
        ivaPct: D(String(azar(20))),
      });
      const precio = String(100 + azar(30000));
      const umbral = D(String(0.5 + azar(300) / 100));
      const q = BigInt(1 + azar(200));
      const esperado = menorQBruto(precio, t, umbral, 5_000);
      const s = await evaluar(q, precio, t, umbral);
      if (esperado === null) {
        // Sin solución dentro del tope: o nunca baja, o baja pasado el tope (nunca antes que la fuerza bruta).
        const c = s.valor!.cantidadDesde;
        if (c.tipo === "DESDE") expect(BigInt(c.cantidad) > 5_000n).toBe(true);
      } else {
        expect(s.valor!.cantidadDesde).toEqual({ tipo: "DESDE", cantidad: esperado.toString() });
      }
    }
  });
});

describe("señal 2 · comisión · sin dato y bordes de entrada", () => {
  it("sin la tarifa del lado: SIN_DATO con motivo TARIFA, sin valor, y el umbral a la vista", async () => {
    const s = await evaluar(98n, "15100", undefined);
    expect(s).toMatchObject({ estado: "SIN_DATO", color: "NEUTRO", valor: null, motivoSinDato: "TARIFA", umbral: { valor: "1", unidad: "%" } });
  });
  it("hay tarifa de la compra pero la orden es una venta: SIN_DATO, nunca la estimación", async () => {
    const s = senalComision({ lado: "VENTA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: await filaDe() });
    expect(s.estado).toBe("SIN_DATO");
  });
  it("usa la tarifa del lado de la orden (venta)", async () => {
    const tarifas = dosLados();
    const s = senalComision({ lado: "VENTA", cantidad: 98n, precio: D("15100"), tarifas, umbrales: await filaDe() });
    expect(s.estado).toBe("AVISO");
  });
  it("el umbral con muchos decimales viaja exacto (sin notación científica)", async () => {
    expect((await evaluar(99n, "15100", tarifaTrii(), D("0.0000001"))).umbral).toEqual({ clave: "comision", valor: "0.0000001", unidad: "%" });
  });
  it.each([
    ["cantidad 0", 0n, "15100", "1"],
    ["cantidad negativa", -1n, "15100", "1"],
    ["precio 0", 10n, "0", "1"],
    ["precio negativo", 10n, "-5", "1"],
    ["umbral negativo", 10n, "15100", "-1"],
  ])("%s es un defecto de quien llama: lanza", async (_n, q, p, u) => {
    await expect(evaluar(q, p, tarifaTrii(), D(u))).rejects.toThrow(RangeError);
  });
  it("umbral que no es number lanza", async () => {
    const fila = await filaDe({ comisionPctAviso: undefined });
    expect(() => senalComision({ lado: "COMPRA", cantidad: 1n, precio: D(1), tarifas: {}, umbrales: fila })).toThrow(RangeError);
  });
  it("los montos viajan como texto decimal, nunca number", async () => {
    const s = await evaluar(98n, "15100", tarifaTrii());
    expect(typeof s.valor!.total).toBe("string");
    expect(typeof s.valor!.pct).toBe("string");
  });
});
