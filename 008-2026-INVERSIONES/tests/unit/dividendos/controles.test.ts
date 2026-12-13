// Los controles del historial de Yahoo (fuente NO oficial): cada hallazgo es un valor «por verificar» y NUNCA filtra ni descarta un evento.
//  1. Contra lo cobrado: acciones al cierre del día anterior al evento × valor, frente al neto de Trii con pago entre el evento y +45 días.
//  2. Contra el decreto: valor y fecha ex (±5 días) frente a los decretos que cuentan.
//  3. Duplicados: misma especie, mismo valor, fechas a 7 días o menos.
//  4. Atípicos: un valor que no está entre los del decreto ni en el patrón de los otros eventos de la especie (±0,5 %).
//  5. Yahoo cambió el valor de un evento ya guardado (una fila nueva para el mismo instante).
// Puros. Especies FICTICIA-*, valores y tenencias inventados, fechas de 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  TOLERANCIA_VALOR_PCT, VENTANA_COBRADO_DIAS, VENTANA_DECRETO_DIAS, VENTANA_DUPLICADO_DIAS, controlar, eventosVigentes, requiereVerificar,
  type EntradaControles, type EventoYahoo, type Hallazgo,
} from "@/dividendos/controles";
import { diaCot } from "@/dividendos/fechas";
import type { DecretoEntrada, FilaYahoo, PagoCobrado } from "@/dividendos/tipos";
import type { MovimientoTenencia } from "@/plan/tenencia";

const D = (v: string | number) => new Prisma.Decimal(v);
const utc = (t: string) => new Date(`${t}T00:00:00Z`);
const ev = (instrumentoId: string, instanteIso: string, valor: string, anteriores: string[] = []): EventoYahoo => {
  const instante = new Date(instanteIso);
  return { id: `${instrumentoId}@${instante.getTime()}`, instrumentoId, instante, dia: diaCot(instante), valor: D(valor), anteriores: anteriores.map(D) };
};
const tiene = (cantidad: bigint, desde = "2026-01-05"): MovimientoTenencia[] => [{ fecha: utc(desde), cantidad }];
const cobro = (instrumentoId: string, fechaPago: string, monto: string, tipo = "ORDINARIO"): PagoCobrado => ({ instrumentoId, tipo, fechaPago: utc(fechaPago), montoNeto: D(monto) });
let n = 0;
const decreto = (instrumentoId: string, fechaEx: string, valor: string): DecretoEntrada => {
  n += 1;
  return { id: `d${n}`, instrumentoId, cuota: 1, valorPorAccion: D(valor), fechaAnuncio: utc("2026-12-01"), fechaEx: utc(fechaEx), fechaPago: utc(fechaEx) };
};
const entrada = (eventos: EventoYahoo[], extra: Partial<EntradaControles> = {}): EntradaControles => ({ eventos, cobrados: [], decretos: [], movimientos: new Map(), ...extra });
const codigos = (r: ReturnType<typeof controlar>, i = 0): string[] => r[i]!.hallazgos.map((h) => h.codigo);
const hallazgo = <C extends Hallazgo["codigo"]>(r: ReturnType<typeof controlar>, codigo: C, i = 0) => r[i]!.hallazgos.find((h) => h.codigo === codigo) as Extract<Hallazgo, { codigo: C }> | undefined;

describe("las ventanas y la tolerancia (por calibrar con datos reales)", () => {
  it("45 días de cobrado, 5 de decreto, 7 de duplicado y 0,5 % de tolerancia", () => {
    expect([VENTANA_COBRADO_DIAS, VENTANA_DECRETO_DIAS, VENTANA_DUPLICADO_DIAS, TOLERANCIA_VALOR_PCT]).toEqual([45, 5, 7, 0.5]);
  });

  it("solo lo que está «por verificar» lo requiere: lo que cuadra no", () => {
    expect(requiereVerificar({ codigo: "CUADRA_DECRETO" })).toBe(false);
    expect(requiereVerificar({ codigo: "CUADRA_COBRADO" })).toBe(false);
    for (const h of [{ codigo: "ATIPICO" }, { codigo: "SIN_COBRO" }, { codigo: "DUPLICADO", conDia: "2027-03-02" }, { codigo: "CAMBIO_VALOR", anterior: D(1), actual: D(2) }] as Hallazgo[]) expect(requiereVerificar(h), h.codigo).toBe(true);
  });
});

