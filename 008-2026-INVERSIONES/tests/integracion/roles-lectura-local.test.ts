// D-038 R1b (MEDIO-1, ALTO-1 y BAJO-3) · el SQL REAL de inv_lectura contra PostgreSQL, en local: sql_rol_lectura (scripts/crear-roles-prod.sh) y
// docker/migrador/privilegios.sql, sin emular nada de lo suyo. Lo mismo que prueba roles-base.test.ts, pero ese corre solo en GitHub Actions
// y corre solo en el CI de GitHub (job app-008 de inv.yml): esta es la ejecución real que hay en el Mac.
//
// Base: SOLO *_test (la de PRUEBAS). Todo dentro de BEGIN … ROLLBACK (CREATE ROLE, ALTER ROLE, GRANT y REVOKE son transaccionales), así que no
// queda ni un rol, ni un permiso, ni una fila. Salvo la secuencia: `nextval` no es transaccional, así que cada corrida gasta números de simulacion_guardada_numero_seq en la base *_test. Los roles son de TODO el clúster: cada caso compara pg_roles, pg_auth_members y
// pg_db_role_setting antes y después, y deben ser IDÉNTICOS. Los otros roles que privilegios.sql exige (inv_app) se emulan DENTRO de la misma
// transacción. Solo nombres ficticios.
// D-038 ALTO-2 (al final): lo mismo para inv_app sobre simulacion_guardada, con el privilegios.sql REAL (SELECT ON ALL TABLES, USAGE de las secuencias y el
// GRANT INSERT por columna) y controles positivos por mutación del texto. Corre en LOCAL (sin describe.skipIf(!EN_CI)).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { funcion, leer008, ruta008 } from "../unit/produccion/falsos";
import { SIMULACION_GUARDADA_DE_LA_BASE, SIMULACION_GUARDADA_INSERT } from "../unit/produccion/permisos-simulaciones";
import { guardaSinUsageDePublic, precondicionPublic, type EstadoDePublic } from "./apoyo/precondicion-public";

const db = new PrismaClient();
const T = "simulacion_guardada";

