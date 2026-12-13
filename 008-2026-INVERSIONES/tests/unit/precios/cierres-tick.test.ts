// TICK-REV M1 · la lectura de los cierres del verificador del tick (src/precios/cierres-tick.ts) corre en la foto de solo lectura:
// UNA transacción REPEATABLE READ cuyo primer comando es `SET TRANSACTION READ ONLY`, y después la consulta de los cierres vigentes
// en pesos desde 2025-01-01. Sin base: una base falsa que anota los pasos. La integración (tests/integracion/precios/cierres-tick.test.ts)
// prueba contra la base que un INSERT en esa misma foto falla. Datos inventados.
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { OPCIONES_FOTO } from "@/ia/evaluacion/exportar/foto";
import { DESDE_CIERRES_TICK, leerCierresDelTick } from "@/precios/cierres-tick";

function baseFalsa(filas: readonly { precio: Prisma.Decimal }[]) {
  const pasos: string[] = [];
  const opciones: unknown[] = [];
  const consultas: unknown[] = [];
  const tx = {
    $executeRaw: (partes: TemplateStringsArray) => {
      pasos.push(`sql:${partes.join("?")}`);
      return Promise.resolve(0);
    },
    precioCierre: {
      findMany: (q: unknown) => {
        pasos.push("precioCierre.findMany");
        consultas.push(q);
        return Promise.resolve(filas);
      },
    },
  };
  const db = {
    $transaction: (fn: (t: unknown) => Promise<unknown>, o: unknown) => {
      pasos.push("abrir");
      opciones.push(o);
      return fn(tx);
    },
    // Si el lector se saltara la foto y leyera directo, estos modelos estarían a la vista y los pasos no tendrían "abrir".
    precioCierre: { findMany: () => Promise.reject(new Error("lectura fuera de la foto")) },
  };
  return { db: db as unknown as PrismaClient, pasos, opciones, consultas };
}

describe("leerCierresDelTick · la foto de solo lectura", () => {
  it("abre UNA transacción REPEATABLE READ, primero SET TRANSACTION READ ONLY y después la lectura de los cierres", async () => {
    const b = baseFalsa([{ precio: new Prisma.Decimal("1235") }]);
    const r = await leerCierresDelTick(b.db);
    expect(b.pasos).toEqual(["abrir", "sql:SET TRANSACTION READ ONLY", "precioCierre.findMany"]);
    expect(b.opciones).toEqual([OPCIONES_FOTO]);
    expect(r.map((p) => p.toString())).toEqual(["1235"]);
  });
  it("pide solo los cierres vigentes, en pesos y desde 2025-01-01, y solo la columna del precio", async () => {
    const b = baseFalsa([]);
    await leerCierresDelTick(b.db);
    expect(DESDE_CIERRES_TICK.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(b.consultas).toEqual([{ where: { fecha: { gte: DESDE_CIERRES_TICK }, reemplazadoEn: null, moneda: "COP" }, select: { precio: true } }]);
  });
  it("sin cierres devuelve una lista vacía (no falla)", async () => {
    expect(await leerCierresDelTick(baseFalsa([]).db)).toEqual([]);
  });
  it("si la lectura falla, el error sale tal cual (no se traga)", async () => {
    const roto = { $transaction: () => Promise.reject(new Error("sin base")) } as unknown as PrismaClient;
    await expect(leerCierresDelTick(roto)).rejects.toThrow("sin base");
  });
});
