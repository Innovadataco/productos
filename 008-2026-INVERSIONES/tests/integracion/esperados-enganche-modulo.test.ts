// INV-SPEC-18 · F3c (ROJO) · M4 (code-review F3) y A1: si el enganche del CLI no puede CARGAR el módulo del recálculo (`await import(...)` en
// src/cli/recalcular-cargando-modulo.ts, que la siembra usa por omisión y que scripts/importar-decretos.ts inyecta: fallaba por «server-only» sin la condición react-server), el decreto queda guardado, el guardado devuelve éxito y la
// huella dice `codigo=MODULO_NO_CARGA` (no un ERROR_INTERNO mudo), sin el mensaje del error del import, que puede traer rutas, nemotécnicos, ids o valores.
// La prueba de proceso con tsx real (sin la condición) está en cli-decretos.test.ts; esta fija el contrato del enganche en proceso, contra la base de PRUEBAS. Datos ficticios.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearDueno, crearEspecie, exigirBasePruebas, fechasPasadas, guardarCuotas, type Dueno } from "./apoyo/esperados-siembra";

const MENSAJE_DEL_IMPORT = "No se pudo cargar FICTM 4.291731 fict-id-0001";
vi.mock("@/esperados/recalcular", () => {
  throw new Error(MENSAJE_DEL_IMPORT);
});

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-6);
const NEMO = `FMOD${corrida}`;
let dueno: Dueno;
let instrumentoId = "";

beforeAll(async () => {
  await exigirBasePruebas(db);
  dueno = await crearDueno(db, `enganche-modulo-${corrida.toLowerCase()}`);
  instrumentoId = await crearEspecie(db, NEMO);
});
afterAll(async () => {
  await db.$disconnect();
});

const espias = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
const consola = (): string => espias.flatMap((e) => e.mock.calls.map((c) => c.map(String).join(" "))).join("\n");
afterAll(() => espias.forEach((e) => e.mockRestore()));

describe("el enganche por omisión cuando el módulo del recálculo no carga", () => {
  it("el decreto queda, el guardado es APLICADO y la huella lleva codigo=MODULO_NO_CARGA con los conteos en 0, sin ERROR_INTERNO ni el mensaje del import", async () => {
    const r = await guardarCuotas(db, dueno, new Map([[NEMO, instrumentoId]]), [{ especie: NEMO, valor: "4.291731", fechas: fechasPasadas() }]);
    expect(r.estado).toBe("APLICADO");
    expect(await db.dividendoDecretado.count({ where: { instrumentoId } })).toBe(1);
    const salida = consola();
    expect(salida).toMatch(/\[esperados\] origen=decreto nuevos=0 versiones=0 anulados=0 sin_cambios=0 provisionales=0 revisar=0 codigo=MODULO_NO_CARGA/);
    expect(salida).not.toContain("ERROR_INTERNO");
    for (const dato of ["No se pudo cargar", "FICTM", "fict-id-0001", "4.291731", NEMO, instrumentoId]) expect(salida, dato).not.toContain(dato);
  });
});
