// Próximos ex-dividendos (fase C, C5b: src/datos-oficiales/decretos/proximos.ts). Puro: los decretos vigentes, no
// anulados y con fecha ex mayor o igual a hoy, en orden, con la tenencia de la especie y el bruto ESTIMADO. Datos
// inventados: especies FICT*, números raros, fechas de 2027.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { pagosPendientes, pagosPendientesEnUsd, proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const D = (v: string) => new Prisma.Decimal(v);
const HOY = dia("2027-06-09");

const vigente = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, valorPorAccion: D("2.613719"),
  moneda: "COP", fechaAnuncio: dia("2027-03-17"), fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23"), referenciaOficial: "sfc:FICT-1237", version: 1,
  vigente: true, anulada: false, ...c,
});
const MOVS = new Map([
  ["ins-a", [{ fecha: dia("2027-02-03"), cantidad: 1237n }, { fecha: dia("2027-06-08"), cantidad: 311n }, { fecha: dia("2027-06-09"), cantidad: 97n }]],
  ["ins-b", [{ fecha: dia("2027-02-03"), cantidad: 113n }, { fecha: dia("2027-04-07"), cantidad: -131n }]],
]);

describe("decretos · próximos ex-dividendos", () => {
  it("solo los vigentes y no anulados con ex ≥ hoy: la ex de hoy entra, la de ayer no", () => {
    const r = proximos([
      vigente({ id: "ayer", fechaEx: dia("2027-06-08"), fechaPago: dia("2027-06-15") }),
      vigente({ id: "hoy", cuota: 2, fechaEx: HOY }),
      vigente({ id: "retirada", cuota: 3, vigente: false }),
      vigente({ id: "anulada", cuota: 4, anulada: true }),
      vigente({ id: "luego", cuota: 5 }),
    ], MOVS, HOY);
    expect(r.map((p) => p.id)).toEqual(["hoy", "luego"]);
    expect(r.every((p) => !("vigente" in p) && !("anulada" in p))).toBe(true);
  });

  it("orden: fecha ex, especie, cuota, tipo e id", () => {
    const r = proximos([
      vigente({ id: "z", instrumentoId: "ins-b", nemotecnico: "FICTB", fechaEx: dia("2027-06-16") }),
      vigente({ id: "c", tipo: "EXTRAORDINARIO", fechaEx: dia("2027-06-16") }),
      vigente({ id: "b", fechaEx: dia("2027-06-16") }),
      vigente({ id: "a", cuota: 2, fechaEx: dia("2027-06-16") }),
      vigente({ id: "primero", fechaEx: dia("2027-06-10") }),
    ], MOVS, HOY);
    expect(r.map((p) => p.id)).toEqual(["primero", "b", "c", "a", "z"]);
  });

  it("tenencia de hoy (o, si la ex es hoy, la del cierre de ayer) y bruto estimado = valor × tenencia, exacto", () => {
    const [hoy, luego] = proximos([vigente({ id: "hoy", fechaEx: HOY }), vigente({ id: "luego", cuota: 2 })], MOVS, HOY);
    expect(hoy).toMatchObject({ id: "hoy", tenencia: 1548n });
    expect(hoy!.brutoEstimado!.toFixed(6)).toBe("4046.037012");
    expect(luego).toMatchObject({ id: "luego", tenencia: 1645n });
    expect(luego!.brutoEstimado!.toFixed(6)).toBe("4299.567755");
  });

  it("sin tenencia el bruto estimado es 0; con tenencia negativa (datos incompletos) no se estima: null", () => {
    const r = proximos([vigente({ id: "sin", instrumentoId: "ins-c" }), vigente({ id: "neg", instrumentoId: "ins-b", nemotecnico: "FICTB" })], MOVS, HOY);
    expect(r.map((p) => [p.id, p.tenencia, p.brutoEstimado?.toFixed(6) ?? null])).toEqual([["sin", 0n, "0.000000"], ["neg", -18n, null]]);
  });

  it("lista vacía: nada", () => {
    expect(proximos([], MOVS, HOY)).toEqual([]);
  });
});