describe("control 1 · contra lo cobrado", () => {
  const movs = new Map([["A", tiene(400n)]]);
  const evento = ev("A", "2027-03-15T14:30:00Z", "44");

  it("cuadra cuando el neto de Trii es exactamente acciones × valor (a los centavos)", () => {
    const r = controlar(entrada([evento], { movimientos: movs, cobrados: [cobro("A", "2027-03-29", "17600")] }));
    expect(codigos(r)).toEqual(["CUADRA_COBRADO"]);
  });

  it("si difiere: la diferencia con signo (cobrado − esperado) y las dos cifras; sin tolerancia que la esconda", () => {
    const r = controlar(entrada([ev("A", "2026-12-14T14:30:00Z", "40")], { movimientos: movs, cobrados: [cobro("A", "2026-12-20", "15980.60")] }));
    const h = hallazgo(r, "DIFERENCIA_COBRADO")!;
    expect([h.esperado.toString(), h.cobrado.toString(), h.diferencia.toString()]).toEqual(["16000", "15980.6", "-19.4"]);
  });

  it("cobró de más: la diferencia es positiva", () => {
    const r = controlar(entrada([evento], { movimientos: movs, cobrados: [cobro("A", "2027-03-29", "17700")] }));
    expect(hallazgo(r, "DIFERENCIA_COBRADO")!.diferencia.toString()).toBe("100");
  });

  it("suma los pagos del período (varias cuotas); la fracción de escisión no cuenta", () => {
    const r = controlar(entrada([evento], { movimientos: movs, cobrados: [cobro("A", "2027-03-20", "10000"), cobro("A", "2027-04-01", "7600"), cobro("A", "2027-03-25", "999", "FRACCION_ESCISION")] }));
    expect(codigos(r)).toEqual(["CUADRA_COBRADO"]);
  });

  it("la ventana: el pago del mismo día del evento cuenta; a 45 días cuenta; a 46 no; uno anterior al evento tampoco", () => {
    const base = { movimientos: movs };
    expect(codigos(controlar(entrada([evento], { ...base, cobrados: [cobro("A", "2027-03-15", "17600")] })))).toEqual(["CUADRA_COBRADO"]);
    expect(codigos(controlar(entrada([evento], { ...base, cobrados: [cobro("A", "2027-04-29", "17600")] })))).toEqual(["CUADRA_COBRADO"]);
    expect(codigos(controlar(entrada([evento], { ...base, cobrados: [cobro("A", "2027-04-30", "17600")] })))).toEqual(["SIN_COBRO"]);
    expect(codigos(controlar(entrada([evento], { ...base, cobrados: [cobro("A", "2027-03-14", "17600")] })))).toEqual(["SIN_COBRO"]);
  });

  it("con acciones y sin ningún pago en el período: SIN_COBRO («por verificar»)", () => {
    expect(codigos(controlar(entrada([evento], { movimientos: movs })))).toEqual(["SIN_COBRO"]);
  });

  it("sin acciones el día anterior (un evento de antes de comprar, o de otra especie): ningún hallazgo de cobrado", () => {
    expect(codigos(controlar(entrada([evento], { movimientos: new Map([["A", tiene(400n, "2027-03-15")]]) })))).toEqual([]);
    expect(codigos(controlar(entrada([evento], { movimientos: new Map() })))).toEqual([]);
    expect(codigos(controlar(entrada([evento], { movimientos: new Map([["A", tiene(-3n)]]) })))).toEqual([]);
  });

  it("los pagos de otra especie no cuentan", () => {
    const r = controlar(entrada([evento], { movimientos: movs, cobrados: [cobro("B", "2027-03-29", "17600")] }));
    expect(codigos(r)).toEqual(["SIN_COBRO"]);
  });

  it("el esperado usa los 6 decimales del valor y se compara a los centavos", () => {
    const r = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44.123456")], { movimientos: movs, cobrados: [cobro("A", "2027-03-29", "17649.38")] }));
    expect(codigos(r)).toEqual(["CUADRA_COBRADO"]);
  });
});

