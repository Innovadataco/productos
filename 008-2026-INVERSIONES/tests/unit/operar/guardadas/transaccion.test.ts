/**
 * La transacción única de las simulaciones guardadas (D-038, R0), sin base: el ORDEN de los comandos.
 * La integración (tests/integracion/operar/transaccion-simulacion.test.ts) prueba contra la base que la lectura es de
 * solo lectura y que la escritura funciona después de `ROLLBACK TO SAVEPOINT`.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { enFotoYGuardar, opcional, OPCIONES_TRANSACCION } from "@/operar/guardadas/transaccion";

interface Base {
  readonly db: PrismaClient;
  readonly pasos: string[];
  readonly opciones: unknown[];
}

/** `fallaEn`: un fragmento del SQL cuyo comando lanza. */
function baseFalsa(fallaEn?: string): Base {
  const pasos: string[] = [];
  const opciones: unknown[] = [];
  const registrar = (partes: TemplateStringsArray): Promise<number> => {
    const sql = partes.join("?");
    pasos.push(`sql:${sql}`);
    return fallaEn !== undefined && sql.includes(fallaEn) ? Promise.reject(new Error(`falla ${sql}`)) : Promise.resolve(0);
  };
  const tx = { $executeRaw: registrar, $queryRaw: registrar };
  const db = {
    $transaction: (fn: (t: unknown) => Promise<unknown>, o: unknown) => {
      pasos.push("abrir");
      opciones.push(o);
      return fn(tx);
    },
  };
  return { db: db as unknown as PrismaClient, pasos, opciones };
}

describe("enFotoYGuardar", () => {
  it("abre UNA transacción REPEATABLE READ y corre: SAVEPOINT, READ ONLY, leer, centinela, ROLLBACK TO, guardar", async () => {
    const b = baseFalsa();
    const r = await enFotoYGuardar(
      b.db,
      async () => {
        b.pasos.push("leer");
        return 7;
      },
      async (_tx, hecho) => {
        b.pasos.push(`guardar:${hecho}`);
        return "guardado";
      },
    );
    expect(r).toBe("guardado");
    expect(b.pasos).toEqual([
      "abrir",
      "sql:SAVEPOINT lectura",
      "sql:SET TRANSACTION READ ONLY",
      "leer",
      "sql:SELECT 1",
      "sql:ROLLBACK TO SAVEPOINT lectura",
      "guardar:7",
    ]);
    expect(b.opciones).toEqual([OPCIONES_TRANSACCION]);
    expect(OPCIONES_TRANSACCION.isolationLevel).toBe(Prisma.TransactionIsolationLevel.RepeatableRead);
    expect(OPCIONES_TRANSACCION.timeout).toBe(30_000);
    expect(OPCIONES_TRANSACCION.maxWait).toBe(10_000);
  });

  it("si leer lanza, guardar no corre y no se vuelve a lectura-escritura", async () => {
    const b = baseFalsa();
    await expect(
      enFotoYGuardar(b.db, () => Promise.reject(new Error("lectura rota")), async () => {
        b.pasos.push("guardar");
      }),
    ).rejects.toThrow("lectura rota");
    expect(b.pasos).not.toContain("guardar");
    expect(b.pasos).not.toContain("sql:ROLLBACK TO SAVEPOINT lectura");
  });

  it("si el centinela falla (transacción abortada), guardar no corre", async () => {
    const b = baseFalsa("SELECT 1");
    await expect(
      enFotoYGuardar(b.db, async () => 1, async () => {
        b.pasos.push("guardar");
      }),
    ).rejects.toThrow("falla SELECT 1");
    expect(b.pasos).not.toContain("guardar");
  });

  it("si guardar lanza, el error sale (la transacción de la base se revierte entera)", async () => {
    const b = baseFalsa();
    await expect(enFotoYGuardar(b.db, async () => 1, () => Promise.reject(new Error("sin INSERT")))).rejects.toThrow("sin INSERT");
  });

  it("leer recibe un cliente cuyo $transaction (función o lista) no sale de la misma foto", async () => {
    const b = baseFalsa();
    const r = await enFotoYGuardar(
      b.db,
      async (c) => {
        const a = await c.$transaction(async (t) => (t as unknown as PrismaClient) === c);
        const lista = [Promise.resolve(1), Promise.resolve(2)] as unknown as Prisma.PrismaPromise<number>[];
        const l = await c.$transaction(lista);
        return { a, l };
      },
      async (_tx, hecho) => hecho,
    );
    expect(r).toEqual({ a: true, l: [1, 2] });
    expect(b.pasos.filter((p) => p === "abrir")).toHaveLength(1);
  });
});

describe("opcional", () => {
  it("corre fn dentro de su propio SAVEPOINT y lo libera", async () => {
    const b = baseFalsa();
    const tx = { $executeRawUnsafe: (sql: string) => {
      b.pasos.push(`sql:${sql}`);
      return Promise.resolve(0);
    } } as unknown as Prisma.TransactionClient;
    const r = await opcional(tx, async () => {
      b.pasos.push("fn");
      return 5;
    });
    expect(r).toEqual({ ok: true, valor: 5 });
    expect(b.pasos).toHaveLength(3);
    expect(b.pasos[0]).toMatch(/^sql:SAVEPOINT opcional_\d+$/);
    expect(b.pasos[1]).toBe("fn");
    expect(b.pasos[2]).toMatch(/^sql:RELEASE SAVEPOINT opcional_\d+$/);
  });

  it("si fn lanza, vuelve al savepoint, lo libera y devuelve { ok: false, error } con SOLO el nombre", async () => {
    const pasos: string[] = [];
    const tx = { $executeRawUnsafe: (sql: string) => {
      pasos.push(sql);
      return Promise.resolve(0);
    } } as unknown as Prisma.TransactionClient;
    const r = await opcional(tx, () => Promise.reject(new Error("calendario caído con DETAIL secreto")));
    expect(r).toEqual({ ok: false, error: "Error" });
    expect(pasos.map((p) => p.replace(/\d+$/, "N"))).toEqual(["SAVEPOINT opcional_N", "ROLLBACK TO SAVEPOINT opcional_N", "RELEASE SAVEPOINT opcional_N"]);
  });

  it("el error lleva name y código (error.code de Prisma), nunca el mensaje", async () => {
    const tx = { $executeRawUnsafe: () => Promise.resolve(0) } as unknown as Prisma.TransactionClient;
    const falla = Object.assign(new Error("Raw query failed. DETAIL: fila (123)"), { name: "PrismaClientKnownRequestError", code: "P2010" });
    const r = await opcional(tx, () => Promise.reject(falla));
    expect(r).toEqual({ ok: false, error: "PrismaClientKnownRequestError:P2010" });
    expect(JSON.stringify(r)).not.toContain("DETAIL");
  });

  it("lo que no es un Error se reporta como «desconocido»", async () => {
    const tx = { $executeRawUnsafe: () => Promise.resolve(0) } as unknown as Prisma.TransactionClient;
    expect(await opcional(tx, () => Promise.reject("texto"))).toEqual({ ok: false, error: "desconocido" });
  });
});
