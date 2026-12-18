// Guardián del esquema (scripts/verificar-esquema.sql): tablas y roles obligatorios, contra la base de PRUEBAS.
// Cierra dos silencios: (1) un DROP TABLE abortaba, pero con el nombre de la llave («llave x_pkey»), nunca con el de la tabla;
// (2) los bloques de membresía (`pg_roles r CROSS JOIN pg_class c WHERE r.rolname IN (...)`) pasaban en silencio si el rol no
// existía, así que sin inv_app el guardián no revisaba nada de él. Cada caso rompe algo DENTRO de una transacción que se
// deshace: la base y el clúster quedan como estaban (CREATE ROLE, ALTER ROLE y DROP ROLE son transaccionales).
// Que un nombre de rol mal escrito en una lista de membresía no pase en silencio NO lo puede ver el SQL sobre su propio
// texto: lo vigila la prueba unitaria tests/unit/produccion/verificar-esquema.test.ts (cada `rolname IN (...)` ⊆ roles_conocidos).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearGuardianTras } from "./apoyo/guardian";

const db = new PrismaClient();
const guardianTras = crearGuardianTras(db);

const ROLES_OPCIONALES = ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura"] as const;

beforeAll(async () => {
  const nombreBase = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombreBase.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombreBase}»: solo bases *_test`);
});

afterAll(async () => {
  await db.$disconnect();
});

describe("guardián del esquema: tablas", () => {
  it("falla nombrando la tabla si se borra una (no solo su llave primaria)", async () => {
    expect(await guardianTras(["DROP TABLE alerta_vista CASCADE"])).toContain("tabla alerta_vista");
  });

  it("falla nombrando la tabla aunque la borrada no tenga disparadores ni dependientes (calendario_bvc)", async () => {
    expect(await guardianTras(["DROP TABLE calendario_bvc CASCADE"])).toContain("tabla calendario_bvc");
  });

  it("falla nombrando la tabla si se renombra (el nombre de siempre ya no existe)", async () => {
    expect(await guardianTras(["ALTER TABLE simbolo_precio RENAME TO simbolo_precio_x"])).toContain("tabla simbolo_precio");
  });
});

describe("guardián del esquema: roles obligatorios", () => {
  it("falla si inv_app desaparece (renombrado dentro de la transacción)", async () => {
    expect(await guardianTras(["ALTER ROLE inv_app RENAME TO inv_app_x"])).toMatch(/rol obligatorio inv_app\b/);
  });

  it("falla si inv_app no existe en el clúster (sin el preludio que lo crea)", async () => {
    const existe = (await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_roles WHERE rolname = 'inv_app'`)[0]?.n ?? 0n;
    if (existe !== 0n) return; // el clúster ya lo trae (CI de roles): el caso anterior cubre la ausencia
    expect(await guardianTras([], [])).toMatch(/rol obligatorio inv_app\b/);
  });

  it("control: sin ninguno de los cuatro roles opcionales (inv_precios, inv_ia, inv_alertas, inv_lectura) pasa", async () => {
    const sinOpcionales = ROLES_OPCIONALES.map((r) => `DROP ROLE IF EXISTS ${r}`);
    expect(await guardianTras(sinOpcionales)).toBeNull();
  });

  it("control: con inv_app y los cuatro opcionales creados, también pasa", async () => {
    const conTodos = ROLES_OPCIONALES.map(
      (r) => `DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${r}') THEN CREATE ROLE ${r} NOLOGIN; END IF; END $$`,
    );
    expect(await guardianTras(conTodos)).toBeNull();
  });
});