describe("control 1 · cada cobro se asigna a un solo evento y la ventana se corta en el siguiente evento de la especie", () => {
  const movs = new Map([["A", tiene(100n)]]);
  const primero = ev("A", "2027-03-01T14:30:00Z", "10");
  const segundo = ev("A", "2027-03-31T14:30:00Z", "10");

  it("un pago dentro de los 45 días de los dos eventos es del segundo (el más reciente que ya ocurrió), no de los dos", () => {
    const r = controlar(entrada([primero, segundo], { movimientos: movs, cobrados: [cobro("A", "2027-04-10", "1000")] }));
    expect(codigos(r, 0)).toContain("SIN_COBRO");
    expect(codigos(r, 1)).toContain("CUADRA_COBRADO");
  });

  it("un pago entre los dos eventos es del primero; la ventana del primero termina donde empieza el segundo", () => {
    const r = controlar(entrada([primero, segundo], { movimientos: movs, cobrados: [cobro("A", "2027-03-15", "1000"), cobro("A", "2027-04-10", "1000")] }));
    expect(codigos(r, 0)).toContain("CUADRA_COBRADO");
    expect(codigos(r, 1)).toContain("CUADRA_COBRADO");
  });

  it("un evento sin acciones (de antes de comprar) no se queda con los cobros del siguiente", () => {
    const m = new Map([["A", tiene(100n, "2027-03-20")]]);
    const r = controlar(entrada([primero, segundo], { movimientos: m, cobrados: [cobro("A", "2027-03-25", "1000")] }));
    expect(codigos(r, 0)).toEqual([]);
    expect(codigos(r, 1)).toContain("SIN_COBRO");
    expect(codigos(r, 0)).not.toContain("CUADRA_COBRADO");
  });

  it("el reparto exacto: cada cobro llega a un solo evento (el primero se lleva el de marzo, el tercero el de abril, el segundo nada)", () => {
    const tercero = ev("A", "2027-04-05T14:30:00Z", "10");
    const r = controlar(entrada([primero, segundo, tercero], { movimientos: movs, cobrados: [cobro("A", "2027-04-10", "1000"), cobro("A", "2027-03-20", "500")] }));
    const dif = hallazgo(r, "DIFERENCIA_COBRADO", 0)!;
    expect([dif.esperado.toString(), dif.cobrado.toString(), dif.diferencia.toString()]).toEqual(["1000", "500", "-500"]);
    expect(codigos(r, 1)).toContain("SIN_COBRO");
    expect(codigos(r, 2)).toContain("CUADRA_COBRADO");
  });

  it("dos eventos del mismo día: el cobro es del último (por instante); el primero queda sin cobro", () => {
    const a = ev("A", "2027-03-01T14:30:00Z", "10");
    const b = ev("A", "2027-03-01T14:31:00Z", "10");
    const r = controlar(entrada([a, b], { movimientos: movs, cobrados: [cobro("A", "2027-03-10", "1000")] }));
    expect(codigos(r, 0)).toContain("SIN_COBRO");
    expect(codigos(r, 1)).toContain("CUADRA_COBRADO");
  });
});

describe("control 2 · contra el decreto", () => {
  const evento = ev("A", "2027-03-15T14:30:00Z", "44");

  it("el valor de un decreto con fecha ex a ±5 días: cuadra; a 5 días entra, a 6 no", () => {
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-15", "44")] })))).toEqual(["CUADRA_DECRETO"]);
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-20", "44")] })))).toEqual(["CUADRA_DECRETO"]);
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-10", "44")] })))).toEqual(["CUADRA_DECRETO"]);
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-21", "44")] })))).toEqual([]);
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-09", "44")] })))).toEqual([]);
  });

  it("valor distinto: DECRETO_DISTINTO con el valor del decreto; la tolerancia es 0,5 %", () => {
    expect(hallazgo(controlar(entrada([ev("C", "2027-06-21T14:30:00Z", "25")], { decretos: [decreto("C", "2027-06-21", "15")] })), "DECRETO_DISTINTO")!.decretoValores.map(String)).toEqual(["15"]);
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-15", "44.2")] })))).toEqual(["CUADRA_DECRETO"]); // 0,45 %
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-15", "44.3")] })))).toEqual(["DECRETO_DISTINTO"]); // 0,68 %
  });

  it("con varias cuotas cercanas, basta con que una cuadre; si ninguna, se listan todas sin repetir", () => {
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("A", "2027-03-15", "30"), decreto("A", "2027-03-16", "44")] })))).toEqual(["CUADRA_DECRETO"]);
    const r = controlar(entrada([evento], { decretos: [decreto("A", "2027-03-15", "30"), decreto("A", "2027-03-16", "30"), decreto("A", "2027-03-17", "31")] }));
    expect(hallazgo(r, "DECRETO_DISTINTO")!.decretoValores.map(String)).toEqual(["30", "31"]);
  });

  it("los decretos de otra especie no cuentan, y sin decreto cercano no hay hallazgo", () => {
    expect(codigos(controlar(entrada([evento], { decretos: [decreto("B", "2027-03-15", "44")] })))).toEqual([]);
  });
});

