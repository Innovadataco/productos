// INV-SPEC-18 · F1 (ROJO) · los estados de un movimiento esperado y el redondeo a centavos.
// Estados que se guardan: ESPERADO, SIN_DERECHO, ANULADO, REVISAR («vencido» NO se guarda: es una condición de lectura). Un decreto anulado es ANULADO
// (montos nulos); dos vigentes de la misma clave son un decreto repetido (REVISAR / DECRETO_REPETIDO); con versiones cuenta la vigente. Los montos
// son exactos (Decimal, nunca Float) y se redondean a centavos mitad hacia arriba.
import { describe, expect, it } from "vitest";
import { calcularEsperado } from "@/esperados/calculo";
import { aCentavos } from "@/esperados/montos";
import { ESTADOS_ESPERADO } from "@/esperados/tipos";
import { D, F, aprendida, compra, decreto, entrada } from "./apoyo";

describe("estados", () => {
  it("un decreto vigente con acciones es ESPERADO: valor × cantidad, sin retención conocida (SIN_DATO) el neto es el bruto", () => {
    const e = calcularEsperado(entrada());
    expect(e.estado).toBe("ESPERADO");
    expect([e.cantidad, e.bruto?.toFixed(2), e.brutoCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual([100n, "1050.00", "1050.00", "1050.00"]);
    expect([e.decretoId, e.decretoVersion, e.tipoDividendo, e.cuota, e.monedaDecreto]).toEqual(["fict-decreto-1", 1, "ORDINARIO", 1, "COP"]);
  });

  it("los estados guardados son exactamente cuatro, y «vencido» no es uno de ellos", () => {
    expect([...ESTADOS_ESPERADO]).toEqual(["ESPERADO", "SIN_DERECHO", "ANULADO", "REVISAR"]);
    // Con el pago ya pasado (hoy > fechaPago) sigue ESPERADO: vencer es una condición de lectura.
    expect(calcularEsperado(entrada({ hoy: new Date("2029-01-01T00:00:00Z") })).estado).toBe("ESPERADO");
  });

  it("un decreto anulado es ANULADO, con todos los montos nulos (aunque haya acciones)", () => {
    const anulado = decreto({ id: "fict-decreto-1b", version: 2, anulada: true });
    const e = calcularEsperado(entrada({ decretos: [decreto({ reemplazadoEn: new Date("2028-03-01T10:00:00Z") }), anulado] }));
    expect(e.estado).toBe("ANULADO");
    expect([e.bruto, e.brutoCop, e.retencionCop, e.netoCop]).toEqual([null, null, null, null]);
    expect(e.decretoVersion).toBe(2);
  });

  it("dos decretos vigentes de la misma clave son un decreto repetido: REVISAR con motivo DECRETO_REPETIDO", () => {
    const e = calcularEsperado(entrada({ decretos: [decreto({ id: "fict-decreto-1" }), decreto({ id: "fict-decreto-2" })] }));
    expect(e.estado).toBe("REVISAR");
    expect(e.motivo).toBe("DECRETO_REPETIDO");
  });

  it("con versiones, la versión usada es la vigente: ni la retirada ni la más vieja", () => {
    const v1 = decreto({ id: "fict-decreto-1", version: 1, valorPorAccion: D("10.5"), reemplazadoEn: new Date("2028-03-01T10:00:00Z") });
    const v2 = decreto({ id: "fict-decreto-1b", version: 2, valorPorAccion: D("12"), fechaPago: new Date("2028-03-18T00:00:00Z") });
    const e = calcularEsperado(entrada({ decretos: [v1, v2] }));
    expect([e.estado, e.decretoId, e.decretoVersion]).toEqual(["ESPERADO", "fict-decreto-1b", 2]);
    expect(e.valorPorAccion.toFixed(2)).toBe("12.00");
    expect(e.brutoCop?.toFixed(2)).toBe("1200.00");
    expect(e.fechaPago).toEqual(new Date("2028-03-18T00:00:00Z"));
  });

  it("el orden de las versiones en la lista no cambia la que se usa", () => {
    const v1 = decreto({ id: "fict-decreto-1", version: 1, valorPorAccion: D("10.5"), reemplazadoEn: new Date("2028-03-01T10:00:00Z") });
    const v2 = decreto({ id: "fict-decreto-1b", version: 2, valorPorAccion: D("12") });
    expect(calcularEsperado(entrada({ decretos: [v2, v1] })).decretoVersion).toBe(2);
  });
});

describe("redondeo a centavos, mitad hacia arriba (exacto)", () => {
  const brutoDe = (valor: string, cantidad: bigint) =>
    calcularEsperado(entrada({ decretos: [decreto({ valorPorAccion: D(valor) })], movimientos: [compra(F.compraVieja, cantidad)] })).brutoCop?.toFixed(2);

  it.each([
    ["0.005", "0.01"], // la mitad sube (el redondeo al par daría 0,00; truncar, 0,00)
    ["0.015", "0.02"],
    ["0.045", "0.05"], // el redondeo al par daría 0,04
    ["0.004999", "0.00"],
    ["0.005001", "0.01"],
    ["1.005", "1.01"], // con Float, 1,005 es 1,00499… y daría 1,00
  ])("valor %s × 1 acción = %s", (valor, esperado) => {
    expect(brutoDe(valor, 1n)).toBe(esperado);
  });

  it("valor 4,291731 × 1.237 acciones = 5.308,871247 → 5.308,87", () => {
    expect(brutoDe("4.291731", 1237n)).toBe("5308.87");
  });

  it("una cantidad mayor que 2^53 es exacta (bigint, nunca Number): 1,000001 × 9007199254740993 = 9007208261940247,74", () => {
    expect(brutoDe("1.000001", 9007199254740993n)).toBe("9007208261940247.74");
  });

  it("la retención se redondea mitad hacia arriba y el neto es bruto − retención: 1,90 × 15 % = 0,285 → 0,29 y neto 1,61", () => {
    const e = calcularEsperado(entrada({ decretos: [decreto({ valorPorAccion: D("1.9") })], movimientos: [compra(F.compraVieja, 1n)], retencionEstimada: aprendida("0.15") }));
    expect([e.brutoCop?.toFixed(2), e.retencionCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["1.90", "0.29", "1.61"]);
  });

  it("bruto, retención y neto cuadran siempre: neto = bruto − retención, a centavos", () => {
    const e = calcularEsperado(entrada({ decretos: [decreto({ valorPorAccion: D("4.291731") })], movimientos: [compra(F.compraVieja, 1237n)], retencionEstimada: aprendida("0.08") }));
    expect([e.brutoCop?.toFixed(2), e.retencionCop?.toFixed(2), e.netoCop?.toFixed(2)]).toEqual(["5308.87", "424.71", "4884.16"]);
    expect(e.brutoCop!.sub(e.retencionCop!).eq(e.netoCop!)).toBe(true);
  });
});

describe("aCentavos", () => {
  it.each([
    ["0.005", "0.01"], ["0.015", "0.02"], ["0.045", "0.05"], ["2.675", "2.68"], ["0.004", "0.00"], ["10", "10.00"], ["1234.5", "1234.50"],
  ])("%s → %s", (monto, esperado) => {
    expect(aCentavos(D(monto)).toFixed(2)).toBe(esperado);
  });
});
