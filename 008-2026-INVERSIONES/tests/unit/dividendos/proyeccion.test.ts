// Proyección bruta de pagos a 6, 12 y 24 meses. DECRETADO: las cuotas vigentes con fecha de pago de hoy en adelante, por la tenencia de hoy.
// SUPUESTO: el último decreto de cada especie (la fecha de anuncio mayor, todas sus cuotas) repetido año a año en la misma época, por la tenencia de
// hoy, y solo si cae en el horizonte y no hay un decretado de esa especie a ±45 días (no se cuenta doble). Puro. Especies FICTICIA-*, fechas de 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { HORIZONTES_MESES, VENTANA_SIN_DOBLE_DIAS, proyectar, type EntradaProyeccion } from "@/dividendos/proyeccion";
import type { DecretoEntrada } from "@/dividendos/tipos";
import type { MovimientoTenencia } from "@/plan/tenencia";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (t: string) => new Date(`${t}T00:00:00Z`);
const HOY = dia("2027-07-01");
let n = 0;
const decreto = (instrumentoId: string, anuncio: string, pago: string, valor: string, extra: Partial<DecretoEntrada> = {}): DecretoEntrada => {
  n += 1;
  return { id: `dec-${n}`, instrumentoId, cuota: 1, valorPorAccion: D(valor), fechaAnuncio: dia(anuncio), fechaEx: dia(pago), fechaPago: dia(pago), ...extra };
};
const tiene = (cantidad: bigint): MovimientoTenencia[] => [{ fecha: dia("2026-01-05"), cantidad }];
const entrada = (decretos: DecretoEntrada[], movs: Record<string, MovimientoTenencia[]>): EntradaProyeccion => ({ decretos, movimientos: new Map(Object.entries(movs)) });
const filas = (p: ReturnType<typeof proyectar>) => p.pagos.map((x) => [x.instrumentoId, x.dia, x.bruto.toString(), x.origen]);

describe("los horizontes", () => {
  it("6, 12 y 24 meses; la ventana de no contar doble es de 45 días", () => {
    expect(HORIZONTES_MESES).toEqual([6, 12, 24]);
    expect(VENTANA_SIN_DOBLE_DIAS).toBe(45);
  });

  it("los meses deben ser un entero positivo", () => {
    for (const malo of [0, -6, 1.5, Number.NaN]) expect(() => proyectar(entrada([], {}), HOY, malo), String(malo)).toThrow(RangeError);
  });

  it("la ventana va de hoy hasta el último día antes de cumplir los meses (6 meses desde el 1-jul: hasta el 31-dic)", () => {
    const p = proyectar(entrada([], {}), HOY, 6);
    expect([p.desde, p.hasta]).toEqual(["2027-07-01", "2027-12-31"]);
    expect(proyectar(entrada([], {}), HOY, 24).hasta).toBe("2029-06-30");
  });
});

