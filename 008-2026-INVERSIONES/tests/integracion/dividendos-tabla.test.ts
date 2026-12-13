// dividendo_yahoo (el historial de dividendos de Yahoo) contra la base de PRUEBAS: la unicidad que registra sin sobrescribir, las CHECK, la
// llave de la especie, la solo inserción PERMANENTE (todo UPDATE y todo DELETE se rechaza salvo la corrección del dueño con `inv.reversion`)
// y lo que la base le acota a un rol que NO es el dueño (fuente, hora de traída, futuro, antigüedad). Esto último se prueba con un rol
// creado DENTRO de una transacción que siempre se deshace (los roles son transaccionales): nada queda en el clúster. El rol REAL
// inv_precios lo prueba, solo en el CI, tests/unit/produccion/roles-base.test.ts. Especies `FICTICIA`, valores inventados, fechas de 2027.
import { randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { limpiarEspecies } from "./apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const ids: string[] = [];
const cot = (texto: string): string => `${texto.replace(" ", "T")}-05:00`;

class Deshacer extends Error {}

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAD${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}

let consecutivo = 0;
/** INSERT como el dueño de la base de pruebas (los disparadores de la inserción lo eximen). */
function insertar(instrumentoId: string, instante: string, valor: string, extra: { fuente?: string } = {}): Promise<number> {
  consecutivo += 1;
  return db.$executeRaw(
    Prisma.sql`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES (${`div-${corrida}-${consecutivo}`}, ${instrumentoId}, ${new Date(instante)}, ${new Prisma.Decimal(valor)}, ${extra.fuente ?? "yahoo:div"})`,
  );
}
const filas = (instrumentoId: string) =>
  db.$queryRaw<{ instante: Date; valor: Prisma.Decimal; fuente: string; traidoEn: Date }[]>`SELECT instante, valor, fuente, "traidoEn" FROM dividendo_yahoo WHERE "instrumentoId" = ${instrumentoId} ORDER BY instante, valor`;

/**
 * Corre `trabajo` como un rol NO dueño, creado aquí, con los privilegios de inv_precios sobre dividendo_yahoo (más, si se pide, los que NO
 * tiene, para probar que es el disparador y no el GRANT quien protege). Todo dentro de una transacción que siempre se deshace.
 */
async function comoRolNoDueno<T>(trabajo: (sql: (texto: string) => Promise<unknown>) => Promise<T>, extraGrants: readonly string[] = []): Promise<{ ok: true; valor: T } | { ok: false; error: string }> {
  const rol = `inv_prueba_div_${randomBytes(5).toString("hex")}`;
  let resultado: { ok: true; valor: T } | { ok: false; error: string } = { ok: false, error: "no corrió" };
  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`CREATE ROLE ${rol} NOLOGIN`);
        await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${rol}`);
        await tx.$executeRawUnsafe(`GRANT SELECT (id, "instrumentoId", instante, valor, fuente, "traidoEn") ON TABLE public.dividendo_yahoo TO ${rol}`);
        await tx.$executeRawUnsafe(`GRANT INSERT (id, "instrumentoId", instante, valor, fuente) ON TABLE public.dividendo_yahoo TO ${rol}`);
        for (const g of extraGrants) await tx.$executeRawUnsafe(g.replaceAll("{rol}", rol));
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
        try {
          resultado = { ok: true, valor: await trabajo((texto) => tx.$executeRawUnsafe(texto)) };
        } catch (e) {
          resultado = { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
        throw new Deshacer();
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  return resultado;
}

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("dividendo_yahoo · unicidad: registrar sin sobrescribir", () => {
  it("el mismo evento (especie, instante, valor, fuente) dos veces no entra: el índice único lo rechaza", async () => {
    const id = await accion("U1");
    await insertar(id, cot("2027-03-10 09:30:00"), "100.5");
    await expect(insertar(id, cot("2027-03-10 09:30:00"), "100.50")).rejects.toThrow(/already exists|23505|dividendo_yahoo_instrumentoId_instante_valor_fuente_key|Unique constraint/);
    expect(await filas(id)).toHaveLength(1);
  });

  it("el mismo instante con OTRO valor (Yahoo corrigió) entra como fila nueva y la vieja no se toca", async () => {
    const id = await accion("U2");
    await insertar(id, cot("2027-03-10 09:30:00"), "100");
    await insertar(id, cot("2027-03-10 09:30:00"), "120");
    expect((await filas(id)).map((f) => f.valor.toString())).toEqual(["100", "120"]);
  });

  it("el mismo evento de dos especies distintas entra para las dos", async () => {
    const a = await accion("U3");
    const b = await accion("U4");
    await insertar(a, cot("2027-03-10 09:30:00"), "10");
    await expect(insertar(b, cot("2027-03-10 09:30:00"), "10")).resolves.toBe(1);
  });

  it("guarda la hora EXACTA del evento (con segundos) y la hora de traída la pone la base", async () => {
    const id = await accion("U5");
    await insertar(id, cot("2027-03-10 09:30:17"), "10.123456");
    const [f] = await filas(id);
    expect(f!.instante.toISOString()).toBe(new Date(cot("2027-03-10 09:30:17")).toISOString());
    expect(f!.valor.toString()).toBe("10.123456");
    expect(f!.fuente).toBe("yahoo:div");
    expect(Math.abs(f!.traidoEn.getTime() - Date.now())).toBeLessThan(60_000);
  });
});

describe("dividendo_yahoo · CHECK y llave", () => {
  it.each([["cero", "0"], ["negativo", "-1"], ["sobre el tope", "10000001"]])("el valor %s lo rechaza la CHECK del valor", async (_n, valor) => {
    const id = await accion(`C${valor.length}${valor.length % 7}`);
    await expect(insertar(id, cot("2027-03-10 09:30:00"), valor)).rejects.toThrow(/dividendo_yahoo_valor_chk/);
  });

  it("el tope exacto (10.000.000) entra", async () => {
    const id = await accion("C9");
    await expect(insertar(id, cot("2027-03-10 09:30:00"), "10000000")).resolves.toBe(1);
  });

  it.each([["Yahoo:Div"], ["1yahoo"], [""], ["a b"]])("la fuente «%s» la rechaza la CHECK de la fuente", async (fuente) => {
    const id = await accion(`F${fuente.length}${fuente.charCodeAt(0) || 0}`);
    await expect(insertar(id, cot("2027-03-10 09:30:00"), "10", { fuente })).rejects.toThrow(/dividendo_yahoo_fuente_chk/);
  });

  it("una especie que no existe lo rechaza la llave; una especie con historial no se puede borrar (RESTRICT)", async () => {
    await expect(insertar("no-existe-ficticia", cot("2027-03-10 09:30:00"), "10")).rejects.toThrow(/dividendo_yahoo_instrumentoId_fkey|Foreign key/);
    const id = await accion("L1");
    await insertar(id, cot("2027-03-10 09:30:00"), "10");
    await expect(db.$executeRawUnsafe(`DELETE FROM instrumento WHERE id = '${id}'`)).rejects.toThrow(/dividendo_yahoo_instrumentoId_fkey|Foreign key|violates/);
  });
});

describe("dividendo_yahoo · solo inserción y permanente", () => {
  it("la base no deja editar una fila ni borrarla (ni una vieja: no hay retención)", async () => {
    const id = await accion("S1");
    await insertar(id, cot("2027-03-10 09:30:00"), "10");
    await expect(db.$executeRawUnsafe(`UPDATE dividendo_yahoo SET valor = 11 WHERE "instrumentoId" = '${id}'`)).rejects.toThrow(/solo inserci/);
    await expect(db.$executeRawUnsafe(`DELETE FROM dividendo_yahoo WHERE "instrumentoId" = '${id}'`)).rejects.toThrow(/solo inserci/);
    await db.$executeRawUnsafe(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ('viejo-${corrida}', '${id}', now() - interval '3 years', 5, 'yahoo:div')`);
    await expect(db.$executeRawUnsafe(`DELETE FROM dividendo_yahoo WHERE id = 'viejo-${corrida}'`)).rejects.toThrow(/solo inserci/);
    expect(await filas(id)).toHaveLength(2);
  });

  it("la salida única: el dueño, dentro de una transacción con `SET LOCAL inv.reversion = 'on'`, puede corregir y borrar", async () => {
    const id = await accion("S2");
    await insertar(id, cot("2027-03-10 09:30:00"), "10");
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`UPDATE dividendo_yahoo SET valor = 12 WHERE "instrumentoId" = '${id}'`);
    });
    expect((await filas(id)).map((f) => f.valor.toString())).toEqual(["12"]);
    await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe(`DELETE FROM dividendo_yahoo WHERE "instrumentoId" = '${id}'`);
    });
    expect(await filas(id)).toEqual([]);
  });

  it("la marca sola no basta: sin ella, ni el dueño edita (la transacción que no la pone sigue rechazada)", async () => {
    const id = await accion("S3");
    await insertar(id, cot("2027-03-10 09:30:00"), "10");
    await expect(
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'off'");
        await tx.$executeRawUnsafe(`UPDATE dividendo_yahoo SET valor = 12 WHERE "instrumentoId" = '${id}'`);
      }),
    ).rejects.toThrow(/solo inserci/);
  });
});

