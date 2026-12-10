// E3b-12 (D-039 fase 2) · el SQL REAL de inv_respaldo contra PostgreSQL, en local: sql_rol_respaldo (scripts/crear-roles-prod.sh), leído del guion y corrido tal cual.
// El ALTER ROLE … WITH LOGIN PASSWORD de la entrada de psql NO se lee del guion: la constante LOGIN (más abajo) es una COPIA literal de esa sentencia. Que el guion
// la ponga en la entrada de psql lo cubre crear-roles.test.ts (bloque de inv_respaldo, l.312), no este archivo. Lo mismo que prueba el bloque de PostgreSQL real
// de roles-base.test.ts, pero con ROLLBACK.
//
// Base: SOLO *_test (la de PRUEBAS) y conexión de superusuario. Todo dentro de BEGIN … ROLLBACK (CREATE ROLE, ALTER ROLE, GRANT y REVOKE son transaccionales),
// así que no queda ni un rol, ni un permiso, ni una fila. Los roles son de TODO el clúster: cada caso compara pg_roles, pg_auth_members, pg_db_role_setting y la
// ACL de las bases (datacl) antes y después, y deben ser IDÉNTICOS. Los roles auxiliares (un otorgante, un miembro) se crean DENTRO de la transacción. Solo nombres ficticios.
// Modelo: roles-lectura-local.test.ts.
//
// Fila 5 del encargo (pg_dump como inv_respaldo da rc 0): NO se puede probar aquí, porque todo se deshace y el rol no existe fuera de la transacción para
// conectarse como él. Queda para el guion de la efímera de E3b-12 (E5).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { funcion, ruta008 } from "../unit/produccion/falsos";
import { precondicionPublic, type EstadoDePublic } from "./apoyo/precondicion-public";

const db = new PrismaClient();

class Deshacer extends Error {}
type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$ (el mismo apoyo de roles-lectura-local.test.ts). */
function sentencias(texto: string): string[] {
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
  const r = funcion(ruta008("scripts/crear-roles-prod.sh"), "sql_rol_respaldo", { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`sql_rol_respaldo: ${r.stderr}`);
  return r.stdout;
})();
const ESTADOS: readonly EstadoDePublic[] = ["base-nueva", "base-reiniciada"];
const CLAVE_FICTICIA = "clave-ficticia-de-prueba-del-respaldo-0123456789";
const LOGIN = `ALTER ROLE inv_respaldo WITH LOGIN PASSWORD '${CLAVE_FICTICIA}'`;
const ATRIBUTOS = "rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolinherit, rolconnlimit";
const MEMBRESIAS_DE_RESPALDO = `SELECT m.roleid::regrole::text AS rol, m.member::regrole::text AS miembro, m.admin_option AS admin, m.inherit_option AS inherit, m.set_option AS "set",
  g.rolsuper AS otorgante_superusuario
  FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.grantor
  WHERE m.member = $1::oid OR m.roleid = $1::oid ORDER BY 1, 2`;

async function correr(tx: Tx, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

/** Corre `sentencia` dentro de un SAVEPOINT y devuelve el SQLSTATE si falló (la transacción sigue viva), o null. */
async function intentar(tx: Tx, sentencia: string): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  try {
    await tx.$executeRawUnsafe(sentencia);
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
    return null;
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
    const meta = (e as { meta?: { code?: string } }).meta;
    return meta?.code ?? (e instanceof Error ? e.message : String(e));
  }
}

/** Corre `texto` y devuelve el mensaje del error que lo cortó (la transacción sigue viva), o null si no falló. */
async function mensajeDelCorte(tx: Tx, texto: string): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT corte");
  try {
    await correr(tx, texto);
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT corte");
    return null;
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT corte");
    return e instanceof Error ? e.message : String(e);
  }
}

