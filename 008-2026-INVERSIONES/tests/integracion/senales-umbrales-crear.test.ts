// crearVersionUmbralSenal contra la base de PRUEBAS, como inv_app REAL (privilegios.sql aplicado tal cual y SET LOCAL ROLE inv_app; todo en ROLLBACK): la vigente pasa a
// la versión siguiente con el autor de la sesión y los valores exactos (DECIMAL(5,2)); la hora la pone la base; una versión de partida vieja da UMBRAL_CAMBIO sin escribir
// nada; la familia da AUTOR_INEXISTENTE; un valor fuera de rango que se colara hasta la base lo rechaza la CHECK (23514). Datos inventados.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearVersionUmbralSenal } from "@/app/edicion/senales/crear";
import { ErrorUmbralSenal } from "@/app/edicion/senales/errores";
import type { ValoresUmbralesSenales } from "@/operar/senales/umbrales";
import { enRollbackComoApp, exigirBaseYSuperusuario, type TxApp } from "./apoyo/inv-app-real";

const db = new PrismaClient();
const corrida = Date.now().toString(36).slice(-6);
const DUENO = `dueno-senales-${corrida}`;
const FAMILIA = `familia-senales-${corrida}`;

const UMBRALES: ValoresUmbralesSenales = { dividendoDiasAviso: 20, comisionPctAviso: 1.5, historiaDistanciaPctAviso: 12.25, puntasDiferenciaPctAviso: 2.75, puntasBandaPct: 11, puntasBandaToleranciaPct: 0.75 };
const entrada = (cambios: Partial<ValoresUmbralesSenales> = {}) => ({ umbrales: { ...UMBRALES, ...cambios }, motivo: "Umbrales ficticios de la prueba" });

