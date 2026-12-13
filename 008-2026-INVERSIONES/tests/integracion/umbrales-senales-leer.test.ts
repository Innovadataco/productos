// D-039 F1 · el lector de los umbrales de las señales contra la base de PRUEBAS: devuelve la versión MAYOR y null sin filas. El caso «sin filas» corre
// dentro de una transacción que SIEMPRE se deshace (borra con inv.reversion, que solo vale en esa transacción): la v1 sembrada queda intacta.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { umbralDeFila } from "@/operar/senales/construir";
import { esFilaDeUmbrales, leerUmbralesSenales } from "@/operar/senales/umbrales";
import { exigirBaseDePruebas } from "./apoyo/base-de-pruebas";

const db = new PrismaClient();
class Deshacer extends Error {}

beforeAll(async () => {
  await exigirBaseDePruebas(db);
});
afterAll(async () => {
  await db.$disconnect();
});

/** Corre `pasos` dentro de una transacción que siempre se deshace. */
async function enRollback(pasos: (tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0]) => Promise<void>): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      await pasos(tx);
      throw new Deshacer();
    });
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
}

describe("leerUmbralesSenales contra la base", () => {
  it("con solo la v1 sembrada devuelve 15 / 1 / 10 / 2", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe("DELETE FROM umbral_senal_version WHERE version <> 1");
      expect(await leerUmbralesSenales(tx)).toMatchObject({ version: 1, dividendoDiasAviso: 15, comisionPctAviso: 1, historiaDistanciaPctAviso: 10, puntasDiferenciaPctAviso: 2, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 });
    });
  });

  it("devuelve la MAYOR cuando hay varias, tras varias inserciones seguidas", async () => {
    await enRollback(async (tx) => {
      const dueno = await tx.usuario.create({ data: { email: `dueno-umbsen-leer-${Date.now().toString(36)}@ejemplo.invalid`, rol: "DUENO" } });
      let ultima = 0;
      for (const v of [5, 6, 7]) {
        const [fila] = await tx.$queryRawUnsafe<{ version: number }[]>(
          `INSERT INTO umbral_senal_version (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", motivo, "autorId") VALUES ('leer-${v}-${Date.now().toString(36)}', (SELECT max(version) + 1 FROM umbral_senal_version), ${v}, 2.5, 12, 3, 15, 0.75, 'ficticio', '${dueno.id}') RETURNING version`,
        );
        ultima = fila!.version;
      }
      const mayor = await leerUmbralesSenales(tx);
      expect(mayor).toMatchObject({ version: ultima, dividendoDiasAviso: 7, comisionPctAviso: 2.5, historiaDistanciaPctAviso: 12, puntasDiferenciaPctAviso: 3, puntasBandaPct: 15, puntasBandaToleranciaPct: 0.75 });
      expect(Object.keys(mayor!).sort()).toEqual(["comisionPctAviso", "dividendoDiasAviso", "historiaDistanciaPctAviso", "id", "puntasBandaPct", "puntasBandaToleranciaPct", "puntasDiferenciaPctAviso", "version"]);
    });
  });

  it("A6 · la fila que lee el lector REAL va marcada y pasa por umbralDeFila; una copia por spread, no", async () => {
    await enRollback(async (tx) => {
      const fila = await leerUmbralesSenales(tx);
      expect(fila).not.toBeNull();
      expect(esFilaDeUmbrales(fila)).toBe(true);
      for (const clave of ["dividendo", "comision", "historia", "puntas"] as const) expect(() => umbralDeFila(fila!, clave), clave).not.toThrow();
      expect(() => umbralDeFila({ ...fila! }, "dividendo")).toThrow(TypeError);
    });
  });

  it("sin ninguna fila devuelve null (no hay valores por omisión)", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL inv.reversion = 'on'");
      await tx.$executeRawUnsafe("DELETE FROM umbral_senal_version");
      expect(await leerUmbralesSenales(tx)).toBeNull();
    });
  });
});