describe("DECRETADO · cuotas vigentes con pago de hoy en adelante, por la tenencia de hoy", () => {
  const d1 = decreto("A", "2027-05-10", "2027-07-15", "40");
  const d2 = decreto("A", "2027-05-10", "2027-12-15", "48", { cuota: 2 });
  const movs = { A: tiene(400n) };

  it("valor por acción × tenencia de hoy, exacto; ordenado por día; con su mes, su cuota y su origen", () => {
    const p = proyectar(entrada([d2, d1], movs), HOY, 6);
    expect(filas(p)).toEqual([["A", "2027-07-15", "16000", "DECRETADO"], ["A", "2027-12-15", "19200", "DECRETADO"]]);
    expect(p.pagos.map((x) => [x.mes, x.cuota])).toEqual([["2027-07", 1], ["2027-12", 2]]);
    expect(p.totalDecretado.toString()).toBe("35200");
    expect(p.porMes.map((m) => [m.mes, m.decretadoBruto.toString(), m.supuestoBruto.toString()])).toEqual([["2027-07", "16000", "0"], ["2027-12", "19200", "0"]]);
  });

  it("el borde: el pago de hoy entra; el del día en que se cumplen los meses (2028-01-01) no; el de ayer tampoco", () => {
    const hoy = decreto("A", "2027-05-10", "2027-07-01", "1");
    const fin = decreto("A", "2027-05-10", "2028-01-01", "10", { cuota: 2 });
    const ayer = decreto("A", "2027-05-10", "2027-06-30", "100", { cuota: 3 });
    const p = proyectar(entrada([hoy, fin, ayer], movs), HOY, 6);
    expect(filas(p).filter((f) => f[3] === "DECRETADO")).toEqual([["A", "2027-07-01", "400", "DECRETADO"]]);
  });

  it("tenencia cero o negativa: no hay pago; una especie sin movimientos tampoco", () => {
    const sinNada = proyectar(entrada([d1], { A: [] }), HOY, 6);
    expect(sinNada.pagos).toEqual([]);
    expect(proyectar(entrada([d1], { A: tiene(-5n) }), HOY, 6).pagos).toEqual([]);
    expect(proyectar(entrada([d1], {}), HOY, 6).pagos).toEqual([]);
  });

  it("la tenencia es la de HOY: una compra posterior no cuenta", () => {
    const futura: MovimientoTenencia[] = [...tiene(100n), { fecha: dia("2027-08-01"), cantidad: 900n }];
    expect(proyectar(entrada([d1], { A: futura }), HOY, 6).pagos[0]!.bruto.toString()).toBe("4000");
  });

  it("aritmética decimal exacta (0,1 × 3) y no muta la entrada", () => {
    const e = entrada([decreto("A", "2027-05-10", "2027-07-15", "0.1")], { A: tiene(3n) });
    const copia = JSON.stringify([...e.decretos]);
    expect(proyectar(e, HOY, 6).totalDecretado.toString()).toBe("0.3");
    expect(JSON.stringify([...e.decretos])).toBe(copia);
  });
});

describe("SUPUESTO · el último decreto, repetido año a año en la misma época", () => {
  // Último decreto de A: anunciado el 20-ene-2027, cuotas pagadas el 29-mar y el 29-sep de 2027 (la de septiembre aún es futura = decretada).
  const marzo = decreto("A", "2027-01-20", "2027-03-29", "44");
  const sept = decreto("A", "2027-01-20", "2027-09-29", "48", { cuota: 2 });
  const movs = { A: tiene(400n) };

  it("a 12 meses: lo decretado (sep-2027) y el supuesto de marzo-2028; la cuota de sep-2028 queda fuera del horizonte", () => {
    const p = proyectar(entrada([marzo, sept], movs), HOY, 12);
    expect(filas(p)).toEqual([["A", "2027-09-29", "19200", "DECRETADO"], ["A", "2028-03-29", "17600", "SUPUESTO"]]);
    expect([p.totalDecretado.toString(), p.totalSupuesto.toString(), p.total.toString()]).toEqual(["19200", "17600", "36800"]);
  });

  it("a 24 meses se repite año a año: mar-2028, sep-2028 y mar-2029; el 29-sep-2029 queda fuera", () => {
    const p = proyectar(entrada([marzo, sept], movs), HOY, 24);
    expect(filas(p).filter((f) => f[3] === "SUPUESTO").map((f) => f[1])).toEqual(["2028-03-29", "2028-09-29", "2029-03-29"]);
    expect(p.totalSupuesto.toString()).toBe("54400");
  });

  it("a 6 meses no hay supuesto (la primera repetición cae a los 9 meses)", () => {
    const p = proyectar(entrada([marzo, sept], movs), HOY, 6);
    expect(p.totalSupuesto.toString()).toBe("0");
    expect(p.pagos.every((x) => x.origen === "DECRETADO")).toBe(true);
  });

  it("solo se repite el decreto de la fecha de anuncio mayor (todas sus cuotas); los anteriores no", () => {
    const viejo = decreto("A", "2026-01-15", "2026-09-30", "30");
    const p = proyectar(entrada([viejo, marzo, sept], movs), HOY, 24);
    expect(p.pagos.filter((x) => x.origen === "SUPUESTO").every((x) => x.bruto.toString() === "17600" || x.bruto.toString() === "19200")).toBe(true);
    expect(p.pagos.some((x) => x.bruto.toString() === "12000")).toBe(false);
  });

  it("si el último decreto ya pasó hace más de un año, se repite la época que cae dentro del horizonte (no la que ya pasó)", () => {
    const viejo = decreto("A", "2025-02-10", "2025-04-10", "21");
    const p = proyectar(entrada([viejo], movs), HOY, 12);
    expect(filas(p)).toEqual([["A", "2028-04-10", "8400", "SUPUESTO"]]);
  });

  it("el borde: el supuesto que cae hoy mismo entra; el que cae el día en que se cumplen los meses (2028-01-01) no", () => {
    const hoyMismo = decreto("A", "2026-06-01", "2026-07-01", "10");
    const alFin = decreto("A", "2026-06-01", "2027-01-01", "10", { cuota: 2 });
    expect(filas(proyectar(entrada([hoyMismo, alFin], movs), HOY, 6))).toEqual([["A", "2027-07-01", "4000", "SUPUESTO"]]);
  });

  it("29 de febrero: un decreto pagado el 29-feb-2028 se repite el 28-feb-2029", () => {
    const bisiesto = decreto("A", "2028-01-10", "2028-02-29", "10");
    const p = proyectar(entrada([bisiesto], movs), dia("2028-07-01"), 12);
    expect(filas(p)).toEqual([["A", "2029-02-28", "4000", "SUPUESTO"]]);
  });
});

