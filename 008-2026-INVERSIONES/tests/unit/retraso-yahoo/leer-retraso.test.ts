// Defecto b): `precio_intradia` es de solo inserción; las filas viejas de Yahoo con conRetraso=false se corrigen AL LEER:
// una fila de fuente `yahoo` cuenta como con retraso aunque diga false. Otra fuente no cambia. Datos ficticios.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { leerEntrada, type LectorAlertas } from "@/alertas/leer-entrada";
import { preciosDelDia, ultimoPrecioIntradia } from "@/precios/intradia/leer";

const D = (v: string) => new Prisma.Decimal(v);
const fila = (fuente: string, conRetraso: boolean) => ({ instante: new Date("2027-02-09T16:10:00.000Z"), precio: D("10.5"), fuente, conRetraso });

describe("lectores de precio_intradia", () => {
  it("ultimoPrecioIntradia: una fila yahoo con false se lee como con retraso", async () => {
    const db = { $queryRaw: vi.fn(async () => [fila("yahoo", false)]) };
    expect((await ultimoPrecioIntradia(db as never, "FICTICIA-1"))?.conRetraso).toBe(true);
  });

  it("ultimoPrecioIntradia: otra fuente con false sigue sin retraso", async () => {
    const db = { $queryRaw: vi.fn(async () => [fila("manual", false)]) };
    expect((await ultimoPrecioIntradia(db as never, "FICTICIA-1"))?.conRetraso).toBe(false);
  });

  it("preciosDelDia: yahoo con false sale con retraso; otra fuente, tal cual", async () => {
    const db = { $queryRaw: vi.fn(async () => [fila("yahoo", false), fila("manual", false), fila("manual", true)]) };
    expect((await preciosDelDia(db as never, "FICTICIA-1", "2027-02-09")).map((p) => p.conRetraso)).toEqual([true, false, true]);
  });
});

describe("leerEntrada (alertas): la barra de yahoo con false", () => {
  const dia = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const lector = (barra: { fuente: string; conRetraso: boolean }) => {
    const crudo = vi.fn(async (consulta: unknown) => {
      const sql = (Array.isArray(consulta) ? consulta : (consulta as { strings: readonly string[] }).strings).join("?");
      if (sql.includes('FROM "precio_intradia"')) return [{ instrumentoId: "e-1", instante: new Date("2027-02-09T16:10:00.000Z"), precio: D("10.5"), traidoEn: new Date("2027-02-09T16:31:00.000Z"), ...barra }];
      return [];
    });
    return {
      $queryRaw: crudo,
      umbralVersion: { findFirst: vi.fn(async () => null) },
      calendarioBvc: { findMany: vi.fn(async () => []) },
      planVersion: { findFirst: vi.fn(async () => null) },
      reglaPlan: { findMany: vi.fn(async () => []) },
      instrumento: { findMany: vi.fn(async () => [{ id: "e-1", nemotecnico: "FICTICIA-A" }]) },
      dividendoDecretado: { findMany: vi.fn(async () => []) },
      precioCierre: { findMany: vi.fn(async () => [{ instrumentoId: "e-1", fecha: dia("2027-02-09"), precio: D("10"), fuente: "yahoo", traidoEn: new Date("2027-02-09T23:00:00.000Z") }]) },
    } as unknown as LectorAlertas;
  };
  const AHORA = new Date("2027-02-09T17:00:00.000Z");

  it("yahoo con false entra al motor con retraso", async () => {
    const r = await leerEntrada(lector({ fuente: "yahoo", conRetraso: false }), AHORA, true);
    expect(r.entrada.especies[0]!.intradia?.conRetraso).toBe(true);
  });

  it("otra fuente con false entra sin retraso", async () => {
    const r = await leerEntrada(lector({ fuente: "manual", conRetraso: false }), AHORA, true);
    expect(r.entrada.especies[0]!.intradia?.conRetraso).toBe(false);
  });
});