const cuenta = async (tx: Tx, sql: string, ...valores: unknown[]): Promise<number> =>
  Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM (${sql}) q`, ...valores))[0]!.n);

// El rol se busca por nombre AL EJECUTAR: un texto SQL preparado y reutilizado guarda el OID de la primera vez (una constante de tipo regrole se enlaza temprano),
// y los roles de estas pruebas nacen y mueren en cada transacción. Se llama en cada uso, justo antes de la consulta; el OID no se guarda entre pasos.
async function oidDe(tx: Tx, rol: string): Promise<string> {
  const filas = await tx.$queryRawUnsafe<{ oid: string }[]>("SELECT oid::text AS oid FROM pg_roles WHERE rolname = $1", rol);
  if (filas.length !== 1) throw new Error(`oidDe: se esperaba exactamente 1 fila para «${rol}» y salieron ${filas.length}`);
  return filas[0]!.oid;
}

/** Lo que es de TODO el clúster y estos casos podrían tocar. */
async function instantanea(): Promise<string> {
  const roles = await db.$queryRawUnsafe<{ j: string }[]>("SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname");
  const miembros = await db.$queryRawUnsafe<{ j: string }[]>(
    "SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option, inherit_option, set_option)::text AS j FROM pg_auth_members ORDER BY 1",
  );
  const ajustes = await db.$queryRawUnsafe<{ j: string }[]>(
    "SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1",
  );
  const acl = await db.$queryRawUnsafe<{ j: string }[]>(
    "SELECT jsonb_build_array(d.datname, a.grantor::regrole::text, a.grantee::text, a.privilege_type, a.is_grantable)::text AS j FROM pg_database d, aclexplode(d.datacl) a ORDER BY 1",
  );
  return JSON.stringify([roles.map((r) => r.j), miembros.map((r) => r.j), ajustes.map((r) => r.j), acl.map((r) => r.j)]);
}

/** Corre `pasos` en UNA transacción que siempre se deshace y exige el clúster idéntico antes y después. */
async function enRollback(pasos: (tx: Tx) => Promise<void>): Promise<void> {
  const antes = await instantanea();
  try {
    await db.$transaction(
      async (tx) => {
        await pasos(tx as unknown as Tx);
        throw new Deshacer();
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  expect(await instantanea(), "pg_roles, pg_auth_members, pg_db_role_setting y datacl quedaron distintos").toBe(antes);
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

describe("inv_respaldo REAL (sql_rol_respaldo) en PostgreSQL, todo en ROLLBACK", () => {
  it("1 · atributos: sin ningún privilegio de rol, 2 conexiones, NOLOGIN hasta la clave y LOGIN después; sin parámetros propios", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      const antes = await tx.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${ATRIBUTOS} FROM pg_roles WHERE rolname = 'inv_respaldo'`);
      expect(antes).toEqual([{ rolcanlogin: false, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: true, rolconnlimit: 2 }]);
      await tx.$executeRawUnsafe(LOGIN);
      const despues = await tx.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${ATRIBUTOS} FROM pg_roles WHERE rolname = 'inv_respaldo'`);
      expect(despues).toEqual([{ rolcanlogin: true, rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: false, rolinherit: true, rolconnlimit: 2 }]);
      const clave = await tx.$queryRawUnsafe<{ con_clave: boolean }[]>("SELECT rolpassword IS NOT NULL AS con_clave FROM pg_authid WHERE rolname = 'inv_respaldo'");
      expect(clave).toEqual([{ con_clave: true }]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_db_role_setting WHERE setrole = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
    });
  });

  it("2 · membresía exacta (fila 6): una sola fila, pg_read_all_data, admin f, inherit t, set f, otorgada por un superusuario; ninguna con él como rol", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      const filas = await tx.$queryRawUnsafe<Record<string, unknown>[]>(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"));
      expect(filas).toEqual([{ rol: "pg_read_all_data", miembro: "inv_respaldo", admin: false, inherit: true, set: false, otorgante_superusuario: true }]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
    });
  });

  it("3 · CONNECT: una sola entrada en la ACL de la base, CONNECT sin opción de re-conceder, otorgada por el dueño de la base", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      const acl = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
        `SELECT a.privilege_type AS privilegio, a.is_grantable AS grantable, a.grantor = d.datdba AS otorga_el_dueno
         FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = $1::oid`,
        await oidDe(tx, "inv_respaldo"),
      );
      expect(acl).toEqual([{ privilegio: "CONNECT", grantable: false, otorga_el_dueno: true }]);
    });
  });

  it.each(ESTADOS)("4 · lectura: un SELECT sin ningún GRANT pasa sobre una tabla ficticia creada ANTES de la entrada y sobre otra creada DESPUÉS (y un rol ficticio sin la membresía recibe 42501 en ese mismo SELECT); LOCK ACCESS SHARE pasa y ROW EXCLUSIVE da 42501; con la sesión de inv_respaldo (SET SESSION AUTHORIZATION), SET ROLE pg_read_all_data da 42501, y con WITH SET TRUE pasa (control positivo) · PUBLIC: %s", async (estado) => {
    await enRollback(async (tx) => {
      // La tabla anterior existe ANTES de correr la entrada: así «pasa» no depende de que se haya creado después.
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_lectura_ficticia (id int)");
      await correr(tx, SQL_ROL);
      await precondicionPublic(tx, estado);
      // Control negativo: sin la membresía, el mismo SELECT da 42501; el «pasa» de inv_respaldo se debe a pg_read_all_data.
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_sin_membresia NOLOGIN");
      // precondicionPublic quita el USAGE de PUBLIC sobre public: sin este GRANT el 42501 podría venir del esquema y no de la tabla.
      await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_t_sin_membresia");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_t_sin_membresia");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_ficticia"), "control negativo: sin la membresía, con USAGE sobre el esquema, el 42501 viene de la tabla").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_ficticia")).toBeNull();
      expect(await intentar(tx, "LOCK TABLE public.rr_lectura_ficticia IN ACCESS SHARE MODE")).toBeNull();
      expect(await intentar(tx, "LOCK TABLE public.rr_lectura_ficticia IN ROW EXCLUSIVE MODE")).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      // SET ROLE se decide por el usuario de la SESIÓN; con la de superusuario pasaría siempre.
      // SET SESSION AUTHORIZATION solo lo puede usar un superusuario autenticado, y RESET lo puede correr cualquiera.
      const setRoleComoRespaldo = async (): Promise<string | null> => {
        await tx.$executeRawUnsafe("RESET ROLE");
        await tx.$executeRawUnsafe("SET LOCAL SESSION AUTHORIZATION inv_respaldo");
        const resultado = await intentar(tx, "SET ROLE pg_read_all_data");
        await tx.$executeRawUnsafe("RESET SESSION AUTHORIZATION");
        return resultado;
      };
      expect(await setRoleComoRespaldo(), "sin la opción SET en la membresía, SET ROLE pg_read_all_data da 42501").toBe("42501");
      await tx.$executeRawUnsafe("SAVEPOINT control_set");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo WITH SET TRUE");
      expect(await setRoleComoRespaldo(), "control positivo: con WITH SET TRUE la misma secuencia pasa").toBeNull();
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT control_set");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT control_set");
      // Una tabla creada después de la membresía también se lee (el permiso se evalúa en el acceso, no al crear), y el rol sin membresía sigue sin leerla.
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_lectura_posterior (id int)");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_posterior")).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_t_sin_membresia");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_posterior"), "control negativo: tabla posterior, sin la membresía y con USAGE sobre el esquema, el 42501 viene de la tabla").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it.each(ESTADOS)("5 · escrituras: cada una da 42501 como inv_respaldo y el mismo SQL como superusuario funciona (control positivo) · PUBLIC: %s", async (estado) => {
    const escrituras = [
      "INSERT INTO public.rr_escritura_ficticia (id) SELECT 1 WHERE false",
      "UPDATE public.rr_escritura_ficticia SET id = id WHERE false",
      "DELETE FROM public.rr_escritura_ficticia WHERE false",
      "TRUNCATE public.rr_escritura_ficticia",
      "CREATE TABLE public.rr_intruso_ficticio (id int)",
      "CREATE SCHEMA rr_intruso_ficticio",
      "ALTER TABLE public.rr_escritura_ficticia DISABLE TRIGGER ALL",
    ];
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await precondicionPublic(tx, estado);
      const crea = await tx.$queryRawUnsafe<{ crea: boolean }[]>("SELECT has_schema_privilege('inv_respaldo', 'public', 'CREATE') AS crea");
      expect(crea, "precondición: inv_respaldo no debe poder crear en public (si no, el CREATE TABLE no probaría nada)").toEqual([{ crea: false }]);
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_escritura_ficticia (id int)");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      for (const sql of escrituras) expect(await intentar(tx, sql), sql).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      for (const sql of escrituras) expect(await intentar(tx, sql), `control positivo como superusuario: ${sql}`).toBeNull();
    });
  });

  it("6 · dos corridas: la segunda no cambia roles, membresías ni la ACL de la base", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe(LOGIN);
      const foto = async () => ({
        rol: await tx.$queryRawUnsafe("SELECT to_jsonb(r)::text AS j FROM pg_roles r WHERE rolname = 'inv_respaldo'"),
        miembros: await tx.$queryRawUnsafe(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo")),
        acl: await tx.$queryRawUnsafe(
          "SELECT a.grantor::regrole::text AS otorgante, a.privilege_type, a.is_grantable FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = $1::oid",
          await oidDe(tx, "inv_respaldo"),
        ),
      });
      const primera = await foto();
      expect(primera.miembros, "control positivo: la primera foto trae la fila exacta de la membresía").toEqual([
        { rol: "pg_read_all_data", miembro: "inv_respaldo", admin: false, inherit: true, set: false, otorgante_superusuario: true },
      ]);
      await correr(tx, SQL_ROL);
      expect(await foto()).toEqual(primera);
    });
  });

  it("7 · repara las membresías de más, en los dos sentidos: queda la fila única y las membresías ajenas de los roles ficticios no se tocan", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      for (const r of ["inv_t_rol_x", "inv_t_otro", "inv_t_miembro"]) await tx.$executeRawUnsafe(`CREATE ROLE ${r} NOLOGIN`);
      await tx.$executeRawUnsafe("GRANT pg_write_all_data TO inv_respaldo");
      await tx.$executeRawUnsafe("GRANT inv_t_rol_x TO inv_respaldo");
      await tx.$executeRawUnsafe("GRANT inv_respaldo TO inv_t_miembro WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT inv_t_otro TO inv_t_miembro");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo WITH SET TRUE");
      expect(await cuenta(tx, MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toBe(4);
      // Control positivo, el MISMO texto que después de la reparación: inv_t_miembro es miembro de inv_respaldo, así que antes da 1.
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo")), "control positivo: antes de la reparación inv_respaldo tiene un miembro").toBe(1);

      await correr(tx, SQL_ROL);
      const filas = await tx.$queryRawUnsafe<Record<string, unknown>[]>(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"));
      expect(filas).toEqual([{ rol: "pg_read_all_data", miembro: "inv_respaldo", admin: false, inherit: true, set: false, otorgante_superusuario: true }]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
      // Lo de los roles ficticios sobre otros roles no es de inv_respaldo: sigue.
      expect(
        await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE member = $1::oid AND roleid = $2::oid", await oidDe(tx, "inv_t_miembro"), await oidDe(tx, "inv_t_otro")),
      ).toBe(1);
    });
  });

  it("8 · dos otorgantes: una concesión dada por otro rol (con ADMIN OPTION) deja 2 filas antes de la entrada y 1 después", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_otorgante NOLOGIN");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_t_otorgante WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo GRANTED BY inv_t_otorgante");
      const SQL_CONCESIONES = "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid AND member = $2::oid";
      expect(await cuenta(tx, SQL_CONCESIONES, await oidDe(tx, "pg_read_all_data"), await oidDe(tx, "inv_respaldo"))).toBe(2);
      await correr(tx, SQL_ROL);
      expect(await cuenta(tx, SQL_CONCESIONES, await oidDe(tx, "pg_read_all_data"), await oidDe(tx, "inv_respaldo"))).toBe(1);
      expect(await cuenta(tx, MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toBe(1);
    });
  });

  it("9 · sin la reparación (el texto sin el bucle FOR … LOOP … END LOOP) la entrada corta con el mensaje de la membresía", async () => {
    const sinBucle = SQL_ROL.replace(/\bFOR\s+\w+\s+IN\b[\s\S]*?END LOOP;/, "NULL;");
    expect(sinBucle).not.toBe(SQL_ROL);
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("GRANT pg_write_all_data TO inv_respaldo");
      const mensaje = await mensajeDelCorte(tx, sinBucle);
      expect(mensaje, "el texto mutado debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo: la membresía/);
    });
  });

  it("10 · RLS: con row_security = off el SELECT de inv_respaldo sobre una tabla con RLS y sin políticas da 42501; con row_security = on devuelve 0 filas sin error", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_rls_ficticia (id int)");
      await tx.$executeRawUnsafe("INSERT INTO public.rr_rls_ficticia (id) VALUES (1)");
      await tx.$executeRawUnsafe("ALTER TABLE public.rr_rls_ficticia ENABLE ROW LEVEL SECURITY");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      await tx.$executeRawUnsafe("SET LOCAL row_security = off");
      expect(await intentar(tx, "SELECT id FROM public.rr_rls_ficticia")).toBe("42501");
      await tx.$executeRawUnsafe("SET LOCAL row_security = on");
      const filas = await tx.$queryRawUnsafe<{ id: number }[]>("SELECT id FROM public.rr_rls_ficticia");
      expect(filas).toEqual([]);
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  // Caso 12 del diseño, con la decisión de Fábrica: el REVOKE de CREATE y TEMPORARY salió; la entrada ya no lo quita, CORTA con el mensaje de CONNECT.
  it("12 · CONNECT de más: un GRANT CREATE ON DATABASE a inv_respaldo hace que la entrada corte con el mensaje de CONNECT", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO inv_respaldo', current_database()); END $$");
      const mensaje = await mensajeDelCorte(tx, SQL_ROL);
      expect(mensaje, "la entrada debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo[^\n]*CONNECT/);
    });
  });

  // BAJO-6 de A9: el tercer término de la comprobación de CONNECT es «NOT a.is_grantable». Un CONNECT con GRANT OPTION también corta la entrada con el mensaje de CONNECT.
  it("12b · CONNECT con GRANT OPTION: un GRANT CONNECT ON DATABASE … TO inv_respaldo WITH GRANT OPTION hace que la entrada corte con el mensaje de CONNECT", async () => {
    await enRollback(async (tx) => {
      await correr(tx, SQL_ROL);
      await tx.$executeRawUnsafe("DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_respaldo WITH GRANT OPTION', current_database()); END $$");
      const mensaje = await mensajeDelCorte(tx, SQL_ROL);
      expect(mensaje, "la entrada debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo[^\n]*CONNECT/);
    });
  });
});
