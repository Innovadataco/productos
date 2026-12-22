// El tope de 5 valores por evento de dividendo_yahoo contra la base de PRUEBAS y con los disparadores REALES: `guardarDividendos` ejecutado como un rol que NO
// es el dueño (el dueño queda fuera de los topes del disparador, así que con él esto no probaría nada). El rol se crea DENTRO de una transacción que siempre
// se deshace (como dividendos-tabla.test.ts): nada queda en el clúster, y por eso lo que se mira se lee dentro de la misma transacción. Defecto: Yahoo
// republica cada día la serie con otra conversión → un valor nuevo por evento; los eventos que ya tienen 5 valores hacían rechazar el lote entero.
// Especies `FICTICIA`, valores inventados, fechas relativas a hoy (el disparador compara con el reloj de la base).
import { randomBytes } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { guardarDividendos } from "@/dividendos/captura/guardar";
import type { DividendoYahoo } from "@/dividendos/captura/yahoo-div";
import { limpiarEspecies } from "./apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const ids: string[] = [];
const MS_DIA = 86_400_000;
const AHORA = new Date();
const haceDias = (n: number): Date => new Date(Math.floor((AHORA.getTime() - n * MS_DIA) / 1000) * 1000);
const LLENO = haceDias(20); // el evento con 5 valores
const DE_CUATRO = haceDias(30); // el evento con 4 valores
const NUEVO = haceDias(40); // un evento que no está guardado
const div = (instante: Date, valor: string): DividendoYahoo => ({ instante, valor });

class Deshacer extends Error {}
let consecutivo = 0;

async function accion(sufijo: string): Promise<string> {
  const id = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTICIAT${sufijo}${corrida}`, nombre: "Ficticia SA", activo: true } })).id;
  ids.push(id);
  return id;
}

/** Siembra como el dueño (sin topes) los valores de un evento. */
async function sembrar(instrumentoId: string, instante: Date, valores: readonly number[]): Promise<void> {
  for (const v of valores) {
    consecutivo += 1;
    await db.$executeRaw(Prisma.sql`INSERT INTO dividendo_yahoo (id, "instrumentoId", instante, valor, fuente) VALUES (${`tope-${corrida}-${consecutivo}`}, ${instrumentoId}, ${instante}, ${v}, 'yahoo:div')`);
  }
}

/** Corre `trabajo` con el cliente de la transacción COMO un rol no dueño con los privilegios de inv_precios sobre dividendo_yahoo; siempre se deshace. */
async function comoRolNoDueno<T>(trabajo: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const rol = `inv_prueba_tope_${randomBytes(5).toString("hex")}`;
  let resultado: { valor: T } | null = null;
  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`CREATE ROLE ${rol} NOLOGIN`);
        await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${rol}`);
        await tx.$executeRawUnsafe(`GRANT SELECT (id, "instrumentoId", instante, valor, fuente, "traidoEn") ON TABLE public.dividendo_yahoo TO ${rol}`);
        await tx.$executeRawUnsafe(`GRANT INSERT (id, "instrumentoId", instante, valor, fuente) ON TABLE public.dividendo_yahoo TO ${rol}`);
        await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
        resultado = { valor: await trabajo(tx) };
        throw new Deshacer();
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  if (resultado === null) throw new Error("la transacción del rol no devolvió nada");
  return (resultado as { valor: T }).valor;
}

const conteos = async (tx: Prisma.TransactionClient, instrumentoId: string): Promise<Record<string, number>> => {
  const filas = await tx.$queryRaw<{ instante: Date; n: bigint }[]>`SELECT instante, count(*) AS n FROM dividendo_yahoo WHERE "instrumentoId" = ${instrumentoId} GROUP BY instante`;
  return Object.fromEntries(filas.map((f) => [f.instante.toISOString(), Number(f.n)]));
};