class Deshacer extends Error {}
type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
export function sentencias(texto: string): string[] {
  const sinComentarios = texto.replace(/--.*$/gm, "");
  const salida: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < sinComentarios.length; i += 1) {
    if (sinComentarios.startsWith("$$", i)) {
      dentro = !dentro;
      actual += "$$";
      i += 1;
    } else if (sinComentarios[i] === ";" && !dentro) {
      if (actual.trim() !== "") salida.push(actual.trim());
      actual = "";
    } else {
      actual += sinComentarios[i];
    }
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
const ESTADOS: readonly EstadoDePublic[] = ["base-nueva", "base-reiniciada"];
const GRANT_USAGE = "GRANT USAGE ON SCHEMA public TO inv_lectura;";

async function correr(tx: Tx, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

/** Corre `sentencia` dentro de un SAVEPOINT y devuelve el SQLSTATE si falló (la transacción sigue viva), o null. */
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

/** Lo que es de TODO el clúster y estos casos podrían tocar. */
async function instantanea(): Promise<string> {
  const roles = await db.$queryRawUnsafe<{ j: string }[]>("SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname");
  const miembros = await db.$queryRawUnsafe<{ j: string }[]>(
    "SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option)::text AS j FROM pg_auth_members ORDER BY 1",
  );
  const ajustes = await db.$queryRawUnsafe<{ j: string }[]>(
    "SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1",
  );
  return JSON.stringify([roles.map((r) => r.j), miembros.map((r) => r.j), ajustes.map((r) => r.j)]);
}

/** Corre `pasos` en UNA transacción que siempre se deshace y exige el clúster idéntico antes y después. */
async function enRollback(pasos: (tx: Tx) => Promise<void>): Promise<void> {
  const antes = await instantanea();
  try {
    await db.$transaction(
      async (tx) => {
        const t = tx as unknown as Tx;
        // Lo que privilegios.sql exige y no es de inv_lectura: inv_app (si el clúster no lo trae), dentro de la misma transacción.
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

const ATRIBUTOS = "rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit";

beforeAll(async () => {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
});
afterAll(async () => {
  await db.$disconnect();
});

describe("inv_lectura REAL (sql_rol_lectura y privilegios.sql) en PostgreSQL, todo en ROLLBACK", () => {
  it("sentencias() parte sin cortar los cuerpos $$ (control del apoyo)", () => {
    const partes = sentencias("DO $$ BEGIN PERFORM 1; END $$;\nALTER ROLE x NOLOGIN; -- nada;\n");
    expect(partes).toEqual(["DO $$ BEGIN PERFORM 1; END $$", "ALTER ROLE x NOLOGIN"]);
    expect(sentencias(SQL_ROL).length).toBeGreaterThanOrEqual(4);
  });

  it("MEDIO-1: crea el rol dos veces, sin ningún atributo y sin clave, sin membresías; privilegios.sql dos veces; SELECT real sí, INSERT y SELECT de orden 42501", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await correr(tx, SQL_ROL);
      const attr = await tx.$queryRawUnsafe<Record<string, boolean>[]>(`SELECT ${ATRIBUTOS} FROM pg_roles WHERE rolname = 'inv_lectura'`);
      expect(attr).toEqual([{ rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: false }]);
      const clave = await tx.$queryRawUnsafe<{ sin: boolean }[]>("SELECT rolpassword IS NULL AS sin FROM pg_authid WHERE rolname = 'inv_lectura'");
      expect(clave).toEqual([{ sin: true }]);
      const filas = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        "SELECT count(*) AS n FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole",
      );
      expect(Number(filas[0]!.n)).toBe(0);

      await correr(tx, SQL_PRIVILEGIOS);
      await correr(tx, SQL_PRIVILEGIOS);
      const esquema = await tx.$queryRawUnsafe<Record<string, boolean>[]>(
        "SELECT has_schema_privilege('inv_lectura','public','USAGE') AS usa, has_schema_privilege('inv_lectura','public','CREATE') AS crea",
      );
      expect(esquema).toEqual([{ usa: true, crea: false }]);

      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_lectura");
      expect(await intentar(tx, `SELECT numero, "creadaEn", resultado FROM ${T} LIMIT 1`)).toBeNull();
      expect(await intentar(tx, `INSERT INTO ${T} (id) VALUES ('x')`)).toBe("42501");
      expect(await intentar(tx, "SELECT * FROM orden")).toBe("42501");
      expect(await intentar(tx, "SELECT last_value FROM simulacion_guardada_numero_seq")).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  // E3' T1 (B, VB del Líder 09-12): el chequeo final con has_schema_privilege y su RAISE EXCEPTION salieron de privilegios.sql. Sin el GRANT del USAGE el archivo
  // ya no aborta; lo que queda comprobable aquí es que inv_lectura SIN el GRANT no tiene USAGE (el REVOKE ALL del esquema sí corre). Que el archivo REAL lo deje
  // con USAGE sí y CREATE no lo cubren la prueba de arriba (MEDIO-1) y la matriz-candado de E3b (privilegios de esquema de los 5 roles).
  it.each(ESTADOS)("ALTO-1, control de mutación: sin el USAGE del esquema en el texto de privilegios.sql el archivo ya no aborta (sin chequeo final) y inv_lectura queda SIN USAGE · PUBLIC: %s", async (estado) => {
    expect(SQL_PRIVILEGIOS).toContain(GRANT_USAGE);
    const sinGrant = SQL_PRIVILEGIOS.replace(GRANT_USAGE, "");
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      expect(await intentar(tx, `DO $$ BEGIN PERFORM 1; END $$`)).toBeNull();
      // Precondición dentro del ROLLBACK: la línea literal de crear-roles-prod.sql (con o sin USAGE de PUBLIC de partida) y la guarda después.
      await precondicionPublic(tx, estado);
      await tx.$executeRawUnsafe("SAVEPOINT mutado");
      await correr(tx, sinGrant);
      const esquema = await tx.$queryRawUnsafe<{ usa: boolean; crea: boolean }[]>(
        "SELECT has_schema_privilege('inv_lectura','public','USAGE') AS usa, has_schema_privilege('inv_lectura','public','CREATE') AS crea",
      );
      expect(esquema).toEqual([{ usa: false, crea: false }]);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT mutado");
    });
  });

  it.each(ESTADOS)("ALTO-1, control de mutación: sin el GRANT, el SELECT real como inv_lectura da 42501 (permission denied for schema public) · PUBLIC: %s", async (estado) => {
    const mutado = SQL_PRIVILEGIOS.replace(GRANT_USAGE, "");
    expect(mutado).not.toContain(GRANT_USAGE);
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await precondicionPublic(tx, estado);
      await correr(tx, mutado);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_lectura");
      // Con el nombre calificado: sin USAGE del esquema, un nombre sin calificar da 42P01 (PostgreSQL se salta el esquema que no puede usar).
      expect(await intentar(tx, `SELECT numero FROM public.${T} LIMIT 1`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      const t = await tx.$queryRawUnsafe<{ sel: boolean }[]>(`SELECT has_table_privilege('inv_lectura','public.${T}','SELECT') AS sel`);
      expect(t[0]!.sel).toBe(true);
    });
  });

  it("control positivo de la precondición: con USAGE de PUBLIC y SIN la línea literal, la guarda se pone en rojo; con la línea, queda en verde", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO PUBLIC");
      await expect(guardaSinUsageDePublic(tx)).rejects.toThrow(/PUBLIC tiene USAGE/);
      await precondicionPublic(tx, "base-reiniciada");
      await expect(guardaSinUsageDePublic(tx)).resolves.toBeUndefined();
    });
  });

  it("BAJO-3: una membresía dada por un rol que no es el superusuario de arranque, y otra de un rol que es miembro de inv_lectura, desaparecen", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      for (const r of ["inv_t_otorgante", "inv_t_rol_a", "inv_t_rol_b", "inv_t_miembro", "inv_t_miembro2"]) await tx.$executeRawUnsafe(`CREATE ROLE ${r} NOLOGIN`);
      // (1) rol_a → inv_lectura, dada por el usuario actual (superusuario); (2) rol_b → inv_lectura, dada por otro rol (con ADMIN OPTION);
      // (3) inv_lectura → miembro, dada por el usuario actual; (4) inv_lectura → miembro2, dada por otro rol, que depende de su ADMIN OPTION.
      await tx.$executeRawUnsafe("GRANT inv_t_rol_a TO inv_lectura");
      await tx.$executeRawUnsafe("GRANT inv_t_rol_b TO inv_t_otorgante WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT inv_t_rol_b TO inv_lectura GRANTED BY inv_t_otorgante");
      await tx.$executeRawUnsafe("GRANT inv_lectura TO inv_t_miembro");
      await tx.$executeRawUnsafe("GRANT inv_lectura TO inv_t_otorgante WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT inv_lectura TO inv_t_miembro2 GRANTED BY inv_t_otorgante");
      const cuenta = async () =>
        Number((await tx.$queryRawUnsafe<{ n: bigint }[]>("SELECT count(*) AS n FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole"))[0]!.n);
      expect(await cuenta()).toBe(5);

      // Control: el REVOKE de antes (sin GRANTED BY) deja la concesión del otro rol. Si algún día no la deja, este control avisa que la prueba ya no distingue.
      await tx.$executeRawUnsafe("SAVEPOINT control");
      await tx.$executeRawUnsafe("REVOKE inv_t_rol_b FROM inv_lectura");
      const sobran = await tx.$queryRawUnsafe<{ n: bigint }[]>("SELECT count(*) AS n FROM pg_auth_members WHERE member = 'inv_lectura'::regrole AND roleid = 'inv_t_rol_b'::regrole");
      expect(Number(sobran[0]!.n), "el REVOKE sin GRANTED BY ya quita la concesión de otro rol: la versión de PostgreSQL cambió").toBe(1);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT control");

      await correr(tx, SQL_ROL);
      expect(await cuenta()).toBe(0);
      await correr(tx, SQL_ROL);
      expect(await cuenta()).toBe(0);
    });
  });

  it("BAJO-3: si una membresía no se puede quitar, el SQL termina con RAISE EXCEPTION (no se calla)", async () => {
    // El bloque del script, con el REVOKE anulado, debe tropezar con la comprobación final.
    const sinRevoke = SQL_ROL.replace(/EXECUTE format\('REVOKE[^;]*;/, "NULL;");
    expect(sinRevoke).not.toBe(SQL_ROL);
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_rol_c NOLOGIN");
      await tx.$executeRawUnsafe("GRANT inv_t_rol_c TO inv_lectura");
      await tx.$executeRawUnsafe("SAVEPOINT mutado");
      await expect(correr(tx, sinRevoke)).rejects.toThrow(/inv_lectura: quedó una membresía \(en cualquiera de los dos sentidos\) que no se pudo quitar/);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT mutado");
    });
  });
});

