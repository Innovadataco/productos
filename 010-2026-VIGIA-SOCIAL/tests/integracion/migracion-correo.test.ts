/**
 * La 0011 sobre una base con datos: si algún correo ya guardado no cumple la forma nueva, falla diciendo cuántos son,
 * sin mostrar ninguno y sin cambiar nada; corregidos, se aplica. Se corren las migraciones REALES en una base aparte,
 * con vs010_migrador, hasta la 0010 y después la 0011. Datos inventados.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar, urlDe } from "./apoyo/conexiones";

const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const MIGRACIONES = join(RAIZ, "prisma", "migrations");
const NUEVA = "0011_usuario_correo_ascii";
const PLAZO_MS = 120_000;
// Los dos entraban con la forma anterior.
const NO_CUMPLEN = ["josé@ejemplo.example", "аna@ejemplo.example"];
const CUMPLE = "bien@ejemplo.example";

let arranque: PrismaClient;
let carpeta: string;
let base: string;
let urlMigrador: string;

const enLaBase = (url: string): string => {
  const otra = new URL(url);
  otra.pathname = `/${base}`;
  return otra.toString();
};

function prisma(...args: string[]): { codigo: number | null; salida: string } {
  const r = spawnSync(join(RAIZ, "node_modules/.bin/prisma"), [...args, "--schema", join(carpeta, "schema.prisma")], {
    cwd: RAIZ,
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: urlMigrador, CHECKPOINT_DISABLE: "1" },
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

const copiar = (migracion: string): void =>
  cpSync(join(MIGRACIONES, migracion), join(carpeta, "migrations", migracion), { recursive: true });

async function enBaseAparte<T>(url: string, fn: (db: PrismaClient) => Promise<T>): Promise<T> {
  const db = new PrismaClient({ datasourceUrl: enLaBase(url) });
  try {
    return await fn(db);
  } finally {
    await db.$disconnect();
  }
}

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  base = `${new URL(urlDe("ARRANQUE")).pathname.slice(1)}_migracion`;
  urlMigrador = enLaBase(urlDe("MIGRADOR"));
  await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque.$executeRawUnsafe(`CREATE DATABASE "${base}" OWNER vs010_migrador`);
  await enBaseAparte(urlDe("ARRANQUE"), (db) => db.$executeRawUnsafe("ALTER SCHEMA public OWNER TO vs010_migrador"));

  carpeta = mkdtempSync(join(tmpdir(), "vs010-migracion-"));
  cpSync(join(RAIZ, "prisma", "schema.prisma"), join(carpeta, "schema.prisma"));
  cpSync(join(MIGRACIONES, "migration_lock.toml"), join(carpeta, "migrations", "migration_lock.toml"));
  for (const migracion of readdirSync(MIGRACIONES).filter((nombre) => /^00(0\d|10)_/.test(nombre))) copiar(migracion);
}, PLAZO_MS);

afterAll(async () => {
  if (carpeta) rmSync(carpeta, { recursive: true, force: true });
  if (arranque) await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque?.$disconnect();
});

describe("0011 sobre una base con datos", () => {
  test("con correos que no cumplen falla con su número, sin mostrarlos y sin cambiar nada", async () => {
    expect(prisma("migrate", "deploy").codigo).toBe(0);
    await enBaseAparte(urlMigrador, async (db) => {
      for (const correo of [...NO_CUMPLEN, CUMPLE]) await db.$executeRaw`INSERT INTO usuario (correo) VALUES (${correo})`;
    });

    copiar(NUEVA);
    const { codigo, salida } = prisma("migrate", "deploy");
    expect(codigo).not.toBe(0);
    expect(salida).toContain("0011: 2 correo(s) de usuario no cumplen la forma nueva");
    for (const correo of [...NO_CUMPLEN, CUMPLE]) expect(salida).not.toContain(correo);
    const columnas = await enBaseAparte(urlMigrador, (db) =>
      db.$queryRaw<unknown[]>`SELECT 1 AS hay FROM information_schema.columns
        WHERE table_name = 'usuario' AND column_name = 'clave_hash'`,
    );
    expect(columnas).toHaveLength(1);
  }, PLAZO_MS);

  // En este punto el migrador no tiene política de UPDATE sobre usuario (llega con la 0012): los corrige el superusuario.
  test("corregidos los correos, se aplica", async () => {
    await enBaseAparte(urlDe("ARRANQUE"), async (db) => {
      for (const [i, correo] of NO_CUMPLEN.entries()) {
        const nuevo = `corregido${i}@ejemplo.example`;
        expect(await db.$executeRaw`UPDATE usuario SET correo = ${nuevo} WHERE correo = ${correo}`).toBe(1);
      }
    });
    expect(prisma("migrate", "resolve", "--rolled-back", NUEVA).codigo).toBe(0);
    expect(prisma("migrate", "deploy").codigo).toBe(0);
  }, PLAZO_MS);
});
