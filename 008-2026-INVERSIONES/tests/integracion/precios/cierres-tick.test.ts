// TICK-REV M1 · contra la base de PRUEBAS: la lectura de los cierres del verificador del tick corre en la foto de solo lectura
// (src/precios/cierres-tick.ts), así que cualquier escritura que se intente dentro de ella falla y no deja nada (control positivo, como
// tests/integracion/ia/evaluacion/exportar.test.ts). Además lee de verdad los cierres vigentes sembrados. Datos INVENTADOS.
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enFotoDeSoloLectura } from "@/ia/evaluacion/exportar/foto";
import { consultarCierresDelTick, leerCierresDelTick } from "@/precios/cierres-tick";
import { limpiarEspecies } from "../apoyo/limpiar-especies";

const db = new PrismaClient();
const corrida = Date.now().toString(36).toUpperCase().slice(-5);
const NEMO = `FICTICIA-CT${corrida.replace(/[^A-Z]/g, "Q")}`;
let instrumentoId = "";

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»: solo bases *_test`);
  instrumentoId = (await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO, nombre: "Especie ficticia de los cierres del tick" } })).id;
});
afterAll(async () => {
  await limpiarEspecies(db, { instrumentos: [instrumentoId], cargas: [] });
  await db.$disconnect();
});

describe("cierres del tick · foto de solo lectura", () => {
  it("control positivo: un INSERT en la misma foto de la lectura falla y no queda nada", async () => {
    const nemo = `FICTICIA-NODEBE${corrida.replace(/[^A-Z]/g, "Q")}`;
    await expect(
      enFotoDeSoloLectura(db, async (c) => {
        await consultarCierresDelTick(c);
        return c.instrumento.create({ data: { tipo: "ACCION", nemotecnico: nemo, nombre: "no" } });
      }),
    ).rejects.toThrow(/read-only|solo lectura/i);
    expect(await db.instrumento.count({ where: { nemotecnico: nemo } })).toBe(0);
  });

  it("también con SQL crudo dentro de la foto", async () => {
    await expect(enFotoDeSoloLectura(db, (c) => c.$executeRaw`UPDATE "instrumento" SET "nombre" = "nombre" WHERE false`)).rejects.toThrow(/read-only|solo lectura/i);
  });

  it("lee los cierres vigentes en pesos y deja la base como estaba", async () => {
    const antes = await db.precioCierre.count();
    await db.precioCierre.createMany({
      data: [
        { instrumentoId, fecha: new Date("2027-05-03T00:00:00Z"), precio: new Prisma.Decimal("4795"), fuente: "yahoo", estado: "NO_VERIFICADO" as const },
        { instrumentoId, fecha: new Date("2027-05-04T00:00:00Z"), precio: new Prisma.Decimal("4803"), fuente: "yahoo", estado: "NO_VERIFICADO" as const, reemplazadoEn: new Date("2027-05-05T05:00:00Z") },
      ],
    });
    const todos = (await leerCierresDelTick(db)).map((p) => p.toFixed());
    expect(todos).toContain("4795");
    expect(todos).not.toContain("4803");
    expect(await db.precioCierre.count()).toBe(antes + 2);
  });
});