describe("SUPUESTO · sin contar doble (±45 días de un decretado de la misma especie)", () => {
  // Último decreto (anunciado 20-ene-2027) pagó el 29-mar-2027; su repetición del 29-mar-2028 es la candidata.
  const ultimo = decreto("A", "2027-01-20", "2027-03-29", "44");
  const movs = { A: tiene(400n), B: tiene(100n) };

  it("un decretado a 45 días de la candidata la anula; a 46, no", () => {
    const aMenos45 = decreto("A", "2026-11-01", "2028-05-13", "5");
    const aMas46 = decreto("A", "2026-11-01", "2028-05-14", "5");
    expect(filas(proyectar(entrada([ultimo, aMenos45], movs), HOY, 12)).map((f) => f[3])).toEqual(["DECRETADO"]);
    expect(filas(proyectar(entrada([ultimo, aMas46], movs), HOY, 12)).map((f) => f[3])).toEqual(["SUPUESTO", "DECRETADO"]);
  });

  it("también cuenta un decretado ANTERIOR a la candidata, a 45 días o menos", () => {
    const antes = decreto("A", "2026-11-01", "2028-02-13", "5");
    expect(filas(proyectar(entrada([ultimo, antes], movs), HOY, 12)).map((f) => f[3])).toEqual(["DECRETADO"]);
  });

  it("un decretado de OTRA especie no anula nada", () => {
    const deB = decreto("B", "2027-01-20", "2028-03-29", "7");
    const p = proyectar(entrada([ultimo, deB], movs), HOY, 12);
    expect(p.pagos.filter((x) => x.instrumentoId === "A").map((x) => x.origen)).toEqual(["SUPUESTO"]);
  });
});

describe("SUPUESTO · especie sin decreto previo", () => {
  it("con tenencia y sin ningún decreto: sin supuesto y se dice «sin decreto anterior»; con tenencia cero no se menciona", () => {
    const p = proyectar(entrada([decreto("A", "2027-01-20", "2027-09-29", "10")], { A: tiene(10n), B: tiene(5n), C: [] }), HOY, 12);
    expect(p.sinDecretoAnterior).toEqual(["B"]);
    expect(p.pagos.map((x) => x.instrumentoId)).toEqual(["A"]);
  });
});

