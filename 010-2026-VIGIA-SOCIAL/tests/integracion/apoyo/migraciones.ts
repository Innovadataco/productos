/**
 * Una base aparte donde correr las migraciones REALES con vs010_migrador y por partes: para probar qué hace una sobre
 * una base que ya tiene datos.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { conectar, urlDe } from "./conexiones";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const MIGRACIONES = join(RAIZ, "prisma", "migrations");

export type BaseAparte = Readonly<{
  urlMigrador: string;
  /** Copia esas migraciones a la carpeta que se aplica; `prisma("migrate", "deploy")` las corre. */
  copiar: (cuales: RegExp) => void;
  /** Una migración que no existe en el repo: solo queda en la carpeta temporal. */
  inventar: (nombre: string, sql: string) => void;
  prisma: (...args: string[]) => { codigo: number | null; salida: string };
  comoMigrador: <T>(fn: (db: PrismaClient) => Promise<T>) => Promise<T>;
  comoArranque: <T>(fn: (db: PrismaClient) => Promise<T>) => Promise<T>;
  borrar: () => Promise<void>;
}>;

export async function crearBaseAparte(sufijo: string): Promise<BaseAparte> {
  const arranque = conectar("ARRANQUE");
  const base = `${new URL(urlDe("ARRANQUE")).pathname.slice(1)}_${sufijo}`;
  const enLaBase = (url: string): string => {
    const otra = new URL(url);
    otra.pathname = `/${base}`;
    return otra.toString();
  };
  const urlMigrador = enLaBase(urlDe("MIGRADOR"));
  const carpeta = mkdtempSync(join(tmpdir(), "vs010-migracion-"));

  async function en<T>(url: string, fn: (db: PrismaClient) => Promise<T>): Promise<T> {
    const db = new PrismaClient({ datasourceUrl: enLaBase(url) });
    try {
      return await fn(db);
    } finally {
      await db.$disconnect();
    }
  }

  await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
  await arranque.$executeRawUnsafe(`CREATE DATABASE "${base}" OWNER vs010_migrador`);
  await en(urlDe("ARRANQUE"), (db) => db.$executeRawUnsafe("ALTER SCHEMA public OWNER TO vs010_migrador"));
  cpSync(join(RAIZ, "prisma", "schema.prisma"), join(carpeta, "schema.prisma"));
  cpSync(join(MIGRACIONES, "migration_lock.toml"), join(carpeta, "migrations", "migration_lock.toml"));

  return {
    urlMigrador,
    copiar: (cuales) => {
      for (const migracion of readdirSync(MIGRACIONES).filter((nombre) => cuales.test(nombre))) {
        cpSync(join(MIGRACIONES, migracion), join(carpeta, "migrations", migracion), { recursive: true });
      }
    },
    inventar: (nombre, sql) => {
      mkdirSync(join(carpeta, "migrations", nombre));
      writeFileSync(join(carpeta, "migrations", nombre, "migration.sql"), sql);
    },
    prisma: (...args) => {
      const r = spawnSync(join(RAIZ, "node_modules/.bin/prisma"), [...args, "--schema", join(carpeta, "schema.prisma")], {
        cwd: RAIZ,
        encoding: "utf8",
        env: { ...process.env, DATABASE_URL: urlMigrador, CHECKPOINT_DISABLE: "1" },
      });
      return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
    },
    comoMigrador: (fn) => en(urlDe("MIGRADOR"), fn),
    comoArranque: (fn) => en(urlDe("ARRANQUE"), fn),
    borrar: async () => {
      rmSync(carpeta, { recursive: true, force: true });
      await arranque.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
      await arranque.$disconnect();
    },
  };
}
