import { describe, expect, it } from "vitest";
import { armarEncabezado, filaDeLaEspecie } from "@/operar/hoja/encabezado";
import { gananciaTotalDe } from "@/tablero/calculo";
import { cierre, D, dia, especieViva } from "./ficticio";
import type { Seccion } from "@/operar/hoja/tipos";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}
const yahoo = (precio: number, hora = "10:42", viejo = false) => ({ precio: D(precio), hora, viejo });

describe("armarEncabezado · nombre y precio", () => {
  it("lleva el nombre y el nemotécnico", () => {
    const e = armarEncabezado(especieViva(), null);
    expect([e.nemotecnico, e.nombre]).toEqual(["FICTICIA-A", "Ficticia A S.A."]);
  });

  it("con Yahoo: el precio del día con su hora y sin marca de viejo", () => {
    const p = ok(armarEncabezado(especieViva(), yahoo(12.5)).precio);
    expect([p.precio.toString(), p.origen, p.hora, p.fecha, p.viejo]).toEqual(["12.5", "YAHOO", "10:42", null, false]);
  });

  it("con Yahoo viejo: lo dice", () => {
    expect(ok(armarEncabezado(especieViva(), yahoo(12.5, "10:42", true)).precio).viejo).toBe(true);
  });

  it("sin Yahoo: el último cierre con su fecha, nunca como si fuera de hoy", () => {
    const p = ok(armarEncabezado(especieViva(), null).precio);
    expect([p.precio.toString(), p.origen, p.hora, p.fecha!.toISOString().slice(0, 10)]).toEqual(["12", "CIERRE", null, "2027-06-14"]);
  });

  it("sin Yahoo y sin cierres: datos insuficientes, no un 0", () => {
    const e = armarEncabezado(especieViva({ ultimosCierres: [] }), null);
    expect(e.precio).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
    expect(e.variacionDia).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });
});

describe("armarEncabezado · variación del día", () => {
  it("con Yahoo: contra el último cierre anterior a hoy", () => {
    const v = ok(armarEncabezado(especieViva(), yahoo(13.2)).variacionDia); // cierre previo 12
    expect([v.absoluta.toString(), v.pct.toFixed(2), v.contraFecha.toISOString().slice(0, 10)]).toEqual(["1.2", "10.00", "2027-06-14"]);
  });

  it("con Yahoo y un cierre de hoy ya guardado: sigue midiendo contra el cierre de ayer, no contra el de hoy", () => {
    const d = especieViva({ ultimosCierres: [cierre("2027-06-15", 12.8), cierre("2027-06-14", 12)] });
    expect(ok(armarEncabezado(d, yahoo(13.2)).variacionDia).contraFecha.toISOString().slice(0, 10)).toBe("2027-06-14");
  });

  it("sin Yahoo: el último cierre contra el anterior", () => {
    const v = ok(armarEncabezado(especieViva(), null).variacionDia); // 12 contra 11
    expect([v.absoluta.toString(), v.pct.toFixed(2), v.contraFecha.toISOString().slice(0, 10)]).toEqual(["1", "9.09", "2027-06-11"]);
  });

  it("sin cierre previo: datos insuficientes con su motivo", () => {
    const d = especieViva({ ultimosCierres: [cierre("2027-06-14", 12)] });
    expect(armarEncabezado(d, null).variacionDia).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRE_PREVIO" });
  });

  it("un cierre previo en cero no divide: datos insuficientes", () => {
    const d = especieViva({ ultimosCierres: [cierre("2027-06-14", 12), cierre("2027-06-11", 0)] });
    expect(armarEncabezado(d, null).variacionDia.tipo).toBe("DATOS_INSUFICIENTES");
  });
});

describe("armarEncabezado · posición", () => {
  it("«tiene N acciones · costo promedio $X»", () => {
    const p = ok(armarEncabezado(especieViva(), null).posicion);
    expect([p.cantidad, p.costoPromedio.toString(), p.costoVivo.toString()]).toEqual([60n, "10", "600"]);
  });

  it("una especie cerrada: sin posición", () => {
    expect(armarEncabezado(especieViva({ posicion: null }), null).posicion).toEqual({ tipo: "SIN_POSICION" });
  });

  it("una incompleta: datos insuficientes", () => {
    expect(armarEncabezado(especieViva({ posicion: null, incompleta: true }), null).posicion).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "ESPECIE_INCOMPLETA" });
  });
});