describe("dividendo_yahoo · lo que la base le acota a un rol que NO es el dueño", () => {
  const cuando = (intervalo: string) => `now() - interval '${intervalo}'`;
  const fila = (id: string, instrumentoId: string, instante: string, extra = "'yahoo:div'") =>
    `INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ('${id}', '${instrumentoId}', ${instante}, 10, ${extra})`;

  it("puede insertar (el camino feliz del servicio)", async () => {
    const id = await accion("R1");
    const r = await comoRolNoDueno((sql) => sql(fila(`r1-${corrida}`, id, cuando("10 days"))));
    expect(r).toEqual({ ok: true, valor: 1 });
  });

  it("la fuente solo puede ser yahoo:div (aunque pase la CHECK de la fuente)", async () => {
    const id = await accion("R2");
    const r = await comoRolNoDueno((sql) => sql(fila(`r2-${corrida}`, id, cuando("10 days"), "'yahoo:negocio'")));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/solo guarda dividendos de yahoo:div/);
  });

  it("un evento del futuro (más de un minuto) se rechaza; uno de hace más de 6 años, también", async () => {
    const id = await accion("R3");
    const futuro = await comoRolNoDueno((sql) => sql(fila(`r3a-${corrida}`, id, "now() + interval '2 minutes'")));
    expect(!futuro.ok && futuro.error).toMatch(/del futuro/);
    const viejo = await comoRolNoDueno((sql) => sql(fila(`r3b-${corrida}`, id, cuando("6 years 1 day"))));
    expect(!viejo.ok && viejo.error).toMatch(/más de 6 años/);
    const justo = await comoRolNoDueno((sql) => sql(fila(`r3c-${corrida}`, id, cuando("5 years 364 days"))));
    expect(justo.ok).toBe(true);
  });

  it("la hora de traída la pone la base: lo que el cliente mande en traidoEn se pisa", async () => {
    const id = await accion("R5");
    const rol = `inv_prueba_div_${randomBytes(5).toString("hex")}`;
    let traido: Date | null = null;
    try {
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`CREATE ROLE ${rol} NOLOGIN`);
        await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${rol}`);
        await tx.$executeRawUnsafe(`GRANT SELECT, INSERT ON TABLE public.dividendo_yahoo TO ${rol}`);
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
        await tx.$executeRawUnsafe(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente, "traidoEn") VALUES ('r5-${corrida}', '${id}', ${cuando("10 days")}, 10, 'yahoo:div', TIMESTAMPTZ '2019-01-01 00:00:00+00')`);
        traido = (await tx.$queryRawUnsafe<{ t: Date }[]>(`SELECT "traidoEn" AS t FROM dividendo_yahoo WHERE id = 'r5-${corrida}'`))[0]?.t ?? null;
        throw new Deshacer();
      });
    } catch (e) {
      if (!(e instanceof Deshacer)) throw e;
    }
    expect(traido).not.toBeNull();
    expect(Math.abs((traido as unknown as Date).getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("aunque se le diera UPDATE y DELETE, el disparador los rechaza (y la marca de reversión sola no lo vuelve dueño)", async () => {
    const id = await accion("R6");
    const grants = [`GRANT UPDATE, DELETE ON TABLE public.dividendo_yahoo TO {rol}`];
    const editar = await comoRolNoDueno(
      async (sql) => {
        await sql(fila(`r6-${corrida}`, id, cuando("10 days")));
        await sql("SET LOCAL inv.reversion = 'on'");
        await sql(`UPDATE dividendo_yahoo SET valor = 99 WHERE id = 'r6-${corrida}'`);
      },
      grants,
    );
    expect(!editar.ok && editar.error).toMatch(/solo inserci/);
    const borrar = await comoRolNoDueno(
      async (sql) => {
        await sql(fila(`r6b-${corrida}`, id, cuando("10 days")));
        await sql("SET LOCAL inv.reversion = 'on'");
        await sql(`DELETE FROM dividendo_yahoo WHERE id = 'r6b-${corrida}'`);
      },
      grants,
    );
    expect(!borrar.ok && borrar.error).toMatch(/solo inserci/);
  });

  it("tope de 5 valores por (especie, instante): el sexto distinto se rechaza; repetir uno ya guardado no cuenta; el dueño no tiene tope", async () => {
    const id = await accion("R8");
    const instante = cuando("20 days");
    const fila = (n: string, valor: number) => `INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ('${n}-${corrida}', '${id}', ${instante}, ${valor}, 'yahoo:div')`;
    const r = await comoRolNoDueno(async (sql) => {
      for (const v of [1, 2, 3, 4, 5]) await sql(fila(`r8-${v}`, v));
      await sql(`${fila("r8-repetido", 3)} ON CONFLICT DO NOTHING`);
      await sql(fila("r8-sexto", 6));
    });
    expect(!r.ok && r.error).toMatch(/demasiados valores para el mismo evento/);
    const r2 = await comoRolNoDueno(async (sql) => {
      for (const v of [1, 2, 3, 4, 5]) await sql(fila(`r9-${v}`, v));
      await sql(`${fila("r9-repetido", 3)} ON CONFLICT DO NOTHING`);
    });
    expect(r2.ok).toBe(true);
  });

  it("seis valores distintos en UN solo INSERT (visibilidad dentro del mismo comando): el sexto se rechaza", async () => {
    const id = await accion("R10");
    const instante = cuando("21 days");
    const valores = [1, 2, 3, 4, 5, 6].map((v) => `('r10-${v}-${corrida}', '${id}', ${instante}, ${v}, 'yahoo:div')`).join(", ");
    const r = await comoRolNoDueno((sql) => sql(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ${valores}`));
    expect(!r.ok && r.error).toMatch(/demasiados valores para el mismo evento/);
  });

  it("tope de 2.000 filas por especie: con 2.000 guardadas, otra fila nueva se rechaza; repetir una ya guardada no cuenta; el dueño no tiene tope", async () => {
    const id = await accion("R11");
    await db.$executeRawUnsafe(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) SELECT 'r11-' || g || '-${corrida}', '${id}', now() - interval '1 hour' - (g || ' minutes')::interval, 1, 'yahoo:div' FROM generate_series(1, 2000) g`);
    const nueva = `INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES ('r11-nueva-${corrida}', '${id}', now() - interval '5 days', 7, 'yahoo:div')`;
    const rechazada = await comoRolNoDueno((sql) => sql(nueva));
    expect(!rechazada.ok && rechazada.error).toMatch(/demasiadas filas para la especie/);
    const repetida = await comoRolNoDueno((sql) => sql(`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) SELECT 'r11-rep-${corrida}', "instrumentoId", instante, valor, fuente FROM dividendo_yahoo WHERE id = 'r11-1-${corrida}' ON CONFLICT DO NOTHING`));
    expect(repetida.ok).toBe(true);
    await expect(db.$executeRawUnsafe(nueva)).resolves.toBe(1);
  });

  it("sin los GRANT de inv_precios, no puede borrar ni editar (privilegio denegado)", async () => {
    const id = await accion("R7");
    const r = await comoRolNoDueno(async (sql) => {
      await sql(fila(`r7-${corrida}`, id, cuando("10 days")));
      await sql(`DELETE FROM dividendo_yahoo WHERE id = 'r7-${corrida}'`);
    });
    expect(!r.ok && r.error).toMatch(/permission denied|permiso denegado|42501/);
  });
});