describe("control 3 · duplicados", () => {
  const a = ev("B", "2027-03-02T14:30:00Z", "120");
  const b = ev("B", "2027-03-02T14:31:00Z", "120");

  it("misma especie y mismo valor el mismo día: los dos quedan marcados, cada uno con el día del otro", () => {
    const r = controlar(entrada([a, b]));
    expect(codigos(r, 0)).toContain("DUPLICADO");
    expect(codigos(r, 1)).toContain("DUPLICADO");
    expect(hallazgo(r, "DUPLICADO", 0)!.conDia).toBe("2027-03-02");
  });

  it("a 7 días cuenta; a 8 no", () => {
    expect(codigos(controlar(entrada([a, ev("B", "2027-03-09T14:30:00Z", "120")])), 0)).toContain("DUPLICADO");
    expect(codigos(controlar(entrada([a, ev("B", "2027-03-10T14:30:00Z", "120")])), 0)).not.toContain("DUPLICADO");
  });

  it("otro valor, otra especie o un evento solo: no es duplicado", () => {
    expect(codigos(controlar(entrada([a, ev("B", "2027-03-02T14:31:00Z", "121")])), 0)).not.toContain("DUPLICADO");
    expect(codigos(controlar(entrada([a, ev("C", "2027-03-02T14:31:00Z", "120")])), 0)).not.toContain("DUPLICADO");
    expect(codigos(controlar(entrada([a])), 0)).not.toContain("DUPLICADO");
  });
});

describe("control 4 · atípicos", () => {
  it("un valor que no está entre los del decreto ni en el patrón de los otros eventos de la especie: ATIPICO", () => {
    const r = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44"), ev("A", "2027-06-15T14:30:00Z", "44"), ev("A", "2027-09-15T14:30:00Z", "90")]));
    expect(codigos(r, 0)).not.toContain("ATIPICO");
    expect(codigos(r, 1)).not.toContain("ATIPICO");
    expect(codigos(r, 2)).toContain("ATIPICO");
  });

  it("el patrón admite ±0,5 %: 44 y 44,2 son del mismo patrón; 44 y 44,3 no", () => {
    const cerca = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44"), ev("A", "2027-06-15T14:30:00Z", "44.2")]));
    expect(cerca.flatMap((x) => x.hallazgos.map((h) => h.codigo))).not.toContain("ATIPICO");
    const lejos = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44"), ev("A", "2027-06-15T14:30:00Z", "44.3")]));
    expect(lejos.map((x) => x.hallazgos.map((h) => h.codigo))).toEqual([["ATIPICO"], ["ATIPICO"]]);
  });

  it("si coincide con el valor de cualquier decreto de la especie (de cualquier fecha) no es atípico", () => {
    const r = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44")], { decretos: [decreto("A", "2025-01-01", "44")] }));
    expect(codigos(r)).toEqual([]);
  });

  it("sin nada con qué compararlo (ni decretos ni otros eventos) no hay hallazgo: no se inventa un patrón", () => {
    expect(codigos(controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "44")])))).toEqual([]);
  });

  it("si el control 2 ya lo marcó como distinto del decreto, no se repite el aviso como atípico", () => {
    const r = controlar(entrada([ev("C", "2027-06-21T14:30:00Z", "25"), ev("C", "2027-09-21T14:30:00Z", "26")], { decretos: [decreto("C", "2027-06-21", "15")] }));
    expect(codigos(r, 0)).toEqual(["DECRETO_DISTINTO"]);
    expect(codigos(r, 1)).toEqual(["ATIPICO"]);
  });
});

describe("control 5 · Yahoo cambió el valor", () => {
  it("un evento con valores anteriores lo dice: el anterior más reciente y el actual", () => {
    const r = controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "120", ["100", "110"])]));
    const h = hallazgo(r, "CAMBIO_VALOR")!;
    expect([h.anterior.toString(), h.actual.toString()]).toEqual(["110", "120"]);
  });

  it("sin anteriores no hay hallazgo", () => {
    expect(codigos(controlar(entrada([ev("A", "2027-03-15T14:30:00Z", "120")])))).toEqual([]);
  });
});