describe("armarEncabezado · resultado total", () => {
  it("es realizado + no realizado + dividendos − comisiones, y lo mide con el último cierre", () => {
    const r = ok(armarEncabezado(especieViva(), yahoo(99)).resultadoTotal); // el precio de Yahoo NO cambia el resultado
    expect([r.desglose.realizado, r.desglose.noRealizado.monto, r.desglose.dividendos, r.desglose.comisiones, r.total].map(String)).toEqual(["200", "120", "33", "14", "339"]);
    expect(r.medidoConCierre!.toISOString().slice(0, 10)).toBe("2027-06-14");
  });

  it("a la vista va SOLO el monto: el resultado total no trae ningún porcentaje (el tablero no define uno del total)", () => {
    const r = ok(armarEncabezado(especieViva(), null).resultadoTotal);
    expect(Object.keys(r).sort()).toEqual(["desglose", "medidoConCierre", "total"]);
    expect(Object.keys(r).filter((k) => /pct|porcentaje|rentabilidad/i.test(k))).toEqual([]);
  });

  it("el desglose (para un plegado) trae el realizado, el no realizado con su %, los dividendos y las comisiones", () => {
    const r = ok(armarEncabezado(especieViva(), null).resultadoTotal);
    expect(Object.keys(r.desglose).sort()).toEqual(["comisiones", "dividendos", "noRealizado", "realizado"]);
    expect(Object.keys(r.desglose.noRealizado).sort()).toEqual(["monto", "rentabilidadPct"]);
  });

  it("el porcentaje del desglose es la rentabilidadPct del tablero y es del NO REALIZADO (120 sobre 600), sin base propia", () => {
    const d = especieViva();
    const r = ok(armarEncabezado(d, null).resultadoTotal);
    expect(r.desglose.noRealizado.rentabilidadPct!.toFixed(2)).toBe("20.00");
    expect(r.desglose.noRealizado.rentabilidadPct!.equals(filaDeLaEspecie(d)!.rentabilidadPct!)).toBe(true);
  });

  it("las comisiones van aparte: el costo promedio no las incluye y el total las resta", () => {
    const d = especieViva();
    expect(ok(armarEncabezado(d, null).posicion).costoPromedio.toString()).toBe("10"); // 600 / 60, sin los 14 de comisiones
    expect(ok(armarEncabezado(d, null).resultadoTotal).desglose.comisiones.toString()).toBe("14");
  });

  it("es exactamente gananciaTotalDe de la fila del tablero de la especie", () => {
    const d = especieViva();
    const r = ok(armarEncabezado(d, null).resultadoTotal);
    expect(r.total.equals(gananciaTotalDe(filaDeLaEspecie(d)!))).toBe(true);
  });

  it("una cerrada: el resultado cuenta y no tiene cierre de medida", () => {
    const d = especieViva({ posicion: null, ultimosCierres: [] });
    const r = ok(armarEncabezado(d, null).resultadoTotal);
    expect([r.desglose.noRealizado.monto.toString(), r.total.toString(), r.medidoConCierre]).toEqual(["0", "219", null]); // 200 + 33 − 14
  });

  it("una viva sin cierre: datos insuficientes, no un resultado a medias", () => {
    expect(armarEncabezado(especieViva({ ultimosCierres: [] }), null).resultadoTotal).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("una cerrada no tiene porcentaje (no hay costo que tener), pero sí el total", () => {
    const d = especieViva({ ordenes: [], lotes: [], asignaciones: [], posicion: null, ultimosCierres: [] });
    const r = ok(armarEncabezado(d, null).resultadoTotal);
    expect([r.total.toString(), r.desglose.noRealizado.rentabilidadPct]).toEqual(["33", null]);
  });

  it("sin movimientos: datos insuficientes", () => {
    const d = especieViva({ ordenes: [], lotes: [], asignaciones: [], dividendos: [], posicion: null, ultimosCierres: [cierre("2027-06-14", 12)] });
    expect(armarEncabezado(d, null).resultadoTotal).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_MOVIMIENTOS" });
  });

  it("una incompleta: datos insuficientes", () => {
    expect(armarEncabezado(especieViva({ incompleta: true, posicion: null }), null).resultadoTotal).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "ESPECIE_INCOMPLETA" });
  });
});

describe("filaDeLaEspecie", () => {
  it("es null si la especie quedó incompleta (el tablero la saca)", () => {
    expect(filaDeLaEspecie(especieViva({ incompleta: true, posicion: null }))).toBeNull();
  });
  it("B1: sin el costo con comisión de la posición viva, la posición lo deja en null (no lo rellena con el de sin comisión)", () => {
    const base = especieViva();
    const d = { ...base, posicion: { ...base.posicion!, costoVivoConComision: null } };
    const p = ok(armarEncabezado(d, null).posicion);
    expect(p.costoPromedio.toString()).toBe("10");
    expect(p.costoPromedioConComision).toBeNull();
  });
  it("B2: con posición viva sin el costo con comisión, la fila no lo trae (undefined) y no lo pone en cero (el cero se leería como «sin comisión»)", () => {
    const base = especieViva();
    const fila = filaDeLaEspecie({ ...base, posicion: { ...base.posicion!, costoVivoConComision: null } })!;
    expect(fila.costoConComision).toBeUndefined();
    expect(fila.costoVivo.toString()).toBe("600");
  });
  it("B2: sin posición (cerrada, cantidad 0) el costo vivo es 0, el único caso del `?? CERO`", () => {
    const fila = filaDeLaEspecie(especieViva({ posicion: null }))!;
    expect([fila.cantidad, fila.costoVivo.toString()]).toEqual([0n, "0"]);
  });
  it("usa la fecha del cierre y no la de hoy", () => {
    expect(filaDeLaEspecie(especieViva())!.cierre!.fecha).toEqual(dia("2027-06-14"));
  });
});
