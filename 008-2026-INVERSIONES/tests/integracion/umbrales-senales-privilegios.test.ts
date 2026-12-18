// D-039 F1 · los privilegios REALES (docker/migrador/privilegios.sql aplicado tal cual) de inv_app y de inv_lectura sobre umbral_senal_version,
// contra PostgreSQL, todo en ROLLBACK. Mismo patrón que el ALTO-2 de D-038 (roles-lectura-local.test.ts, simulacion_guardada):
// D-039 F6: inv_app lee (SELECT general) e INSERTa por columna SIN "creadaEn" (la pone la base; nombrarla da 42501); UPDATE, DELETE y TRUNCATE dan 42501; inv_lectura no recibe NADA (42501).
// Los disparadores y las reglas de la tabla se prueban como inv_app con el archivo REAL (el camino que usa /api/senales/umbrales).
// Base: solo *_test; los roles son de todo el clúster: cada caso compara pg_roles, pg_auth_members y pg_db_role_setting antes y después.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { funcion, leer008, ruta008 } from "../unit/produccion/falsos";
import { UMBRAL_SENAL_VERSION_INSERT } from "../unit/produccion/permisos-umbrales-senales";

const db = new PrismaClient();
const T = "umbral_senal_version";
class Deshacer extends Error {}
type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
function sentencias(texto: string): string[] {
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
const SQL_PRIVILEGIOS = leer008("docker/migrador/privilegios.sql");
const corrida = Date.now().toString(36);
const DUENO = `dueno-umbsen-${corrida}`;

const COLUMNAS = UMBRAL_SENAL_VERSION_INSERT.map((c) => `"${c}"`).join(", ");
const VALORES: Record<string, string> = {
  id: `'us-app-${corrida}'`, version: `(SELECT max(version) + 1 FROM ${T})`, dividendoDiasAviso: "20", comisionPctAviso: "1.5", historiaDistanciaPctAviso: "12",
  puntasDiferenciaPctAviso: "3", puntasBandaPct: "12", puntasBandaToleranciaPct: "0.5", motivo: "'ficticio'", autorId: `'${DUENO}'`,
};
const INSERT_PRODUCCION = `INSERT INTO ${T} (${COLUMNAS}) VALUES (${UMBRAL_SENAL_VERSION_INSERT.map((c) => VALORES[c]).join(", ")}) RETURNING version, "creadaEn"`;
const GRANT_INSERT = /GRANT INSERT \(id, version, "dividendoDiasAviso"[^)]*\) ON TABLE public\.umbral_senal_version TO inv_app;/;
const GRANT_INSERT_F6 = `GRANT INSERT (id, version, "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", motivo, "autorId") ON TABLE public.umbral_senal_version TO inv_app;`;
const EJECUTA_SELECT_TABLAS = "GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;";

async function correr(tx: Tx, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

/** Corre `sentencia` en un SAVEPOINT y devuelve el SQLSTATE si falló (la transacción sigue viva), o null. */
async function intentar(tx: Tx, sentencia: string): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  try {
    await tx.$queryRawUnsafe(sentencia);
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
    return null;
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
    const meta = (e as { meta?: { code?: string } }).meta;
    return meta?.code ?? (e instanceof Error ? e.message : String(e));
  }
}

/** Como `intentar`, pero devuelve también el mensaje: distingue el rechazo de un DISPARADOR (RAISE EXCEPTION con su texto) del de una CHECK (nombre de la restricción). */
async function intentarConMensaje(tx: Tx, sentencia: string): Promise<{ codigo: string | null; mensaje: string }> {
  await tx.$executeRawUnsafe("SAVEPOINT intento_m");
  try {
    await tx.$queryRawUnsafe(sentencia);
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento_m");
    return { codigo: null, mensaje: "" };
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento_m");
    const meta = (e as { meta?: { code?: string; message?: string } }).meta;
    return { codigo: meta?.code ?? null, mensaje: meta?.message ?? (e instanceof Error ? e.message : String(e)) };
  }
}

async function instantanea(): Promise<string> {
  const roles = await db.$queryRawUnsafe<{ j: string }[]>("SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname");
  const miembros = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option)::text AS j FROM pg_auth_members ORDER BY 1");
  const ajustes = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1");
  return JSON.stringify([roles.map((r) => r.j), miembros.map((r) => r.j), ajustes.map((r) => r.j)]);
}