beforeAll(async () => {
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»`);
});

afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: ids, cargas: [] });
  await db.$disconnect();
});

describe("guardarDividendos con el rol de la corrida (disparadores reales) · el tope de 5 valores por evento", () => {
  it("un evento lleno (5 filas) y otro con 4: el lleno queda en 5 sin error, el de 4 pasa a 5 con el valor nuevo y el 6.º se cuenta como omitido por tope", async () => {
    const id = await accion("A1");
    await sembrar(id, LLENO, [1, 2, 3, 4, 5]);
    await sembrar(id, DE_CUATRO, [1, 2, 3, 4]);
    const { r, despues } = await comoRolNoDueno(async (tx) => {
      const r = await guardarDividendos(tx, id, [div(LLENO, "6"), div(DE_CUATRO, "5")], AHORA);
      return { r, despues: await conteos(tx, id) };
    });
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0, rechazadosPorTopeFilas: 0, fueraDeVentana: 0 });
    expect(despues).toEqual({ [LLENO.toISOString()]: 5, [DE_CUATRO.toISOString()]: 5 });
  });

  it("el evento lleno va primero y un evento nuevo después: el nuevo entra aunque el lleno no", async () => {
    const id = await accion("A2");
    await sembrar(id, LLENO, [1, 2, 3, 4, 5]);
    const { r, despues } = await comoRolNoDueno(async (tx) => {
      const r = await guardarDividendos(tx, id, [div(LLENO, "6"), div(NUEVO, "9")], AHORA);
      return { r, despues: await conteos(tx, id) };
    });
    expect(r).toMatchObject({ nuevos: 1, omitidosPorTope: 1, rechazados: 0 });
    expect(despues).toEqual({ [LLENO.toISOString()]: 5, [NUEVO.toISOString()]: 1 });
  });

  it("un valor ya guardado de un evento lleno no es nuevo ni omitido: 0 nuevos, 0 omitidos y sin error", async () => {
    const id = await accion("A3");
    await sembrar(id, LLENO, [1, 2, 3, 4, 5]);
    const { r, despues } = await comoRolNoDueno(async (tx) => {
      const r = await guardarDividendos(tx, id, [div(LLENO, "3")], AHORA);
      return { r, despues: await conteos(tx, id) };
    });
    expect(r).toMatchObject({ nuevos: 0, omitidosPorTope: 0, rechazados: 0 });
    expect(despues).toEqual({ [LLENO.toISOString()]: 5 });
  });

  it("un evento con 3 y cuatro valores nuevos distintos: entran 2 (queda en 5) y se omiten 2, sin error", async () => {
    const id = await accion("A4");
    await sembrar(id, LLENO, [1, 2, 3]);
    const { r, despues } = await comoRolNoDueno(async (tx) => {
      const r = await guardarDividendos(tx, id, [4, 5, 6, 7].map((v) => div(LLENO, String(v))), AHORA);
      return { r, despues: await conteos(tx, id) };
    });
    expect(r).toMatchObject({ nuevos: 2, omitidosPorTope: 2, rechazados: 0 });
    expect(despues).toEqual({ [LLENO.toISOString()]: 5 });
  });

  it("el tope del disparador sigue vigente: el 6.º valor distinto insertado directo se rechaza con SQLSTATE 23514 y el mensaje del tope", async () => {
    const id = await accion("A5");
    await sembrar(id, LLENO, [1, 2, 3, 4, 5]);
    const error = await comoRolNoDueno(async (tx) => {
      try {
        await tx.dividendoYahoo.createMany({ data: [{ instrumentoId: id, instante: LLENO, valor: new Prisma.Decimal(6), fuente: "yahoo:div" }], skipDuplicates: true });
        return null;
      } catch (e) {
        return e as Error & { code?: string; meta?: { code?: string } };
      }
    });
    expect(error).not.toBeNull();
    expect(error!.message).toContain("dividendo_yahoo: demasiados valores para el mismo evento (tope 5)");
    expect(`${error!.code ?? ""} ${error!.meta?.code ?? ""} ${error!.message}`).toMatch(/23514/);
  });
});