const sembrar = async (tx: TxApp): Promise<void> => {
  await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${DUENO}', '${DUENO}@ejemplo.invalid', 'DUENO'), ('${FAMILIA}', '${FAMILIA}@ejemplo.invalid', 'FAMILIA')`);
};
const ultima = async (tx: TxApp): Promise<number> => (await tx.umbralSenalVersion.findFirst({ orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
const cuantas = async (tx: TxApp): Promise<number> => tx.umbralSenalVersion.count();

beforeAll(async () => {
  await exigirBaseYSuperusuario(db);
});
afterAll(async () => {
  await db.$disconnect();
});

describe("crearVersionUmbralSenal (como inv_app real)", () => {
  it("la vigente pasa a v+1: el autor de la sesión, los seis valores exactos y la hora de la base; la v1 sigue intacta", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const antes = await ultima(tx);
      expect(antes).toBeGreaterThanOrEqual(1);
      const filasAntes = await cuantas(tx);
      const r = await crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: antes });
      expect(r).toEqual({ version: antes + 1 });
      expect(Object.isFrozen(r)).toBe(true);
      expect(await cuantas(tx)).toBe(filasAntes + 1);
      const fila = await tx.umbralSenalVersion.findFirstOrThrow({ where: { version: antes + 1 } });
      expect(fila).toMatchObject({ autorId: DUENO, dividendoDiasAviso: 20, motivo: "Umbrales ficticios de la prueba" });
      expect(fila.id).toMatch(/^c[a-z0-9]{20,}$/);
      expect(fila.comisionPctAviso.toString()).toBe("1.5");
      expect(fila.historiaDistanciaPctAviso.toString()).toBe("12.25");
      expect(fila.puntasDiferenciaPctAviso.toString()).toBe("2.75");
      expect(fila.puntasBandaPct.toString()).toBe("11");
      expect(fila.puntasBandaToleranciaPct.toString()).toBe("0.75");
      expect(Math.abs(Date.now() - fila.creadaEn.getTime())).toBeLessThan(60_000);
      // La vigente que leen las señales es la nueva; la v1 de la siembra no se tocó.
      expect((await tx.umbralSenalVersion.findFirstOrThrow({ orderBy: { version: "desc" } })).version).toBe(antes + 1);
      expect((await tx.umbralSenalVersion.findFirstOrThrow({ where: { version: 1 } })).autorId).toBeNull();
    });
  });

  it("creadaEn lo pone la base: crear no la nombra (si la nombrara, inv_app daría 42501) y la fila trae el instante del servidor", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const antes = await ultima(tx);
      await crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: antes });
      const dentro = await tx.$queryRawUnsafe<{ dif: number }[]>(
        `SELECT abs(extract(epoch FROM (clock_timestamp() - "creadaEn")))::float AS dif FROM umbral_senal_version WHERE version = ${antes + 1}`,
      );
      expect(dentro[0]!.dif).toBeLessThan(5);
    });
  });

  it("un versionBase viejo da UMBRAL_CAMBIO y no escribe nada", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      const filas = await cuantas(tx);
      await expect(crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: actual - 1 })).rejects.toMatchObject({ codigo: "UMBRAL_CAMBIO" });
      await expect(crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: actual + 1 })).rejects.toBeInstanceOf(ErrorUmbralSenal);
      expect(await ultima(tx)).toBe(actual);
      expect(await cuantas(tx)).toBe(filas);
    });
  });

  it("dos versiones seguidas con la misma partida: la segunda recibe UMBRAL_CAMBIO (la primera ya es la última)", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      await crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: actual });
      await expect(crearVersionUmbralSenal(tx, entrada({ comisionPctAviso: 2 }), { autorId: DUENO, ultimaEsperada: actual })).rejects.toMatchObject({ codigo: "UMBRAL_CAMBIO" });
      expect(await ultima(tx)).toBe(actual + 1);
    });
  });

  it("la carrera de verdad: si otra versión entró entre la lectura y el INSERT, lo rechaza el disparador de la base y sale UMBRAL_CAMBIO (no un error crudo)", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      await crearVersionUmbralSenal(tx, entrada(), { autorId: DUENO, ultimaEsperada: actual });
      // El que perdió leyó la última ANTES de que entrara la otra: su lectura es la vieja y su INSERT choca con la base.
      const viejo = { umbralSenalVersion: { findFirst: async () => ({ version: actual }), create: tx.umbralSenalVersion.create.bind(tx.umbralSenalVersion) } } as unknown as TxApp;
      await expect(crearVersionUmbralSenal(viejo, entrada({ comisionPctAviso: 2 }), { autorId: DUENO, ultimaEsperada: actual })).rejects.toMatchObject({ codigo: "UMBRAL_CAMBIO" });
    });
  });

  it("un autor de la FAMILIA da AUTOR_INEXISTENTE (lo rechaza el disparador de la base) sin escribir", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      await expect(crearVersionUmbralSenal(tx, entrada(), { autorId: FAMILIA, ultimaEsperada: actual })).rejects.toMatchObject({ name: "ErrorUmbralSenal", codigo: "AUTOR_INEXISTENTE" });
    });
  });

  it("un autor que no existe da AUTOR_INEXISTENTE", async () => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      await expect(crearVersionUmbralSenal(tx, entrada(), { autorId: "no-existe", ultimaEsperada: actual })).rejects.toMatchObject({ codigo: "AUTOR_INEXISTENTE" });
    });
  });

  it.each([
    ["dividendoDiasAviso", 61], ["dividendoDiasAviso", 0], ["comisionPctAviso", 5.01], ["comisionPctAviso", 0.09], ["historiaDistanciaPctAviso", 50.01], ["puntasDiferenciaPctAviso", 20.01],
    ["puntasBandaPct", 0.99], ["puntasBandaToleranciaPct", 1.01], ["puntasBandaToleranciaPct", -0.01],
  ] as const)("%s = %s: si se colara hasta la base, la CHECK da 23514 y no se escribe (no es un error de negocio)", async (campo, valor) => {
    await enRollbackComoApp(db, sembrar, async (tx) => {
      const actual = await ultima(tx);
      const error = await crearVersionUmbralSenal(tx, entrada({ [campo]: valor }), { autorId: DUENO, ultimaEsperada: actual }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ErrorUmbralSenal);
      expect(String((error as Error).message)).toMatch(/23514|check constraint/i);
    });
  });
});
