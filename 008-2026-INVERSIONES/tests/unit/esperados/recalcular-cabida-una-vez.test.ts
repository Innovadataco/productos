// INV-SPEC-18 · F3c (ROJO) · B4 (code-review F3): en la ruta --aplicar, `exigirCabidaDelPlan` se llamaba dos veces (recalcular.ts y, otra vez, guardarPlan): inocuo pero
// redundante. Debe quedar UNA sola vez por corrida, en el ensayo (que valida que todo cabe sin tocar la base) y al aplicar. guardarPlan, usado solo, sigue validando la cabida
// por su cuenta (nunca toca la base con un valor que no cabe). Doble de la lectura y de la base; guardarPlan y la cabida son los reales. Datos ficticios.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoRecalculo } from "@/esperados/contexto";
import { guardarPlan } from "@/esperados/guardar";
import { planificar } from "@/esperados/planificar";
import { ErrorEsperados, recalcularEsperados } from "@/esperados/recalcular";
import { D, F, FICT_A, TENENCIA_100, decreto, esperado } from "./apoyo";

const mocks = vi.hoisted(() => ({ cabida: vi.fn(), leerContexto: vi.fn() }));
vi.mock("@/conciliacion/leer", () => ({ enSoloLectura: async (db: unknown, leer: (tx: unknown) => Promise<unknown>) => leer(db) }));
vi.mock("@/esperados/contexto", () => ({ leerContexto: mocks.leerContexto }));
vi.mock("@/esperados/cabida", async (original) => {
  const real = await original<typeof import("@/esperados/cabida")>();
  mocks.cabida.mockImplementation(real.exigirCabidaDelPlan);
  return { ...real, exigirCabidaDelPlan: mocks.cabida };
});

const contexto = (): ContextoRecalculo => ({
  decretos: { vigentes: [decreto()], anulados: [] }, movimientos: new Map([[FICT_A, TENENCIA_100]]), grupos: [],
  trmPorFechaDePago: new Map(), trmDePagosReales: new Map(), parametro: null, guardados: [],
});

/** Una base falsa: `$connect` (es un cliente), `$transaction` que le pasa la transacción, y la transacción que acepta todo. */
function baseFalsa() {
  const tx = {
    $executeRaw: async () => 0,
    movimientoEsperado: { groupBy: async () => [], updateMany: async () => ({ count: 1 }), create: async () => ({ id: "fict-id" }) },
  };
  return { $connect: async () => undefined, $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) } as never;
}

beforeEach(() => {
  mocks.cabida.mockClear();
  mocks.leerContexto.mockReset().mockImplementation(async () => contexto());
});

describe("exigirCabidaDelPlan se llama UNA vez por corrida", () => {
  it("--aplicar: una sola vez (no una en recalcular.ts y otra en guardarPlan)", async () => {
    const r = await recalcularEsperados(baseFalsa(), { origen: "cli", aplicar: true, hoy: F.hoy });
    expect(r.escritas).toBe(1);
    expect(mocks.cabida).toHaveBeenCalledTimes(1);
  });

  it("ensayo: una sola vez (valida que todo cabe aunque no escriba)", async () => {
    const r = await recalcularEsperados(baseFalsa(), { origen: "cli", aplicar: false, hoy: F.hoy });
    expect(r.escritas).toBe(0);
    expect(mocks.cabida).toHaveBeenCalledTimes(1);
  });

  it("un valor que no cabe sigue siendo VALOR_FUERA_DE_RANGO en el ensayo y al aplicar, y no toca la base", async () => {
    mocks.leerContexto.mockImplementation(async () => ({ ...contexto(), decretos: { vigentes: [decreto({ valorPorAccion: D("100000000000000000000") })], anulados: [] } }));
    for (const aplicar of [false, true]) {
      await expect(recalcularEsperados(baseFalsa(), { origen: "cli", aplicar, hoy: F.hoy })).rejects.toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO" });
    }
  });

  it("CONTROL (verde): guardarPlan usado solo sigue validando la cabida por su cuenta (una vez) y rechaza un valor que no cabe sin tocar la base", async () => {
    mocks.cabida.mockClear();
    await guardarPlan(baseFalsa(), planificar([esperado()], []));
    expect(mocks.cabida).toHaveBeenCalledTimes(1);
    const toca = vi.fn(async () => 0);
    const base = { $executeRaw: toca, $transaction: toca } as never;
    await expect(guardarPlan(base, planificar([esperado({ bruto: D("1000000000000000000") })], []))).rejects.toBeInstanceOf(ErrorEsperados);
    expect(toca).not.toHaveBeenCalled();
  });
});
