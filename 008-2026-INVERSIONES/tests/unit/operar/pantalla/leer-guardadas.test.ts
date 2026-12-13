// D-038 R4 · lo que `leer.ts` suma para la simulación guardada: de la certificación SOLO el id (nunca fondos, carga ni nombre de archivo) y,
// del plan, su id y su versión. Base falsa: se fija el `select` exacto que llega a Prisma. Datos inventados.
import { describe, expect, it, vi } from "vitest";
import { leerCaja, leerReglasDeHoy } from "@/operar/pantalla/leer";

vi.mock("@/plan/lectura", () => ({
  leerVersiones: vi.fn(async () => [{ id: "plan-f-1", version: 3, vigenteDesde: new Date("2027-02-01T00:00:00.000Z"), motivo: "m", creadaEn: new Date("2027-02-01T00:00:00.000Z"), reglas: 0 }]),
  leerReglas: vi.fn(async () => []),
}));

const certDb = (fila: unknown) => {
  const findFirst = vi.fn(async (_args: unknown) => fila);
  return { db: { certificacion: { findFirst } } as never, findFirst };
};

describe("leerCaja", () => {
  it("el select de la certificación es EXACTAMENTE saldoEfectivo, fechaCorte e id", async () => {
    const { db, findFirst } = certDb({ id: "cert-f-1", saldoEfectivo: 5, fechaCorte: new Date("2027-02-27T00:00:00.000Z") });
    const r = await leerCaja(db);
    expect(findFirst).toHaveBeenCalledTimes(1);
    const args = findFirst.mock.calls[0]![0] as { select: Record<string, boolean> };
    expect(args.select).toEqual({ saldoEfectivo: true, fechaCorte: true, id: true });
    expect(Object.keys(args.select).sort()).toEqual(["fechaCorte", "id", "saldoEfectivo"]);
    expect(r).toMatchObject({ id: "cert-f-1", fechaCorte: new Date("2027-02-27T00:00:00.000Z") });
  });

  it("sin certificación: caja 0, sin fecha ni id", async () => {
    const { db } = certDb(null);
    const r = await leerCaja(db);
    expect(r.caja.toString()).toBe("0");
    expect(r.fechaCorte).toBeNull();
    expect(r.id).toBeNull();
  });
});

describe("leerReglasDeHoy", () => {
  it("devuelve también el id y la versión del plan vigente", async () => {
    const r = await leerReglasDeHoy({} as never, new Date("2027-03-02T00:00:00.000Z"));
    expect(r).toMatchObject({ id: "plan-f-1", version: 3, vigenteDesde: new Date("2027-02-01T00:00:00.000Z"), reglas: [] });
  });

  it("sin plan vigente (el plan empieza después de hoy): sin id ni versión", async () => {
    const r = await leerReglasDeHoy({} as never, new Date("2027-01-01T00:00:00.000Z"));
    expect(r.vigenteDesde).toBeNull();
    expect(r.id ?? null).toBeNull();
    expect(r.version ?? null).toBeNull();
  });
});
