/**
 * La base de desarrollo sobrevive a la integración: los roles son del servidor, así que si la integración cambiara sus
 * claves, la app de desarrollo dejaría de entrar. Aquí se preparan una base de desarrollo y una de pruebas propias
 * (`vigia_dev` no existe en el CI, y `vigia_test` la está usando la suite) con los dos scripts reales.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar, urlDe } from "./apoyo/conexiones";

const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_DE_PREPARACION = 120;
const PLAZO_MS = SEGUNDOS_DE_PREPARACION * MS_POR_SEGUNDO;
const DESARROLLO = "vigia_dev_comprobacion";
const PRUEBAS = "vigia_comprobacion_test";
const RAIZ = fileURLToPath(new URL("../..", import.meta.url));

/** El rol y la clave que `.env.example` le dice al desarrollador que use (la variable de entorno manda). */
function accesoDocumentado(): { usuario: string; clave: string } {
  const linea = /^# DATABASE_URL=(\S+)$/m.exec(readFileSync(`${RAIZ}/.env.example`, "utf8"));
  if (!linea) throw new Error("Falta el ejemplo de DATABASE_URL en .env.example.");
  const url = new URL(linea[1]!);
  return { usuario: url.username, clave: process.env.VIGIA_CLAVE_APP || url.password };
}

function urlEn(base: string, acceso?: { usuario: string; clave: string }): string {
  const url = new URL(urlDe("ARRANQUE"));
  url.pathname = `/${base}`;
  if (acceso) Object.assign(url, { username: acceso.usuario, password: encodeURIComponent(acceso.clave) });
  return url.toString();
}

function correr(script: string[], env: Record<string, string>): string {
  const r = spawnSync(process.execPath, script, {
    cwd: RAIZ,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: PLAZO_MS,
  });
  const salida = `${r.stdout}${r.stderr}`;
  if (r.status !== 0) throw new Error(`${script.join(" ")} salió con ${r.status}:\n${salida}`);
  return salida;
}

async function comoArranque(sentencias: string[]): Promise<void> {
  const arranque = conectar("ARRANQUE");
  try {
    for (const sentencia of sentencias) await arranque.$executeRawUnsafe(sentencia);
  } finally {
    await arranque.$disconnect();
  }
}

const borrar = [DESARROLLO, PRUEBAS].map((base) => `DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`);
let salidaDeDesarrollo = "";

beforeAll(async () => {
  await comoArranque([...borrar, `CREATE DATABASE "${DESARROLLO}"`]);
  salidaDeDesarrollo = correr(["scripts/preparar-base.mjs"], {
    VIGIA_URL_PREPARAR: urlEn(DESARROLLO),
    VIGIA_ENTORNO: "desarrollo",
  });
  correr(["scripts/integracion.mjs", "--solo-preparar"], { DATABASE_URL_TEST: urlEn(PRUEBAS) });
}, PLAZO_MS);

afterAll(async () => {
  await comoArranque(borrar);
}, PLAZO_MS);

describe("base de desarrollo", () => {
  test("después de preparar la integración, vs010_app sigue entrando con su clave y no es superusuario", async () => {
    const app = new PrismaClient({ datasourceUrl: urlEn(DESARROLLO, accesoDocumentado()) });
    try {
      const filas = await app.$queryRaw<Array<{ actual: string; base: string; superusuario: boolean; salta: boolean }>>`
        SELECT current_user::text AS actual, current_database()::text AS base, rolsuper AS superusuario,
               rolbypassrls AS salta
        FROM pg_roles WHERE rolname = current_user`;
      expect(filas).toEqual([{ actual: "vs010_app", base: DESARROLLO, superusuario: false, salta: false }]);
      // Migrada y con privilegios: la app puede leer las llaves (sin cliente fijado, 0 filas).
      expect(await app.$queryRaw`SELECT version FROM llave_cliente`).toEqual([]);
    } finally {
      await app.$disconnect();
    }
  });

  test("vs010_migrador es el dueño de la base y del esquema public", async () => {
    const db = new PrismaClient({ datasourceUrl: urlEn(DESARROLLO) });
    try {
      const filas = await db.$queryRaw<Array<{ base: string; esquema: string }>>`
        SELECT pg_get_userbyid(d.datdba)::text AS base, pg_get_userbyid(n.nspowner)::text AS esquema
        FROM pg_database d, pg_namespace n
        WHERE d.datname = current_database() AND n.nspname = 'public'`;
      expect(filas).toEqual([{ base: "vs010_migrador", esquema: "vs010_migrador" }]);
    } finally {
      await db.$disconnect();
    }
  });

  test("la preparación no escribe las claves", () => {
    expect(salidaDeDesarrollo).toContain("preparada");
    expect(salidaDeDesarrollo).not.toContain(accesoDocumentado().clave);
    expect(salidaDeDesarrollo).not.toMatch(/desarrollo-vs010/);
  });
});
