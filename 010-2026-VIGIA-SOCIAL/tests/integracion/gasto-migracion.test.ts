/**
 * Los órdenes en que pueden llegar la 0040 y la 0041. Se corren las migraciones REALES en una base aparte, con
 * vs010_migrador. La 0015_prueba es inventada y solo existe en la carpeta temporal.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conectar, urlDe } from "./apoyo/conexiones";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MIGRACIONES = join(RAIZ, "prisma", "migrations");
const PLAZO_MS = 120_000;
const HASTA_LA_0014 = /^00(0\d|1[0-4])_/;
const DEL_GASTO = /^004[01]_/;
const INVENTADA = "0015_prueba";

let arranque: PrismaClient;
let carpeta: string;
let base: string;

const enLaBase = (url: string): string => {
  const otra = new URL(url);
  otra.pathname = `/${base}`;
  return otra.toString();
};

function desplegar(): void {
  const r = spawnSync(join(RAIZ, "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", join(carpeta, "schema.prisma")], {
    cwd: RAIZ,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: enLaBase(urlDe("MIGRADOR")), CHECKPOINT_DISABLE: "1" },
  });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
}

const copiar = (cuales: RegExp): void => {
  for (const nombre of readdirSync(MIGRACIONES).filter((n) => cuales.test(n))) {
    cpSync(join(MIGRACIONES, nombre), join(carpeta, "migrations", nombre), { recursive: true });
  }
};

async function enBaseAparte<T>(fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient({ datasourceUrl: enLaBase(urlDe("ARRANQUE")) });
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

const aplicadas = () =>
  enBaseAparte(async (db) => {
    const filas = await db.$queryRaw<Array<{ nombre: string }>>`
      SELECT migration_name AS nombre FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY 1`;
    return filas.map((f) => f.nombre);
  });

const tablasDelGasto = () =>
  enBaseAparte(async (db) => {
    const filas = await db.$queryRaw<Array<{ tabla: string }>>`
      SELECT tablename AS tabla FROM pg_tables WHERE tablename IN ('gasto_ciclo', 'gasto_reserva', 'x_estado') ORDER BY 1`;
    return filas.map((f) => f.tabla);
  });

const TRES = ["gasto_ciclo", "gasto_reserva", "x_estado"];

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  base = `${new URL(urlDe("ARRANQUE")).pathname.slice(1)}_gasto`;
});

beforeEach(async () => {
  await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque.$executeRawUnsafe(`CREATE DATABASE "${base}" OWNER vs010_migrador`);
  await enBaseAparte((db) => db.$executeRawUnsafe("ALTER SCHEMA public OWNER TO vs010_migrador"));
  carpeta = mkdtempSync(join(tmpdir(), "vs010-gasto-"));
  cpSync(join(RAIZ, "prisma", "schema.prisma"), join(carpeta, "schema.prisma"));
  cpSync(join(MIGRACIONES, "migration_lock.toml"), join(carpeta, "migrations", "migration_lock.toml"));
});

afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

afterAll(async () => {
  if (arranque) await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque?.$disconnect();
});

describe("órdenes de migración", () => {
  test("base nueva: todas de una vez", async () => {
    copiar(/^\d{4}_/);
    desplegar();
    expect(await tablasDelGasto()).toEqual(TRES);
  }, PLAZO_MS);

  test("base hasta la 0014 con datos, que recibe la 0040 y la 0041", async () => {
    copiar(HASTA_LA_0014);
    desplegar();
    await enBaseAparte((db) => db.$executeRawUnsafe("INSERT INTO cliente (nombre) VALUES ('Cliente Ficticio')"));
    expect(await tablasDelGasto()).toEqual([]);
    copiar(DEL_GASTO);
    desplegar();
    expect(await tablasDelGasto()).toEqual(TRES);
    expect(await enBaseAparte((db) => db.cliente.count())).toBe(1);
  }, PLAZO_MS);

  test("base con la 0040 y la 0041 que después recibe una de número menor", async () => {
    copiar(HASTA_LA_0014);
    copiar(DEL_GASTO);
    desplegar();
    const antes = await aplicadas();
    mkdirSync(join(carpeta, "migrations", INVENTADA));
    writeFileSync(join(carpeta, "migrations", INVENTADA, "migration.sql"), "CREATE TABLE prueba_0015 (id integer);\n");
    desplegar();
    expect(await aplicadas()).toEqual([...antes, INVENTADA].sort());
    expect(await tablasDelGasto()).toEqual(TRES);
  }, PLAZO_MS);
});
