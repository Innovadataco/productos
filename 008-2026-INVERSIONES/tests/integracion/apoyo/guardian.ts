// Corre el guardián del esquema (scripts/verificar-esquema.sql) tras romper algo, en una transacción que SIEMPRE se deshace.
// Solo toca el catálogo. No es una prueba (no termina en .test.ts). Lo usan guardian-esquema.test.ts y
// guardian-esquema-tablas-roles.test.ts; instantes-base.test.ts y lotes.test.ts, que traen su propia copia, importan solo el preludio.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";

/** El texto del guardián, tal cual está en scripts/. */
export const guardian = readFileSync(fileURLToPath(new URL("../../../scripts/verificar-esquema.sql", import.meta.url)), "utf8");

/**
 * El guardián exige el rol inv_app (en producción lo crea crear-roles-prod.sql; la base de pruebas del Mac y del CI no lo trae).
 * Se crea dentro de la transacción que se deshace, así que no queda nada en el clúster; si ya existe, no hace nada.
 */
export const PRELUDIO_INV_APP =
  "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_app') THEN CREATE ROLE inv_app NOLOGIN; END IF; END $$";

class Deshacer extends Error {}

/** Corre `romper` y luego `sql` (por omisión el guardián) en una transacción que siempre se deshace; devuelve su error o null. */
export function crearGuardianTras(db: PrismaClient, sql: string = guardian) {
  return async (romper: readonly string[], preludio: readonly string[] = [PRELUDIO_INV_APP]): Promise<string | null> => {
    let error: string | null = null;
    try {
      await db.$transaction(
        async (tx) => {
          for (const s of [...preludio, ...romper]) await tx.$executeRawUnsafe(s);
          try {
            await tx.$executeRawUnsafe(sql);
          } catch (e) {
            error = e instanceof Error ? e.message : String(e);
          }
          throw new Deshacer();
        },
        { timeout: 30_000 },
      );
    } catch (e) {
      if (!(e instanceof Deshacer)) throw e;
    }
    return error;
  };
}
