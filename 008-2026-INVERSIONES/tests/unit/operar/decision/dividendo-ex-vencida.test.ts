// 18b · la fecha ex ya pasó y el pago está pendiente (pago ≥ hoy): quien tenía las acciones a tiempo cobra aunque venda.
// «A tiempo» lo decide la regla de cobro de dividendo.ts (ANTES de la ex = CUMPLE, el tramo de la ex = POR_VERIFICAR, DESPUÉS = NO_CUMPLE),
// aplicada a la tenencia por operación. Datos inventados (FICTICIA-*, 2027): ex el 2-jun, pago el 16-jun, hoy el 9-jun.
import { describe, expect, it } from "vitest";
import { pagosPendientes, proximos, type Proximo } from "@/datos-oficiales/decretos/proximos";
import { dividendosPorCobrar, type EntradaPorCobrar } from "@/operar/decision/dividendo";
import type { MovimientoTenencia } from "@/plan/tenencia";
import type { CalendarioBvc } from "@/precios/negociacion";
import { CALENDARIO, D, decreto, dia, HOY } from "./apoyo/calculos.ficticio";

const EX = "2027-06-02";
const PAGO = "2027-06-16";
const mov = (fecha: string, cantidad: bigint): MovimientoTenencia => ({ fecha: dia(fecha), cantidad });
const pendientes = (movs: MovimientoTenencia[], c = {}): Proximo[] =>
  pagosPendientes([decreto({ fechaEx: dia(EX), fechaPago: dia(PAGO), ...c })], new Map([["ins-a", movs]]), HOY);
const entrada = (movs: MovimientoTenencia[], c: Partial<EntradaPorCobrar> = {}): EntradaPorCobrar => ({
  pagosPendientes: pendientes(movs), movimientos: movs, especie: "FICTA", lado: "VENTA", hoy: HOY, calendario: CALENDARIO, ...c,
});