// ---- D-038 ALTO-2 · los privilegios REALES de inv_app sobre simulacion_guardada (privilegios.sql aplicado tal cual, sin emular nada de lo suyo) ----
describe("inv_app REAL (privilegios.sql) sobre simulacion_guardada en PostgreSQL, todo en ROLLBACK", () => {
  const corridaApp = Date.now().toString(36);
  const COLUMNAS_INSERT = SIMULACION_GUARDADA_INSERT.map((c) => `"${c}"`).join(", ");
  const VALORES: Record<string, string> = {
    id: `'sim-app-${corridaApp}'`, usuarioId: `'dueno-app-${corridaApp}'`, instrumentoId: "'fic-especie'", nemotecnico: "'FICTICIA'", lado: "'COMPRAR'", cantidad: "10",
    precioLimite: "1000.5", comisionista: "'TRII'", saldo: "NULL", fuentePrecio: "'ESCRITO_TRII'", precioUsado: "1000.5", semilla: "1", trayectorias: "100",
    huella: `'${"a".repeat(64)}'`, formato: "'simulacion-guardada-v1'", entradas: "'{}'::jsonb", precio: "'{}'::jsonb", versiones: "'{}'::jsonb", resultado: "'{}'::jsonb",
  };
  const INSERT_PRODUCCION = `INSERT INTO ${T} (${COLUMNAS_INSERT}) VALUES (${SIMULACION_GUARDADA_INSERT.map((c) => VALORES[c]).join(", ")}) RETURNING numero, "creadaEn"`;
  const EJECUTA_USAGE_SECUENCIAS = "GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO inv_app;";
  const EJECUTA_SELECT_TABLAS = "GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;";
  const GRANT_INSERT_SIMULACION = /GRANT INSERT \(id, "usuarioId"[^)]*\) ON TABLE public\.simulacion_guardada TO inv_app;/;

  /** Aplica `texto` (con SQL_ROL antes: privilegios.sql también da permisos a inv_lectura), siembra al dueño como superusuario y pasa a inv_app. */
  async function comoApp(tx: Tx, texto: string): Promise<void> {
    await correr(tx, SQL_ROL);
    await correr(tx, texto);
    // El USAGE del esquema no es de privilegios.sql: en producción lo da scripts/crear-roles-prod.sql (:42 `REVOKE ALL ON SCHEMA public FROM PUBLIC;` y :43 `GRANT USAGE ON SCHEMA public TO inv_app;`), NO PUBLIC. Aquí se da explícito, en la transacción que se deshace.
    await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_app");
    await tx.$executeRawUnsafe(`INSERT INTO usuario (id, email, rol) VALUES (${VALORES.usuarioId}, 'dueno-app-${corridaApp}@ejemplo.invalid', 'DUENO')`);
    await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
  }

  it("el texto de privilegios.sql trae las tres piezas que se mutan (control del apoyo)", () => {
    expect(SQL_PRIVILEGIOS).toContain(EJECUTA_USAGE_SECUENCIAS);
    expect(SQL_PRIVILEGIOS).toContain(EJECUTA_SELECT_TABLAS);
    expect(SQL_PRIVILEGIOS).toMatch(GRANT_INSERT_SIMULACION);
    expect(SIMULACION_GUARDADA_INSERT).not.toContain("numero");
    expect(SIMULACION_GUARDADA_DE_LA_BASE).toEqual(["numero", "creadaEn"]);
    expect(Object.keys(VALORES).sort()).toEqual([...SIMULACION_GUARDADA_INSERT].sort());
  });

  it("con el archivo REAL: INSERT de producción con RETURNING numero y creadaEn, y SELECT de usuario, funcionan; UPDATE, DELETE, TRUNCATE y un INSERT que nombra numero o creadaEn dan 42501", async () => {
    await enRollback(async (tx) => {
      await comoApp(tx, SQL_PRIVILEGIOS);
      expect(await intentar(tx, "SELECT id FROM usuario LIMIT 1")).toBeNull();
      expect(await intentar(tx, INSERT_PRODUCCION)).toBeNull();
      const devuelto = await tx.$queryRawUnsafe<{ numero: bigint; creadaEn: Date }[]>(INSERT_PRODUCCION.replace(VALORES.id!, `'sim-app-${corridaApp}-b'`));
      expect(devuelto).toHaveLength(1);
      expect(typeof devuelto[0]!.numero).toBe("bigint");
      expect(devuelto[0]!.numero >= 1n).toBe(true);
      expect(devuelto[0]!.creadaEn).toBeInstanceOf(Date);

      expect(await intentar(tx, `UPDATE ${T} SET formato = 'simulacion-guardada-v2'`)).toBe("42501");
      expect(await intentar(tx, `DELETE FROM ${T}`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE ${T}`)).toBe("42501");
      const conNumero = INSERT_PRODUCCION.replace(`(${COLUMNAS_INSERT})`, `(${COLUMNAS_INSERT}, numero)`).replace(/\) RETURNING/, ", 999) RETURNING").replace(VALORES.id!, `'sim-app-${corridaApp}-c'`);
      expect(await intentar(tx, conNumero)).toBe("42501");
      const conCreadaEn = INSERT_PRODUCCION.replace(`(${COLUMNAS_INSERT})`, `(${COLUMNAS_INSERT}, "creadaEn")`).replace(/\) RETURNING/, ", now()) RETURNING").replace(VALORES.id!, `'sim-app-${corridaApp}-d'`);
      expect(await intentar(tx, conCreadaEn)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it.each([
    { nombre: "sin el USAGE de las secuencias", muta: (t: string) => t.replace(EJECUTA_USAGE_SECUENCIAS, "NULL;") },
    { nombre: "sin el GRANT INSERT por columna de simulacion_guardada", muta: (t: string) => t.replace(GRANT_INSERT_SIMULACION, "") },
    { nombre: "sin el SELECT de las tablas (usuario y el RETURNING)", muta: (t: string) => t.replace(EJECUTA_SELECT_TABLAS, "NULL;") },
  ])("control positivo por mutación, $nombre: el INSERT de producción como inv_app da 42501", async ({ muta }) => {
    const mutado = muta(SQL_PRIVILEGIOS);
    expect(mutado).not.toBe(SQL_PRIVILEGIOS);
    await enRollback(async (tx) => {
      await comoApp(tx, mutado);
      expect(await intentar(tx, INSERT_PRODUCCION)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });
});