describe("eventosVigentes · una fila por evento: la más reciente por hora de traída", () => {
  const fila = (instrumentoId: string, instante: string, valor: string, traidoEn: string): FilaYahoo => ({ instrumentoId, instante: new Date(instante), valor: D(valor), traidoEn: new Date(traidoEn) });

  it("agrupa por especie e instante exacto; gana la traída más reciente y los valores anteriores quedan en orden", () => {
    const r = eventosVigentes([
      fila("A", "2027-03-15T14:30:00Z", "120", "2027-06-02T23:00:00Z"),
      fila("A", "2027-03-15T14:30:00Z", "100", "2027-03-16T23:00:00Z"),
      fila("A", "2027-03-15T14:30:00Z", "110", "2027-04-01T23:00:00Z"),
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]!.valor.toString()).toBe("120");
    expect(r[0]!.anteriores.map(String)).toEqual(["100", "110"]);
    expect(r[0]!.dia).toBe("2027-03-15");
  });

  it("dos eventos el mismo día con distinto instante son dos eventos (no se funden: el control de duplicados los ve)", () => {
    const r = eventosVigentes([fila("B", "2027-03-02T14:30:00Z", "120", "2027-03-03T00:00:00Z"), fila("B", "2027-03-02T14:31:00Z", "120", "2027-03-03T00:00:00Z")]);
    expect(r).toHaveLength(2);
  });

  it("orden estable: por instante y luego por especie; el id lleva especie e instante", () => {
    const r = eventosVigentes([fila("B", "2027-05-01T14:30:00Z", "1", "2027-05-02T00:00:00Z"), fila("A", "2027-05-01T14:30:00Z", "2", "2027-05-02T00:00:00Z"), fila("A", "2027-01-01T14:30:00Z", "3", "2027-05-02T00:00:00Z")]);
    expect(r.map((e) => [e.instrumentoId, e.dia])).toEqual([["A", "2027-01-01"], ["A", "2027-05-01"], ["B", "2027-05-01"]]);
    expect(new Set(r.map((e) => e.id)).size).toBe(3);
  });

  it("sin filas, sin eventos", () => {
    expect(eventosVigentes([])).toEqual([]);
  });
});

describe("NUNCA descarta: la salida tiene tantos eventos como la entrada, en el mismo orden", () => {
  it("un evento con todos los controles disparados sigue ahí, con sus hallazgos", () => {
    const raro = ev("A", "2027-03-15T14:30:00Z", "1", ["2"]);
    const gemelo = ev("A", "2027-03-15T14:31:00Z", "1");
    const r = controlar(entrada([raro, gemelo], { movimientos: new Map([["A", tiene(10n)]]), decretos: [decreto("A", "2027-03-15", "999")] }));
    expect(r.map((x) => x.evento)).toEqual([raro, gemelo]);
    expect(codigos(r, 0)).toEqual(["DECRETO_DISTINTO", "SIN_COBRO", "DUPLICADO", "CAMBIO_VALOR"]);
  });

  it("propiedad con 200 corridas de entradas pseudoaleatorias (generador fijo): mismo largo, mismo orden y mismas referencias", () => {
    let semilla = 20_270_315;
    const sig = (m: number): number => {
      semilla = (semilla * 1_103_515_245 + 12_345) % 2_147_483_648;
      return semilla % m;
    };
    for (let corrida = 0; corrida < 200; corrida += 1) {
      const eventos = Array.from({ length: sig(12) }, () => ev(`E${sig(3)}`, `2027-0${1 + sig(9)}-${10 + sig(15)}T14:${10 + sig(40)}:00Z`, String(1 + sig(200) / 4), sig(2) === 0 ? [] : [String(1 + sig(50))]));
      const decretos = Array.from({ length: sig(5) }, () => decreto(`E${sig(3)}`, `2027-0${1 + sig(9)}-${10 + sig(15)}`, String(1 + sig(200) / 4)));
      const cobrados = Array.from({ length: sig(5) }, () => cobro(`E${sig(3)}`, `2027-0${1 + sig(9)}-${10 + sig(15)}`, String(sig(100_000))));
      const movimientos = new Map([0, 1, 2].map((i) => [`E${i}`, tiene(BigInt(sig(500)) - 50n)] as const));
      const r = controlar({ eventos, cobrados, decretos, movimientos });
      expect(r).toHaveLength(eventos.length);
      r.forEach((x, i) => expect(x.evento).toBe(eventos[i]));
    }
  });

  it("10.000 eventos de 50 especies en un instante razonable", () => {
    const eventos = Array.from({ length: 10_000 }, (_, i) => ev(`E${i % 50}`, new Date(Date.UTC(2023, 0, 1) + i * 3_600_000 * 5).toISOString(), String(10 + (i % 7))));
    expect(controlar(entrada(eventos))).toHaveLength(10_000);
  });

  it("no muta lo que recibe", () => {
    const e = entrada([ev("A", "2027-03-15T14:30:00Z", "44", ["40"])], { movimientos: new Map([["A", tiene(400n)]]), cobrados: [cobro("A", "2027-03-29", "17600")], decretos: [decreto("A", "2027-03-15", "44")] });
    const foto = () => JSON.stringify({ ...e, movimientos: [...e.movimientos] }, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    const copia = foto();
    controlar(e);
    expect(foto()).toBe(copia);
  });
});