describe("dividendo por cobrar · la ex vencida y el pago pendiente", () => {
  it("compró antes de la ex: CUMPLE, con el bruto de lo que tenía y la fecha de pago", () => {
    const [r, ...otros] = dividendosPorCobrar(entrada([mov("2027-05-20", 100n)]));
    expect(otros).toHaveLength(0);
    expect(r?.cobra).toBe("CUMPLE");
    expect(r?.fechaEx).toEqual(dia(EX));
    expect(r?.fechaPago).toEqual(dia(PAGO));
    expect(r?.bruto?.toString()).toBe("250");
    expect(r?.brutoPorVerificar).toBeNull();
  });

  it("el último día hábil antes de la ex todavía cumple", () => {
    expect(dividendosPorCobrar(entrada([mov("2027-06-01", 100n)]))[0]?.cobra).toBe("CUMPLE");
  });

  it("aunque venda todo hoy, lo que tenía a tiempo lo cobra", () => {
    const movs = [mov("2027-05-20", 100n), mov("2027-06-09", -100n)];
    const r = dividendosPorCobrar(entrada(movs))[0];
    expect(r?.cobra).toBe("CUMPLE");
    expect(r?.bruto?.toString()).toBe("250");
  });

  it("lo vendido ANTES de la ex no cobra; lo que queda, sí", () => {
    const movs = [mov("2027-05-20", 100n), mov("2027-05-25", -60n)];
    expect(dividendosPorCobrar(entrada(movs))[0]?.bruto?.toString()).toBe("100");
  });

  it("comprado el día de la ex: POR_VERIFICAR, sin afirmar que lo cobra", () => {
    const r = dividendosPorCobrar(entrada([mov(EX, 100n)]))[0];
    expect(r?.cobra).toBe("POR_VERIFICAR");
    expect(r?.bruto).toBeNull();
    expect(r?.brutoPorVerificar?.toString()).toBe("250");
  });

  it("una parte a tiempo y otra cerca de la ex: lo seguro es CUMPLE y lo dudoso va aparte", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov(EX, 40n)]))[0];
    expect(r?.cobra).toBe("CUMPLE");
    expect(r?.bruto?.toString()).toBe("250");
    expect(r?.brutoPorVerificar?.toString()).toBe("100");
  });

  it("comprado después de la ex: NO_CUMPLE, sin ninguna cifra (no es una pérdida: igual no lo cobraba)", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-06-04", 100n)]))[0];
    expect(r?.cobra).toBe("NO_CUMPLE");
    expect(r?.bruto).toBeNull();
    expect(r?.brutoPorVerificar).toBeNull();
  });

  it("el calendario sin sembrar: nunca un hecho, POR_VERIFICAR", () => {
    const sinAnio: CalendarioBvc = { noHabiles: new Set(), aniosCubiertos: new Set() };
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n)], { calendario: sinAnio }))[0];
    expect(r?.cobra).toBe("POR_VERIFICAR");
    expect(r?.bruto).toBeNull();
  });

  it("solo una venta: en una compra no hay nada que decir de lo que ya tenía", () => {
    expect(dividendosPorCobrar(entrada([mov("2027-05-20", 100n)], { lado: "COMPRA" }))).toEqual([]);
  });

  it("la ex que todavía no pasó no es un por cobrar (sigue como hoy)", () => {
    const futuros = proximos([decreto({ fechaEx: dia("2027-06-16"), fechaPago: dia("2027-06-23") })], new Map([["ins-a", [mov("2027-05-20", 100n)]]]), HOY);
    expect(dividendosPorCobrar(entrada([mov("2027-05-20", 100n)], { pagosPendientes: futuros }))).toEqual([]);
  });

  it("un pago que ya llegó (pago < hoy) no está pendiente", () => {
    const ya = [{ ...pendientes([mov("2027-05-20", 100n)])[0]!, fechaPago: dia("2027-06-08") }];
    expect(dividendosPorCobrar(entrada([mov("2027-05-20", 100n)], { pagosPendientes: ya }))).toEqual([]);
  });

  it("otra especie y un decreto sin dinero por acción no cuentan", () => {
    const movs = [mov("2027-05-20", 100n)];
    expect(dividendosPorCobrar(entrada(movs, { especie: "FICTB" }))).toEqual([]);
    expect(dividendosPorCobrar(entrada(movs, { pagosPendientes: pendientes(movs, { tipo: "FRACCION_ESCISION", valorPorAccion: D(0) }) }))).toEqual([]);
  });

  it("sin acciones al cierre previo a la ex: NO_CUMPLE (nunca cero pesos «por cobrar»)", () => {
    expect(dividendosPorCobrar(entrada([]))[0]?.cobra).toBe("NO_CUMPLE");
  });

  // M1 · una venta HECHA EL DÍA DE LA EX es del tramo dudoso, como cobraSegun(VENTA, EN_DUDA) = POR_VERIFICAR; la de después de la ex no quita nada.
  it("tenía 100 al cierre previo y vendió 100 el día de la ex: POR_VERIFICAR, nunca CUMPLE", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov(EX, -100n)]))[0];
    expect(r?.cobra).toBe("POR_VERIFICAR");
    expect(r?.bruto).toBeNull();
    expect(r?.brutoPorVerificar?.toString()).toBe("250");
  });

  it("vendió 40 de 100 el día de la ex: 60 seguras y 40 por verificar", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov(EX, -40n)]))[0];
    expect(r?.cobra).toBe("CUMPLE");
    expect(r?.bruto?.toString()).toBe("150");
    expect(r?.brutoPorVerificar?.toString()).toBe("100");
  });

  it("lo vendido antes de la ex quita lo seguro; lo vendido ese día va al tramo dudoso", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov("2027-05-25", -20n), mov(EX, -40n)]))[0];
    expect(r?.bruto?.toString()).toBe("100");
    expect(r?.brutoPorVerificar?.toString()).toBe("100");
  });

  it("lo vendido después de la ex (y hasta hoy) no quita nada", () => {
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov("2027-06-03", -100n)]))[0];
    expect(r?.cobra).toBe("CUMPLE");
    expect(r?.bruto?.toString()).toBe("250");
    expect(r?.brutoPorVerificar).toBeNull();
  });

  it("el calendario sin sembrar y una venta el día de la ex: todo lo que había hasta la ex queda por verificar", () => {
    const sinAnio: CalendarioBvc = { noHabiles: new Set(), aniosCubiertos: new Set() };
    const r = dividendosPorCobrar(entrada([mov("2027-05-20", 100n), mov(EX, -40n)], { calendario: sinAnio }))[0];
    expect(r?.cobra).toBe("POR_VERIFICAR");
    expect(r?.brutoPorVerificar?.toString()).toBe("250");
  });

  // L1 · varias cuotas, varias ex, festivos y años sin sembrar.
  it("dos cuotas de la misma ex: los valores se suman en una sola fila", () => {
    const movs = [mov("2027-05-20", 100n)];
    const dos = pagosPendientes([decreto({ fechaEx: dia(EX), fechaPago: dia(PAGO) }), decreto({ id: "dec-2", cuota: 2, valorPorAccion: D("1.5"), fechaEx: dia(EX), fechaPago: dia(PAGO) })], new Map([["ins-a", movs]]), HOY);
    const filas = dividendosPorCobrar(entrada(movs, { pagosPendientes: dos }));
    expect(filas).toHaveLength(1);
    expect(filas[0]?.valorPorAccion.toString()).toBe("4");
    expect(filas[0]?.bruto?.toString()).toBe("400");
  });

  it("dos ex distintas pendientes a la vez: dos filas, por fecha ex, cada una con su tenencia", () => {
    const movs = [mov("2027-05-20", 100n), mov("2027-06-03", 50n)];
    const dos = pagosPendientes([
      decreto({ id: "dec-2", cuota: 2, valorPorAccion: D("1"), fechaEx: dia("2027-06-04"), fechaPago: dia("2027-06-18") }),
      decreto({ fechaEx: dia(EX), fechaPago: dia(PAGO) }),
    ], new Map([["ins-a", movs]]), HOY);
    const filas = dividendosPorCobrar(entrada(movs, { pagosPendientes: dos }));
    // La del 2-jun cuenta las 100 (la compra del 3-jun llegó después de esa ex); la del 4-jun, las 150 al cierre del 3-jun, a $ 1.
    expect(filas.map((f) => [f.fechaEx.toISOString().slice(0, 10), f.cobra, f.bruto?.toString()])).toEqual([[EX, "CUMPLE", "250"], ["2027-06-04", "CUMPLE", "150"]]);
  });

  it("ex en lunes después de un festivo: el cierre previo retrocede al jueves, no al viernes festivo", () => {
    const festivo: CalendarioBvc = { noHabiles: new Set(["2027-06-04"]), aniosCubiertos: new Set([2027]) };
    const ex = "2027-06-07";
    const con = (movs: MovimientoTenencia[]) => dividendosPorCobrar(entrada(movs, { calendario: festivo, pagosPendientes: pagosPendientes([decreto({ fechaEx: dia(ex), fechaPago: dia(PAGO) })], new Map([["ins-a", movs]]), HOY) }))[0];
    expect(con([mov("2027-06-03", 100n)])?.cobra).toBe("CUMPLE");
    const viernes = con([mov("2027-06-04", 100n)]);
    expect(viernes?.cobra).toBe("POR_VERIFICAR");
    expect(viernes?.brutoPorVerificar?.toString()).toBe("250");
  });

  it("ex en enero con el cierre previo en un año anterior sin calendario sembrado: POR_VERIFICAR", () => {
    const hoy = dia("2027-01-12");
    const movs = [mov("2026-12-15", 100n)];
    const e: EntradaPorCobrar = {
      pagosPendientes: pagosPendientes([decreto({ fechaEx: dia("2027-01-04"), fechaPago: dia("2027-01-20") })], new Map([["ins-a", movs]]), hoy),
      movimientos: movs, especie: "FICTA", lado: "VENTA", hoy,
      // El 1-ene es festivo (sembrado en 2027): el cierre previo a la ex del lunes 4-ene cae en 2026, año sin sembrar.
      calendario: { noHabiles: new Set(["2027-01-01"]), aniosCubiertos: new Set([2027]) },
    };
    const r = dividendosPorCobrar(e)[0];
    expect(r?.cobra).toBe("POR_VERIFICAR");
    expect(r?.bruto).toBeNull();
    expect(r?.brutoPorVerificar?.toString()).toBe("250");
  });

  // L2 · varias cuotas de la misma ex con pagos en fechas distintas: se muestra la más tardía (el mismo criterio de efectoDelDividendo).
  it("dos cuotas de la misma ex con pagos en fechas distintas: la fila lleva la fecha de pago más tardía", () => {
    const movs = [mov("2027-05-20", 100n)];
    const dos = pagosPendientes([decreto({ fechaEx: dia(EX), fechaPago: dia(PAGO) }), decreto({ id: "dec-2", cuota: 2, fechaEx: dia(EX), fechaPago: dia("2027-06-23") })], new Map([["ins-a", movs]]), HOY);
    const filas = dividendosPorCobrar(entrada(movs, { pagosPendientes: dos }));
    expect(filas).toHaveLength(1);
    expect(filas[0]?.fechaPago).toEqual(dia("2027-06-23"));
  });

  it("no cambia lo que recibe", () => {
    const e = entrada([mov("2027-05-20", 100n)]);
    const antes = JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    dividendosPorCobrar(e);
    expect(JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v))).toBe(antes);
  });
});
