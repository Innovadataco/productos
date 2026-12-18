// inv_app REAL en la base de PRUEBAS: aplica docker/migrador/privilegios.sql tal cual (con los roles de lectura antes) dentro de una transacción, siembra con la conexión del
// DUEÑO (superusuario de pruebas), pasa a `SET LOCAL ROLE inv_app` y corre los pasos con el cliente de la transacción. Todo termina en ROLLBACK y se compara pg_roles,
// pg_auth_members y pg_db_role_setting antes y después (los roles son de todo el clúster). Solo bases *_test. No es una prueba (no termina en .test.ts).
import type { Prisma, PrismaClient } from "@prisma/client";
import { expect } from "vitest";
import { funcion, leer008, ruta008 } from "../../unit/produccion/falsos";

export type TxApp = Prisma.TransactionClient;
class Deshacer extends Error {}

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
export function sentencias(texto: string): string[] {
  const limpio = texto.replace(/--.*$/gm, "");
  const salida: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < limpio.length; i += 1) {
    if (limpio.startsWith("$$", i)) {
      dentro = !dentro;
      actual += "$$";
      i += 1;
    } else if (limpio[i] === ";" && !dentro) {
      if (actual.trim() !== "") salida.push(actual.trim());
      actual = "";
    } else actual += limpio[i];
  }
  if (actual.trim() !== "") salida.push(actual.trim());
  return salida;
}

const SQL_ROL = (() => {
  const r = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_lectura", { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`sql_rol_lectura: ${r.stderr}`);
  return r.stdout;
})();
export const SQL_PRIVILEGIOS = leer008("docker/migrador/privilegios.sql");

async function correr(tx: TxApp, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

async function instantanea(db: PrismaClient): Promise<string> {
  const roles = await db.$queryRawUnsafe<{ j: string }[]>("SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname");
  const miembros = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option)::text AS j FROM pg_auth_members ORDER BY 1");
  const ajustes = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1");
  return JSON.stringify([roles.map((r) => r.j), miembros.map((r) => r.j), ajustes.map((r) => r.j)]);
}

/** Se niega fuera de una base *_test y sin superusuario (crea roles dentro de la transacción). */
export async function exigirBaseYSuperusuario(db: PrismaClient): Promise<void> {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
}

/**
 * `sembrar` corre como el dueño (crea usuarios, etc.); `pasos` corre como inv_app, con el cliente de la transacción (un `Pick<PrismaClient, …>` sirve). Siempre en ROLLBACK.
 * Un error de PostgreSQL dentro de `pasos` aborta la transacción: cada caso de error va al final de su propia corrida (o dentro de su propio SAVEPOINT).
 */
export async function enRollbackComoApp(db: PrismaClient, sembrar: (tx: TxApp) => Promise<void>, pasos: (tx: TxApp) => Promise<void>): Promise<void> {
  const antes = await instantanea(db);
  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_app') THEN CREATE ROLE inv_app NOLOGIN; END IF; END $$");
        await correr(tx, SQL_ROL);
        await correr(tx, SQL_PRIVILEGIOS);
        await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_app");
        await sembrar(tx);
        await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
        expect((await tx.$queryRawUnsafe<{ u: string }[]>("SELECT current_user::text AS u"))[0]?.u).toBe("inv_app");
        await pasos(tx);
        throw new Deshacer();
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  expect(await instantanea(db), "pg_roles, pg_auth_members y pg_db_role_setting quedaron distintos").toBe(antes);
}