describe("decretos · pagos pendientes (ex pasada, pago desde hoy)", () => {
  // La ex fue el 2027-06-02 (tenencia al cierre del 2027-06-01: 1237 + 0) y el pago llega el 2027-06-12.
  const pendiente = (c: Partial<DecretoVigente> = {}): DecretoVigente => vigente({ id: "pend", fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12"), ...c });

  it("solo los vigentes y no anulados con ex < hoy y pago ≥ hoy: el pago de hoy entra, el de ayer no, la ex de hoy tampoco", () => {
    const r = pagosPendientes([
      pendiente({ id: "pend" }),
      pendiente({ id: "pago-hoy", cuota: 2, fechaPago: HOY }),
      pendiente({ id: "pago-ayer", cuota: 3, fechaPago: dia("2027-06-08") }),
      pendiente({ id: "ex-hoy", cuota: 4, fechaEx: HOY }),
      pendiente({ id: "retirada", cuota: 5, vigente: false }),
      pendiente({ id: "anulada", cuota: 6, anulada: true }),
    ], MOVS, HOY);
    expect(r.map((p) => p.id)).toEqual(["pago-hoy", "pend"]); // por fecha de pago
    expect(r.every((p) => !("vigente" in p) && !("anulada" in p))).toBe(true);
  });

  it("la tenencia es la del cierre del día anterior a la ex y el bruto estimado = valor × esa tenencia, exacto", () => {
    const [p] = pagosPendientes([pendiente()], MOVS, HOY);
    expect(p).toMatchObject({ id: "pend", tenencia: 1237n });
    expect(p!.brutoEstimado!.toFixed(6)).toBe("3233.170403");
  });

  it("los decretos que `proximos` ya da no se repiten aquí: los dos listados no comparten ninguno", () => {
    const todos = [pendiente({ id: "a" }), vigente({ id: "b", fechaEx: dia("2027-06-16") }), vigente({ id: "c", fechaEx: HOY })];
    const ids = (l: readonly { readonly id: string }[]) => l.map((x) => x.id);
    expect(ids(pagosPendientes(todos, MOVS, HOY))).toEqual(["a"]);
    expect(ids(proximos(todos, MOVS, HOY)).sort()).toEqual(["b", "c"]);
  });

  it("orden: fecha de pago, fecha ex, especie, cuota e id; con tenencia negativa no se estima (null)", () => {
    const r = pagosPendientes([
      pendiente({ id: "z", fechaPago: dia("2027-06-20") }),
      pendiente({ id: "b", cuota: 2 }),
      pendiente({ id: "a", cuota: 1 }),
      pendiente({ id: "neg", instrumentoId: "ins-b", nemotecnico: "FICTB", cuota: 3 }),
    ], MOVS, HOY);
    expect(r.map((p) => p.id)).toEqual(["a", "b", "neg", "z"]); // misma fecha de pago y de ex: especie, luego cuota
    expect(r.find((p) => p.id === "neg")!.brutoEstimado).toBeNull();
  });

  it("lista vacía: nada", () => {
    expect(pagosPendientes([], MOVS, HOY)).toEqual([]);
  });
});

describe("decretos en USD (DIV-USD) · no entran a la cuenta en pesos, se listan aparte", () => {
  const enUsd = (c: Partial<DecretoVigente> = {}): DecretoVigente => vigente({ id: "usd", moneda: "USD", valorPorAccion: D("0.2"), cuota: 7, ...c });

  it("proximos y pagosPendientes dejan fuera el decreto en USD: el resultado en pesos es idéntico con y sin él", () => {
    const pesos = [vigente({ id: "luego", cuota: 5 }), vigente({ id: "hoy", cuota: 2, fechaEx: HOY }), vigente({ id: "pend", cuota: 3, fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12") })];
    const conUsd = [...pesos, enUsd({ id: "usd-prox" }), enUsd({ id: "usd-pend", fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12") })];
    expect(proximos(conUsd, MOVS, HOY)).toEqual(proximos(pesos, MOVS, HOY));
    expect(pagosPendientes(conUsd, MOVS, HOY)).toEqual(pagosPendientes(pesos, MOVS, HOY));
    expect(proximos([enUsd()], MOVS, HOY)).toEqual([]);
    expect(pagosPendientes([enUsd({ fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12") })], MOVS, HOY)).toEqual([]);
  });

  it("proximosEnUsd: solo los de USD vigentes, no anulados y con ex ≥ hoy; el valor y el bruto quedan en dólares, exactos, sin convertir", () => {
    const r = proximosEnUsd([
      enUsd({ id: "a" }), vigente({ id: "pesos" }), enUsd({ id: "retirada", cuota: 8, vigente: false }), enUsd({ id: "anulada", cuota: 9, anulada: true }),
      enUsd({ id: "ayer", cuota: 10, fechaEx: dia("2027-06-08"), fechaPago: dia("2027-06-15") }),
    ], MOVS, HOY);
    expect(r.map((p) => p.id)).toEqual(["a"]);
    expect(r[0]).toMatchObject({ moneda: "USD", tenencia: 1645n });
    expect(r[0]!.valorPorAccionUsd.toFixed(6)).toBe("0.200000");
    expect(r[0]!.brutoEstimadoUsd!.toFixed(6)).toBe("329.000000");
    expect(Object.keys(r[0]!)).not.toContain("valorPorAccion");
    expect(Object.keys(r[0]!)).not.toContain("brutoEstimado");
  });

  it("proximosEnUsd con tenencia negativa no estima; sin tenencia, 0", () => {
    const r = proximosEnUsd([enUsd({ id: "sin", instrumentoId: "ins-c" }), enUsd({ id: "neg", instrumentoId: "ins-b", nemotecnico: "FICTB", cuota: 8 })], MOVS, HOY);
    expect(r.map((p) => [p.id, p.tenencia, p.brutoEstimadoUsd?.toFixed(6) ?? null])).toEqual([["sin", 0n, "0.000000"], ["neg", -18n, null]]);
  });

  it("pagosPendientesEnUsd: ex pasada y pago desde hoy, por fecha de pago; no repite los de proximosEnUsd", () => {
    const todos = [enUsd({ id: "pend", fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12") }), enUsd({ id: "prox", cuota: 8, fechaEx: dia("2027-06-16") }), vigente({ id: "pesos", fechaEx: dia("2027-06-02"), fechaPago: dia("2027-06-12") })];
    expect(pagosPendientesEnUsd(todos, MOVS, HOY).map((p) => p.id)).toEqual(["pend"]);
    expect(proximosEnUsd(todos, MOVS, HOY).map((p) => p.id)).toEqual(["prox"]);
    expect(pagosPendientesEnUsd([], MOVS, HOY)).toEqual([]);
    expect(proximosEnUsd([], MOVS, HOY)).toEqual([]);
  });
});