async function enRollback(pasos: (tx: Tx) => Promise<void>): Promise<void> {
  const antes = await instantanea();
  try {
    await db.$transaction(
      async (tx) => {
        const t = tx as unknown as Tx;
        await t.$executeRawUnsafe("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_app') THEN CREATE ROLE inv_app NOLOGIN; END IF; END $$");
        await pasos(t);
        throw new Deshacer();
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  expect(await instantanea(), "pg_roles, pg_auth_members y pg_db_role_setting quedaron distintos").toBe(antes);
}

/** Aplica `texto` (con inv_lectura antes: privilegios.sql también le da permisos), siembra al dueño y pasa a inv_app. */
async function comoApp(tx: Tx, texto: string): Promise<void> {
  await correr(tx, SQL_ROL);
  await correr(tx, texto);
  await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_app");
  await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('${DUENO}', '${DUENO}@ejemplo.invalid', 'DUENO')`);
  await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
}

/**
 * inv_app con el archivo REAL de privilegios (que ya trae el GRANT INSERT de F6), dentro de la transacción de la prueba (que termina en ROLLBACK): los disparadores del autor
 * y de la versión dependen del rol (para el dueño de la tabla el del autor deja pasar el nulo), así que solo se prueban por el camino de F6: como inv_app.
 */
async function comoAppConInsert(tx: Tx): Promise<void> {
  await comoApp(tx, SQL_PRIVILEGIOS);
}

beforeAll(async () => {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("inv_app REAL (privilegios.sql) sobre umbral_senal_version, todo en ROLLBACK", () => {
  it("el texto de privilegios.sql trae el GRANT INSERT de F6 (exacto) y el SELECT general; la lista única no nombra creadaEn (control del apoyo)", () => {
    expect(SQL_PRIVILEGIOS).toMatch(GRANT_INSERT);
    expect(SQL_PRIVILEGIOS).toContain(GRANT_INSERT_F6);
    expect(SQL_PRIVILEGIOS).toContain(EJECUTA_SELECT_TABLAS);
    expect(UMBRAL_SENAL_VERSION_INSERT).not.toContain("creadaEn");
    expect(Object.keys(VALORES).sort()).toEqual([...UMBRAL_SENAL_VERSION_INSERT].sort());
  });

  it("con el archivo REAL: SELECT e INSERT (las 10 columnas de F6) funcionan; UPDATE, DELETE y TRUNCATE dan 42501", async () => {
    await enRollback(async (tx) => {
      await comoApp(tx, SQL_PRIVILEGIOS);
      expect(await intentar(tx, `SELECT version, motivo, "autorId", "creadaEn" FROM ${T}`)).toBeNull();
      expect(await intentar(tx, INSERT_PRODUCCION)).toBeNull();
      expect(await intentar(tx, `UPDATE ${T} SET motivo = 'otro'`)).toBe("42501");
      expect(await intentar(tx, `DELETE FROM ${T}`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE ${T}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("un INSERT que nombra creadaEn da 42501 (la hora la pone la base: el GRANT no la incluye)", async () => {
    await enRollback(async (tx) => {
      await comoApp(tx, SQL_PRIVILEGIOS);
      const conHora = INSERT_PRODUCCION.replace(`${COLUMNAS})`, `${COLUMNAS}, "creadaEn")`).replace(/ VALUES \((.*)\) RETURNING/, " VALUES ($1, now()) RETURNING");
      expect(conHora).not.toBe(INSERT_PRODUCCION);
      expect(conHora).toMatch(/"creadaEn"\) VALUES/);
      expect(await intentar(tx, conHora)).toBe("42501");
      // Control positivo: el mismo INSERT sin creadaEn pasa y la hora la puso la base (no es el reloj del cliente).
      const r = await tx.$queryRawUnsafe<{ cuando: Date; ahora: Date }[]>(`${INSERT_PRODUCCION.replace(/RETURNING.*$/, "RETURNING \"creadaEn\" AS cuando, clock_timestamp() AS ahora")}`);
      expect(r).toHaveLength(1);
      expect(Math.abs(r[0]!.ahora.getTime() - r[0]!.cuando.getTime())).toBeLessThan(5000);
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("control positivo por mutación: sin el GRANT INSERT de F6, el mismo INSERT vuelve a dar 42501 (la prueba sí distingue)", async () => {
    const mutado = SQL_PRIVILEGIOS.replace(GRANT_INSERT_F6, "");
    expect(mutado).not.toBe(SQL_PRIVILEGIOS);
    await enRollback(async (tx) => {
      await comoApp(tx, mutado);
      expect(await intentar(tx, INSERT_PRODUCCION)).toBe("42501");
      expect(await intentar(tx, `UPDATE ${T} SET motivo = 'otro'`)).toBe("42501");
      expect(await intentar(tx, `DELETE FROM ${T}`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE ${T}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("el disparador del autor manda para inv_app (con el GRANT de F6 repuesto en la transacción): la familia y el autor nulo los rechaza el DISPARADOR (23514 y su mensaje), no solo la CHECK", async () => {
    await enRollback(async (tx) => {
      await comoAppConInsert(tx);
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES ('fam-${corrida}', 'fam-${corrida}@ejemplo.invalid', 'FAMILIA')`);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      const familia = await intentarConMensaje(tx, INSERT_PRODUCCION.replace(`'${DUENO}'`, `'fam-${corrida}'`));
      expect(familia.codigo).toBe("23514");
      expect(familia.mensaje).toMatch(/solo el dueño firma una versión de umbrales de las señales/);
      const nulo = await intentarConMensaje(tx, INSERT_PRODUCCION.replace(`'${DUENO}'`, "NULL"));
      expect(nulo.codigo).toBe("23514");
      expect(nulo.mensaje).toMatch(/solo el dueño firma una versión de umbrales de las señales/);
      expect(nulo.mensaje).not.toMatch(/umbral_senal_version_autor_chk/);
      // Control positivo: el dueño de la cuenta (rol DUENO) sí firma.
      expect(await intentar(tx, INSERT_PRODUCCION)).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("inv_app (con el GRANT de F6 en la transacción): la versión debe ser la mayor + 1; 2147483647, mayor y mayor + 2 los rechaza el DISPARADOR de la secuencia (23514 y su mensaje) y mayor + 1 pasa", async () => {
    await enRollback(async (tx) => {
      await comoAppConInsert(tx);
      const conVersion = (v: string, id: string): string => INSERT_PRODUCCION.replace(VALORES.version!, v).replace(VALORES.id!, `'${id}'`);
      for (const [v, id] of [["2147483647", "t"], [`(SELECT max(version) + 2 FROM ${T})`, "m2"], [`(SELECT max(version) FROM ${T})`, "m0"]] as const) {
        const r = await intentarConMensaje(tx, conVersion(v, `us-app-${corrida}-${id}`));
        expect(r.codigo, id).toBe("23514");
        expect(r.mensaje, id).toMatch(/la versión debe ser la siguiente a la mayor/);
      }
      expect(await intentar(tx, conVersion(`(SELECT max(version) + 1 FROM ${T})`, `us-app-${corrida}-m1`))).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("columna por columna: inv_app tiene SELECT en TODAS, INSERT en las 10 de F6 y no en creadaEn, UPDATE en ninguna; inv_lectura nada; un INSERT sin puntasBandaPct falla por NOT NULL (23502)", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await correr(tx, SQL_PRIVILEGIOS);
      const cols = await tx.$queryRawUnsafe<{ c: string; sel: boolean; ins: boolean; upd: boolean; lec: boolean }[]>(
        `SELECT column_name AS c, has_column_privilege('inv_app', 'public.${T}', column_name, 'SELECT') AS sel, has_column_privilege('inv_app', 'public.${T}', column_name, 'INSERT') AS ins,
                has_column_privilege('inv_app', 'public.${T}', column_name, 'UPDATE') AS upd, has_column_privilege('inv_lectura', 'public.${T}', column_name, 'SELECT') AS lec
           FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${T}'`,
      );
      expect(cols.length).toBeGreaterThanOrEqual(10);
      expect(cols.filter((x) => !x.sel)).toEqual([]);
      expect(cols.filter((x) => x.ins).map((x) => x.c).sort()).toEqual([...UMBRAL_SENAL_VERSION_INSERT].sort());
      expect(cols.find((x) => x.c === "creadaEn")?.ins).toBe(false);
      expect(cols.filter((x) => x.upd || x.lec)).toEqual([]);
    });
    await enRollback(async (tx) => {
      await comoAppConInsert(tx);
      const campos = UMBRAL_SENAL_VERSION_INSERT.filter((c) => c !== "puntasBandaPct");
      const sinBanda = `INSERT INTO ${T} (${campos.map((c) => `"${c}"`).join(", ")}) VALUES (${campos.map((c) => VALORES[c]).join(", ")})`;
      expect(sinBanda).not.toBe(INSERT_PRODUCCION);
      expect(await intentar(tx, sinBanda)).toBe("23502");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("la tolerancia de la banda: inv_app la LEE y la INSERTa (va en la lista de F6) pero no la actualiza (42501); inv_lectura nada", async () => {
    await enRollback(async (tx) => {
      await comoApp(tx, SQL_PRIVILEGIOS);
      expect(await intentar(tx, `SELECT "puntasBandaToleranciaPct" FROM ${T}`)).toBeNull();
      expect(await intentar(tx, INSERT_PRODUCCION.replace(`${VALORES.puntasBandaToleranciaPct}`, "0.7"))).toBeNull();
      const leida = await tx.$queryRawUnsafe<{ t: string }[]>(`SELECT "puntasBandaToleranciaPct"::text AS t FROM ${T} ORDER BY version DESC LIMIT 1`);
      expect(leida).toEqual([{ t: "0.70" }]);
      expect(await intentar(tx, `UPDATE ${T} SET "puntasBandaToleranciaPct" = 0.6`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      const f = await tx.$queryRawUnsafe<Record<string, boolean>[]>(
        `SELECT has_column_privilege('inv_app', 'public.${T}', 'puntasBandaToleranciaPct', 'SELECT') AS app_sel, has_column_privilege('inv_app', 'public.${T}', 'puntasBandaToleranciaPct', 'INSERT') AS app_ins,
                has_column_privilege('inv_app', 'public.${T}', 'puntasBandaToleranciaPct', 'UPDATE') AS app_upd, has_column_privilege('inv_lectura', 'public.${T}', 'puntasBandaToleranciaPct', 'SELECT') AS lec_sel`,
      );
      expect(f).toEqual([{ app_sel: true, app_ins: true, app_upd: false, lec_sel: false }]);
    });
  });

  it("control positivo por mutación, sin el SELECT de las tablas: ni siquiera inv_app lee (42501), así que el SELECT de la prueba sí distingue", async () => {
    const mutado = SQL_PRIVILEGIOS.replace(EJECUTA_SELECT_TABLAS, "NULL;");
    expect(mutado).not.toBe(SQL_PRIVILEGIOS);
    await enRollback(async (tx) => {
      await comoApp(tx, mutado);
      expect(await intentar(tx, `SELECT version FROM ${T}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });
});

describe("inv_lectura REAL (privilegios.sql) sobre umbral_senal_version: nada, todo en ROLLBACK", () => {
  it("SELECT, INSERT, UPDATE, DELETE y TRUNCATE dan 42501 (con el USAGE del esquema, sin él no habría ni nombre)", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await correr(tx, SQL_PRIVILEGIOS);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_lectura");
      expect(await intentar(tx, `SELECT version FROM public.${T}`)).toBe("42501");
      expect(await intentar(tx, `SELECT * FROM public.${T}`)).toBe("42501");
      expect(await intentar(tx, `INSERT INTO public.${T} (id) VALUES ('x')`)).toBe("42501");
      expect(await intentar(tx, `UPDATE public.${T} SET motivo = 'x'`)).toBe("42501");
      expect(await intentar(tx, `DELETE FROM public.${T}`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE public.${T}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      // Control positivo: la prueba sí distingue, porque lo que inv_lectura SÍ lee (la tabla de simulaciones) responde.
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_lectura");
      expect(await intentar(tx, "SELECT numero FROM public.simulacion_guardada LIMIT 1")).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
      const t = await tx.$queryRawUnsafe<{ sel: boolean; ins: boolean }[]>(
        `SELECT has_table_privilege('inv_lectura','public.${T}','SELECT') AS sel, has_table_privilege('inv_lectura','public.${T}','INSERT') AS ins`,
      );
      expect(t).toEqual([{ sel: false, ins: false }]);
    });
  });

  it("ninguna columna: has_column_privilege es falso en todas", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await correr(tx, SQL_PRIVILEGIOS);
      const cols = await tx.$queryRawUnsafe<{ c: string; ok: boolean }[]>(
        `SELECT column_name AS c, has_column_privilege('inv_lectura', 'public.${T}', column_name, 'SELECT') AS ok FROM information_schema.columns WHERE table_name = '${T}' AND table_schema = 'public'`,
      );
      expect(cols.length).toBe(11);
      expect(cols.filter((x) => x.ok)).toEqual([]);
    });
  });
});
