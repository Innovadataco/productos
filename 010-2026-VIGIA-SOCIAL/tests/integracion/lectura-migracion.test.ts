/**
 * Las 0042 a 0045 en una base nueva y en una ya migrada con datos, sin ninguna de las 0015 a 0029. Se corren las
 * migraciones REALES en una base aparte, con vs010_migrador.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { conectar, urlDe } from "./apoyo/conexiones";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MIGRACIONES = join(RAIZ, "prisma", "migrations");
const PLAZO_MS = 120_000;
const SIN_LECTURA = /^00(0\d|1[0-4]|4[01])_/;
const DE_LECTURA = /^004[2-5]_/;
const NUEVAS = 7;

let arranque: PrismaClient;
let carpeta: string;
let base: string;

const enLaBase = (url: string): string => {
  const otra = new URL(url);
  otra.pathname = `/${base}`;
  return otra.toString();
};

function desplegar(cuales: RegExp): void {
  for (const nombre of readdirSync(MIGRACIONES).filter((n) => cuales.test(n))) {
    cpSync(join(MIGRACIONES, nombre), join(carpeta, "migrations", nombre), { recursive: true });
  }
  const r = spawnSync(join(RAIZ, "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", join(carpeta, "schema.prisma")], {
    cwd: RAIZ,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: enLaBase(urlDe("MIGRADOR")), CHECKPOINT_DISABLE: "1" },
  });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
}

async function enBaseAparte<T>(fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient({ datasourceUrl: enLaBase(urlDe("ARRANQUE")) });
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

const tablasDeLectura = () =>
  enBaseAparte(async (db) => {
    const filas = await db.$queryRaw<unknown[]>`
      SELECT 1 FROM pg_tables WHERE tablename ~ '^(publicacion|lectura_|cuenta_seguidores)'`;
    return filas.length;
  });

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  base = `${new URL(urlDe("ARRANQUE")).pathname.slice(1)}_lectura`;
});

beforeEach(async () => {
  await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque.$executeRawUnsafe(`CREATE DATABASE "${base}" OWNER vs010_migrador`);
  await enBaseAparte((db) => db.$executeRawUnsafe("ALTER SCHEMA public OWNER TO vs010_migrador"));
  carpeta = mkdtempSync(join(tmpdir(), "vs010-lectura-"));
  cpSync(join(RAIZ, "prisma", "schema.prisma"), join(carpeta, "schema.prisma"));
  cpSync(join(MIGRACIONES, "migration_lock.toml"), join(carpeta, "migrations", "migration_lock.toml"));
});

afterEach(() => rmSync(carpeta, { recursive: true, force: true }));

afterAll(async () => {
  if (arranque) await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque?.$disconnect();
});

describe("migraciones de la lectura", () => {
  test("base nueva: todas de una vez", async () => {
    desplegar(/^\d{4}_/);
    expect(await tablasDeLectura()).toBe(NUEVAS);
  }, PLAZO_MS);

  test("base ya migrada y con datos, que recibe las 0042 a 0045", async () => {
    desplegar(SIN_LECTURA);
    await enBaseAparte((db) => db.$executeRawUnsafe("INSERT INTO cliente (nombre) VALUES ('Cliente Ficticio')"));
    expect(await tablasDeLectura()).toBe(0);
    desplegar(DE_LECTURA);
    expect(await tablasDeLectura()).toBe(NUEVAS);
  }, PLAZO_MS);
});
