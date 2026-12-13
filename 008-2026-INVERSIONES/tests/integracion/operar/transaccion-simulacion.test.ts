// La transacción única de las simulaciones guardadas (D-038, R0: LA COMPUERTA TÉCNICA) contra la base de PRUEBAS real.
// Prueba que la lectura es de solo lectura (también desde un `enSoloLectura` anidado y un `$transaction([...])` de lista),
// que `ROLLBACK TO SAVEPOINT` devuelve la transacción a lectura-escritura, que la foto es una sola y que un error de base
// tragado en la lectura no deja guardar. Datos INVENTADOS (.ficticio.).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enSoloLectura } from "@/conciliacion/leer";
import { enFotoYGuardar, opcional } from "@/operar/guardadas/transaccion";

const db = new PrismaClient();
const corrida = Date.now().toString(36);
const emailAjeno = `r0-ajeno-${corrida}@ejemplo.ficticio.invalid`;

const codigo = (e: unknown): string => {
  const meta = (e as { meta?: { code?: string } }).meta;
  return `${meta?.code ?? ""}|${(e as Error).message}`;
};

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
});

afterAll(async () => {
  await db.usuario.deleteMany({ where: { email: emailAjeno } });
  await db.$disconnect();
});

describe("enFotoYGuardar contra la base", () => {
  it("en la lectura un UPDATE falla con 25006, y también desde un enSoloLectura anidado", async () => {
    const errores: string[] = [];
    await enFotoYGuardar(
      db,
      async (c) => {
        await c.$executeRaw`UPDATE "usuario" SET "email" = "email" WHERE false`.catch((e: unknown) => errores.push(codigo(e)));
        return 1;
      },
      async () => 1,
    ).catch(() => undefined);
    // Un error de base aborta la transacción: el centinela lo rechaza; lo importante es el código de la base.
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain("25006");

    const anidados: string[] = [];
    await enFotoYGuardar(
      db,
      async (c) => {
        await enSoloLectura(c, (t) => t.$executeRaw`UPDATE "usuario" SET "email" = "email" WHERE false`).catch((e: unknown) => anidados.push(codigo(e)));
        return 1;
      },
      async () => 1,
    ).catch(() => undefined);
    expect(anidados).toHaveLength(1);
    expect(anidados[0]).toContain("25006");
  });

  it("un enSoloLectura anidado y un $transaction de lista corren sobre la misma foto y no rompen el guardado", async () => {
    const r = await enFotoYGuardar(
      db,
      async (c) => {
        const anidado = await enSoloLectura(c, (t) => t.usuario.count());
        const [a, b] = await c.$transaction([c.usuario.count(), c.instrumento.count()]);
        return { anidado, a, b };
      },
      async (tx, hecho) => {
        await tx.$executeRaw`CREATE TEMP TABLE r0_anidado (x int) ON COMMIT DROP`;
        return hecho;
      },
    );
    expect(r.anidado).toBe(r.a);
  });

  it("SHOW transaction_read_only da on en la lectura y off al guardar", async () => {
    const r = await enFotoYGuardar(
      db,
      async (c) => (await c.$queryRaw<{ transaction_read_only: string }[]>`SHOW transaction_read_only`)[0]?.transaction_read_only,
      async (tx, hecho) => ({ lectura: hecho, guardar: (await tx.$queryRaw<{ transaction_read_only: string }[]>`SHOW transaction_read_only`)[0]?.transaction_read_only }),
    );
    expect(r).toEqual({ lectura: "on", guardar: "off" });
  });

  it("CREATE TEMP TABLE ... ON COMMIT DROP pasa al guardar: la escritura funciona después del ROLLBACK TO SAVEPOINT", async () => {
    await enFotoYGuardar(
      db,
      async () => 1,
      async (tx) => {
        await tx.$executeRaw`CREATE TEMP TABLE r0_temporal (x int) ON COMMIT DROP`;
        await tx.$executeRaw`INSERT INTO r0_temporal VALUES (1)`;
        const filas = await tx.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM r0_temporal`;
        expect(Number(filas[0]?.n)).toBe(1);
      },
    );
  });

  it("una escritura real al guardar se confirma, y si guardar lanza se revierte", async () => {
    await enFotoYGuardar(db, async () => 1, async (tx) => {
      await tx.usuario.create({ data: { email: emailAjeno, rol: "FAMILIA" } });
    });
    expect(await db.usuario.count({ where: { email: emailAjeno } })).toBe(1);
    await db.usuario.deleteMany({ where: { email: emailAjeno } });

    await expect(
      enFotoYGuardar(db, async () => 1, async (tx) => {
        await tx.usuario.create({ data: { email: emailAjeno, rol: "FAMILIA" } });
        throw new Error("guardar roto");
      }),
    ).rejects.toThrow("guardar roto");
    expect(await db.usuario.count({ where: { email: emailAjeno } })).toBe(0);
  });

  it("la misma now() en las dos fases", async () => {
    const r = await enFotoYGuardar(
      db,
      async (c) => (await c.$queryRaw<{ t: Date }[]>`SELECT now() AS t`)[0]?.t,
      async (tx, hecho) => ({ lectura: hecho, guardar: (await tx.$queryRaw<{ t: Date }[]>`SELECT now() AS t`)[0]?.t }),
    );
    expect(r.lectura).toBeInstanceOf(Date);
    expect(r.guardar?.getTime()).toBe(r.lectura?.getTime());
  });

  it("un cambio que otra conexión confirma en medio NO se ve: la foto es una sola", async () => {
    const otra = new PrismaClient();
    try {
      const r = await enFotoYGuardar(
        db,
        async (c) => {
          const antes = await c.usuario.count({ where: { email: emailAjeno } });
          await otra.usuario.create({ data: { email: emailAjeno, rol: "FAMILIA" } });
          const despues = await c.usuario.count({ where: { email: emailAjeno } });
          return { antes, despues };
        },
        async (tx, hecho) => ({ ...hecho, alGuardar: await tx.usuario.count({ where: { email: emailAjeno } }) }),
      );
      expect(r).toEqual({ antes: 0, despues: 0, alGuardar: 0 });
      expect(await db.usuario.count({ where: { email: emailAjeno } })).toBe(1);
    } finally {
      await otra.usuario.deleteMany({ where: { email: emailAjeno } });
      await otra.$disconnect();
    }
  });

  it("un error de base tragado en la lectura: el centinela rechaza y no hay escritura", async () => {
    await expect(
      enFotoYGuardar(
        db,
        async (c) => {
          await c.$queryRaw`SELECT 1/0`.catch(() => undefined); // tragado, como calendario-con-respaldo
          return 1;
        },
        async (tx) => {
          await tx.usuario.create({ data: { email: emailAjeno, rol: "FAMILIA" } });
        },
      ),
    ).rejects.toThrow();
    expect(await db.usuario.count({ where: { email: emailAjeno } })).toBe(0);
  });

  it("si leer lanza, guardar no corre", async () => {
    let corrio = false;
    await expect(
      enFotoYGuardar(db, () => Promise.reject(new Error("lectura rota")), async () => {
        corrio = true;
      }),
    ).rejects.toThrow("lectura rota");
    expect(corrio).toBe(false);
  });

  it("el ayudante opcional: un error de base adentro no aborta la transacción y el guardado después funciona", async () => {
    const r = await enFotoYGuardar(
      db,
      async (c) => {
        const roto = await opcional(c, async () => c.$queryRaw`SELECT 1/0`);
        const sano = await opcional(c, async () => (await c.$queryRaw<{ v: number }[]>`SELECT 7 AS v`)[0]?.v);
        return { roto, sano };
      },
      async (tx, hecho) => {
        await tx.usuario.create({ data: { email: emailAjeno, rol: "FAMILIA" } });
        return hecho;
      },
    );
    expect(r).toEqual({ roto: { ok: false, error: "PrismaClientKnownRequestError:P2010" }, sano: { ok: true, valor: 7 } });
    expect(JSON.stringify(r.roto)).not.toMatch(/division|zero|DETAIL/i);
    expect(await db.usuario.count({ where: { email: emailAjeno } })).toBe(1);
  });

  it("el ayudante opcional sigue siendo de solo lectura: un UPDATE adentro falla con 25006 y se degrada sin abortar", async () => {
    const r = await enFotoYGuardar(
      db,
      async (c) => opcional(c, async () => c.$executeRaw`UPDATE "usuario" SET "email" = "email" WHERE false`),
      async (_tx, hecho) => hecho,
    );
    expect(r).toEqual({ ok: false, error: "PrismaClientKnownRequestError:P2010" });
  });
});