describe("totales y barras por mes", () => {
  it("el total es decretado + supuesto; por mes se suman las especies; más meses nunca bajan el total", () => {
    const a = decreto("A", "2027-01-20", "2027-03-29", "44");
    const b = decreto("B", "2027-02-01", "2027-03-30", "10");
    const movs = { A: tiene(400n), B: tiene(100n) };
    const totales = HORIZONTES_MESES.map((m) => proyectar(entrada([a, b], movs), HOY, m).total);
    expect(totales[0]!.lte(totales[1]!) && totales[1]!.lte(totales[2]!)).toBe(true);
    const p = proyectar(entrada([a, b], movs), HOY, 12);
    expect(p.porMes.map((m) => [m.mes, m.supuestoBruto.toString()])).toEqual([["2028-03", "18600"]]);
    expect(p.total.toString()).toBe(p.totalDecretado.add(p.totalSupuesto).toString());
  });

  it("sin decretos ni tenencias: todo en cero, sin meses, sin pagos", () => {
    const p = proyectar(entrada([], {}), HOY, 12);
    expect([p.pagos, p.porMes, p.total.toString(), p.sinDecretoAnterior]).toEqual([[], [], "0", []]);
  });

  it("muchos decretos (5.000) en un instante razonable", () => {
    const muchos = Array.from({ length: 5_000 }, (_, i) => decreto(`E${i % 40}`, "2027-01-20", "2027-09-29", "1"));
    const movs = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`E${i}`, tiene(1n)]));
    expect(proyectar(entrada(muchos, movs), HOY, 24).pagos.length).toBeGreaterThan(5_000);
  });
});

describe("DECRETADO · el cobro pendiente (ex vencida, pago de hoy en adelante) es de quien tenía las acciones al cierre antes de la ex", () => {
  const pendiente = (extra: Partial<DecretoEntrada> = {}) => decreto("A", "2027-05-10", "2027-07-10", "40", { fechaEx: dia("2027-06-20"), ...extra });
  const mov = (fecha: string, cantidad: bigint): MovimientoTenencia => ({ fecha: dia(fecha), cantidad });

  it("lo que tenía a tiempo se cobra aunque ya lo haya vendido todo (la tenencia de hoy es cero)", () => {
    const p = proyectar(entrada([pendiente()], { A: [mov("2027-05-05", 400n), mov("2027-06-25", -400n)] }), HOY, 6);
    expect(filas(p)).toEqual([["A", "2027-07-10", "16000", "DECRETADO"]]);
    expect(p.totalDecretado.toString()).toBe("16000");
  });

  it("lo comprado DESPUÉS de la ex no cobra ese decreto: se cuenta lo que había antes, no la tenencia de hoy", () => {
    const p = proyectar(entrada([pendiente()], { A: [mov("2027-05-05", 400n), mov("2027-06-25", 100n)] }), HOY, 6);
    expect(filas(p).filter((f) => f[3] === "DECRETADO")).toEqual([["A", "2027-07-10", "16000", "DECRETADO"]]);
  });

  it("si todo se compró después de la ex, no hay cobro pendiente", () => {
    const p = proyectar(entrada([pendiente()], { A: [mov("2027-06-25", 400n)] }), HOY, 6);
    expect(filas(p).filter((f) => f[3] === "DECRETADO")).toEqual([]);
  });

  it("la ex que todavía no pasó sigue con la tenencia de hoy", () => {
    const futuro = decreto("A", "2027-05-10", "2027-07-20", "40", { fechaEx: dia("2027-07-10") });
    const p = proyectar(entrada([futuro], { A: [mov("2027-05-05", 400n), mov("2027-06-25", 100n)] }), HOY, 6);
    expect(filas(p).filter((f) => f[3] === "DECRETADO")).toEqual([["A", "2027-07-20", "20000", "DECRETADO"]]);
  });
});
