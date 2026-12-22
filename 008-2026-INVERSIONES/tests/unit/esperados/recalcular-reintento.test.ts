// INV-SPEC-18 · F3c (ROJO) · M3 (code-review F3) y B3 (security-review F3): la lectura del recálculo y su escritura van en transacciones distintas, así que dos recálculos de la
// MISMA especie pueden cruzarse: el segundo planifica contra una versión que el primero ya retiró y guardarPlan falla con CONFLICTO_CONCURRENTE (falla cerrada: no escribe nada).
// Sin reintento, el esperado quedaba con el cálculo viejo hasta el siguiente cambio. Decisión: ante CONFLICTO_CONCURRENTE el recálculo reintenta UNA vez, RELEYENDO todo
// (contexto y plan nuevos); un segundo conflicto se reporta (código CONFLICTO_CONCURRENTE); otro error no reintenta; el ensayo (sin aplicar) no escribe y no reintenta nada.
// Doble de la lectura y de la escritura (sin base); la prueba con dos recálculos reales concurrentes está en tests/integracion/esperados-recalculo-al-guardar.test.ts. Datos ficticios.
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoRecalculo } from "@/esperados/contexto";
import { ErrorEsperados, recalcularEsperados } from "@/esperados/recalcular";
import type { Plan } from "@/esperados/planificar";
import { F, FICT_A, TENENCIA_100, decreto } from "./apoyo";

const mocks = vi.hoisted(() => ({ leerContexto: vi.fn(), guardarPlan: vi.fn() }));
vi.mock("@/conciliacion/leer", () => ({ enSoloLectura: async (db: unknown, leer: (tx: unknown) => Promise<unknown>) => leer(db) }));
vi.mock("@/esperados/contexto", () => ({ leerContexto: mocks.leerContexto }));
vi.mock("@/esperados/guardar", () => ({ guardarPlan: mocks.guardarPlan }));

const contexto = (): ContextoRecalculo => ({
  decretos: { vigentes: [decreto()], anulados: [] }, movimientos: new Map([[FICT_A, TENENCIA_100]]), grupos: [],
  trmPorFechaDePago: new Map(), trmDePagosReales: new Map(), parametro: null, guardados: [],
});
const cliente = { $connect: async () => undefined } as never;
const recalcular = (aplicar = true) => recalcularEsperados(cliente, { origen: "decreto", aplicar, instrumentoIds: [FICT_A], hoy: F.hoy });
const conflicto = () => new ErrorEsperados("CONFLICTO_CONCURRENTE");

beforeEach(() => {
  mocks.leerContexto.mockReset().mockImplementation(async () => contexto());
  mocks.guardarPlan.mockReset();
});

describe("recalcularEsperados · reintenta UNA vez ante CONFLICTO_CONCURRENTE", () => {
  it("un conflicto en el primer intento: relee todo, vuelve a planificar y acaba bien, sin error", async () => {
    mocks.guardarPlan.mockRejectedValueOnce(conflicto()).mockResolvedValueOnce({ escritas: 1 });
    const r = await recalcular();
    expect(mocks.leerContexto, "el reintento relee el contexto").toHaveBeenCalledTimes(2);
    expect(mocks.guardarPlan).toHaveBeenCalledTimes(2);
    const [primero, segundo] = mocks.guardarPlan.mock.calls.map((c) => c[1] as Plan);
    expect(segundo, "el plan del reintento es uno nuevo, no el del primer intento").not.toBe(primero);
    expect(r.escritas).toBe(1);
    expect(r.huella).toMatch(/^\[esperados\] origen=decreto nuevos=1 .* codigo=OK$/);
  });

  it("un segundo conflicto SÍ se reporta: ErrorEsperados con código CONFLICTO_CONCURRENTE, tras exactamente dos intentos (no reintenta sin fin)", async () => {
    mocks.guardarPlan.mockRejectedValue(conflicto());
    const error = await recalcular().then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(ErrorEsperados);
    expect(error).toMatchObject({ codigo: "CONFLICTO_CONCURRENTE", message: "CONFLICTO_CONCURRENTE" });
    expect(mocks.leerContexto).toHaveBeenCalledTimes(2);
    expect(mocks.guardarPlan).toHaveBeenCalledTimes(2);
  });

  it("CONTROL (verde): sin conflicto, un solo intento", async () => {
    mocks.guardarPlan.mockResolvedValue({ escritas: 1 });
    await recalcular();
    expect([mocks.leerContexto.mock.calls.length, mocks.guardarPlan.mock.calls.length]).toEqual([1, 1]);
  });

  it("CONTROL (verde): otro error (VALOR_FUERA_DE_RANGO) NO reintenta y sube con su código", async () => {
    mocks.guardarPlan.mockRejectedValue(new ErrorEsperados("VALOR_FUERA_DE_RANGO"));
    await expect(recalcular()).rejects.toMatchObject({ codigo: "VALOR_FUERA_DE_RANGO" });
    expect([mocks.leerContexto.mock.calls.length, mocks.guardarPlan.mock.calls.length]).toEqual([1, 1]);
  });

  it("CONTROL (verde): el ensayo (sin aplicar) no escribe y no reintenta", async () => {
    const r = await recalcular(false);
    expect(mocks.guardarPlan).not.toHaveBeenCalled();
    expect(mocks.leerContexto).toHaveBeenCalledTimes(1);
    expect(r.escritas).toBe(0);
    expect(r.huella).toMatch(/^\[esperados\] origen=decreto nuevos=1 versiones=0 .* codigo=OK$/);
  });
});
