// El historial de versiones de los decretos (D1, R6): el estado de cada versión (Vigente, Reemplazada el … o Anulada), «Por»
// (quien la registró; en lo anterior al formulario, quien cargó el archivo; si no se sabe, nulo) y la lectura, que es solo
// lectura, con `select` explícito y SIN la fila cruda. Datos inventados.
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { leerHistorial } from "@/datos-oficiales/decretos/historial";
import { estadoDe } from "@/datos-oficiales/decretos/historial-estado";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("estadoDe", () => {
  it("vigente: sin retiro y sin anular", () => {
    expect(estadoDe({ anulada: false, reemplazadoEn: null })).toEqual({ tipo: "VIGENTE" });
  });

  it("reemplazada: con el instante del retiro", () => {
    const el = new Date("2027-01-20T21:42:00Z");
    expect(estadoDe({ anulada: false, reemplazadoEn: el })).toEqual({ tipo: "REEMPLAZADA", el });
  });

  it("anulada: la versión que anula, vigente o no (una anulación sigue siendo una anulación)", () => {
    expect(estadoDe({ anulada: true, reemplazadoEn: null })).toEqual({ tipo: "ANULADA" });
    expect(estadoDe({ anulada: true, reemplazadoEn: new Date("2027-02-01T00:00:00Z") })).toEqual({ tipo: "ANULADA" });
  });
});

const fila = (c: Record<string, unknown> = {}) => ({
  id: "d-1", instrumentoId: "i-1", instrumento: { nemotecnico: "FICTICIAA" }, tipo: "ORDINARIO", fechaAnuncio: dia("2027-01-12"), cuota: 1, version: 1,
  valorPorAccion: new Prisma.Decimal("44"), fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"), referenciaOficial: "sfc:ficticio-hist", nota: null,
  anulada: false, registradoEn: new Date("2027-01-12T14:10:00Z"), reemplazadoEn: null, registradoPor: { rol: "DUENO" },
  filaFuente: { primeraCarga: { cargadoPor: { rol: "DUENO" } } }, ...c,
});

function baseFalsa(filas: readonly Record<string, unknown>[]) {
  const llamadas: Record<string, unknown>[] = [];
  const db = { dividendoDecretado: { findMany: async (args: Record<string, unknown>) => (llamadas.push(args), filas) } } as unknown as Pick<PrismaClient, "dividendoDecretado">;
  return { db, llamadas };
}

describe("leerHistorial", () => {
  it("devuelve cada versión con su especie, su estado base y quién la registró", async () => {
    const { db } = baseFalsa([fila(), fila({ id: "d-2", version: 2, registradoPor: null, filaFuente: { primeraCarga: { cargadoPor: { rol: "DUENO" } } } })]);
    const r = await leerHistorial(db);
    expect(r.map((v) => [v.nemotecnico, v.version, v.por, v.valorPorAccion.toString(), v.tipo])).toEqual([["FICTICIAA", 1, "DUENO", "44", "ORDINARIO"], ["FICTICIAA", 2, "DUENO", "44", "ORDINARIO"]]);
  });

  it("«Por»: el que registró; si no, el que cargó la fila; si tampoco hay, nulo", async () => {
    const { db } = baseFalsa([
      fila({ id: "a", registradoPor: { rol: "FAMILIA" } }),
      fila({ id: "b", registradoPor: null, filaFuente: { primeraCarga: { cargadoPor: { rol: "DUENO" } } } }),
      fila({ id: "c", registradoPor: null, filaFuente: null }),
    ]);
    expect((await leerHistorial(db)).map((v) => v.por)).toEqual(["FAMILIA", "DUENO", null]);
  });

  it("solo lectura, con select explícito y sin la fila cruda ni el correo de nadie", async () => {
    const { db, llamadas } = baseFalsa([fila()]);
    await leerHistorial(db);
    expect(llamadas).toHaveLength(1);
    const texto = JSON.stringify(llamadas[0]);
    expect(llamadas[0]).toHaveProperty("select");
    expect(llamadas[0]).not.toHaveProperty("include");
    expect(texto).not.toContain("crudo");
    expect(texto).not.toContain("email");
    expect(llamadas[0]).toHaveProperty("take");
  });

  it("las versiones de cada decreto salen juntas y en orden: anuncio, especie, tipo, cuota y versión", async () => {
    const { db, llamadas } = baseFalsa([]);
    await leerHistorial(db);
    expect(llamadas[0]!["orderBy"]).toEqual([{ fechaAnuncio: "desc" }, { instrumentoId: "asc" }, { tipo: "asc" }, { cuota: "asc" }, { version: "asc" }]);
  });
});
