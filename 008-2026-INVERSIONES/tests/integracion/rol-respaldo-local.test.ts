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
// M2 de E3b (orch-change-feature): inv_respaldo ya NO es miembro de pg_read_all_data: lee por GRANT explícitos (USAGE de public, SELECT de todas las tablas y secuencias
// de public, y ALTER DEFAULT PRIVILEGES de inv_dueno para lo que se cree después) y nunca lee pg_authid.
//
// «MISMOS CONTEOS» (criterio del cambio): el pg_dump -Fc de inv_respaldo con los GRANT debe dar rc 0 y lo MISMO que con la membresía de hoy, en dos medidas:
//   (1) filas por tabla, y
//   (2) las entradas del TOC de `pg_restore -l` SIN ACL ni DEFAULT ACL (las ACL cambian por construcción: ahora el rol tiene permisos propios).
// Aquí se prueba el PROXY de esas dos medidas, dentro de la transacción: el conjunto A de relaciones r/p/S de public que un rol de control con la membresía de hoy
// puede leer (has_table_privilege) es IGUAL al conjunto B de las que lee inv_respaldo con los GRANT; y como inv_respaldo, por cada tabla, LOCK … ACCESS SHARE (lo que
// hace pg_dump) y SELECT count(*) dan lo mismo que como superusuario, y por cada secuencia SELECT last_value, is_called. El pg_dump real (rc 0) y el TOC no se pueden
// probar aquí, porque todo se deshace y el rol no existe fuera de la transacción para conectarse como él: quedan para el guion de la efímera de E3b-12 (E5).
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

/** inv_dueno existe en producción (lo crea crear-roles-prod.sql) y el ALTER DEFAULT PRIVILEGES … FOR ROLE inv_dueno lo exige; en el clúster local no, y se crea DENTRO de la transacción. */
async function asegurarDueno(tx: Tx): Promise<void> {
  if ((await cuenta(tx, "SELECT 1 FROM pg_roles WHERE rolname = 'inv_dueno'")) === 0) await tx.$executeRawUnsafe("CREATE ROLE inv_dueno NOLOGIN");
}

/** La entrada de roles tal cual (con inv_dueno ya presente). */
async function aplicarRol(tx: Tx): Promise<void> {
  await asegurarDueno(tx);
  await correr(tx, SQL_ROL);
}

/** Deja a inv_dueno crear tablas en public (como el migrador) para probar los privilegios por defecto; luego se vuelve con RESET ROLE. */
async function comoDueno(tx: Tx, sentencias: string[]): Promise<void> {
  await tx.$executeRawUnsafe("GRANT USAGE, CREATE ON SCHEMA public TO inv_dueno");
  await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
  try {
    for (const sentencia of sentencias) await tx.$executeRawUnsafe(sentencia);
  } finally {
    await tx.$executeRawUnsafe("RESET ROLE");
  }
}

/** Aplica `desvio` (como superusuario) y vuelve a correr la entrada: devuelve el mensaje con que corta, o null. Todo dentro de un SAVEPOINT que se deshace. */
async function cortaConDesvio(tx: Tx, desvio: string): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT desvio");
  try {
    await tx.$executeRawUnsafe(desvio);
    return await mensajeDelCorte(tx, SQL_ROL);
  } finally {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT desvio");
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT desvio");
  }
}

/** El «literal de control»: la membresía de hoy (E3b-12), tal cual la daba el guion, en un rol ficticio. Sirve para medir qué leía el rol con la membresía. */
const SQL_CONTROL_MEMBRESIA = [
  "CREATE ROLE inv_t_control NOLOGIN INHERIT",
  "GRANT pg_read_all_data TO inv_t_control WITH INHERIT TRUE",
  "GRANT pg_read_all_data TO inv_t_control WITH SET FALSE",
];
// Las relaciones (tabla, partición, secuencia) de public que `$1` (OID del rol) puede leer. El OID va por parámetro y el esquema por nombre, no por regnamespace.
const LEIBLES_DE = `SELECT quote_ident(c.relname) || ':' || c.relkind::text AS rel FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S') AND has_table_privilege($1::oid, c.oid, 'SELECT') ORDER BY 1`;
const RELACIONES_DE_PUBLIC = `SELECT quote_ident(c.relname) || ':' || c.relkind::text AS rel FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S') ORDER BY 1`;
/** Lo que inv_respaldo tiene en cada relación r/p/S de public, por privilegio (para comparar fotos y para el caso de permisos exactos). */
const PERMISOS_DE_RELACIONES = `SELECT quote_ident(c.relname) AS rel, c.relkind::text AS tipo, a.privilege_type AS privilegio, a.is_grantable AS grantable
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S') AND a.grantee = $1::oid ORDER BY 1, 3`;
const PERMISOS_DE_ESQUEMA = `SELECT a.privilege_type AS privilegio, a.is_grantable AS grantable FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = $1::oid ORDER BY 1`;
const PERMISOS_POR_DEFECTO = `SELECT d.defaclrole::regrole::text AS dueno, n.nspname AS esquema, d.defaclobjtype::text AS tipo, a.privilege_type AS privilegio, a.is_grantable AS grantable
  FROM pg_default_acl d JOIN pg_namespace n ON n.oid = d.defaclnamespace, aclexplode(d.defaclacl) a WHERE a.grantee = $1::oid ORDER BY 1, 2, d.defaclobjtype::text COLLATE "C", 4`;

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
      await aplicarRol(tx);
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

  it("2 · sin membresía (M2): ninguna fila de pg_auth_members con inv_respaldo como miembro ni como rol, y pg_has_role de pg_read_all_data dice que no", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      expect(await tx.$queryRawUnsafe(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toEqual([]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE member = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
      const tiene = await tx.$queryRawUnsafe<{ hereda: boolean }[]>("SELECT pg_has_role($1::oid, 'pg_read_all_data', 'USAGE') AS hereda", await oidDe(tx, "inv_respaldo"));
      expect(tiene).toEqual([{ hereda: false }]);
      // Control positivo, el MISMO texto: el rol de control con la membresía de hoy SÍ hereda.
      for (const sentencia of SQL_CONTROL_MEMBRESIA) await tx.$executeRawUnsafe(sentencia);
      const control = await tx.$queryRawUnsafe<{ hereda: boolean }[]>("SELECT pg_has_role($1::oid, 'pg_read_all_data', 'USAGE') AS hereda", await oidDe(tx, "inv_t_control"));
      expect(control, "control positivo: con la membresía de hoy, pg_has_role da true").toEqual([{ hereda: true }]);
    });
  });

  it("2b · permisos exactos: SELECT (sin GRANT OPTION) en CADA tabla y secuencia de public, USAGE (solo) en el esquema, y 2 privilegios por defecto de inv_dueno en public (r SELECT y S SELECT)", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_exacta_ficticia (id serial)");
      await aplicarRol(tx);
      const oid = await oidDe(tx, "inv_respaldo");
      const todas = await tx.$queryRawUnsafe<{ rel: string }[]>(RELACIONES_DE_PUBLIC);
      expect(todas.length, "precondición: hay relaciones en public").toBeGreaterThan(1);
      const permisos = await tx.$queryRawUnsafe<{ rel: string; tipo: string; privilegio: string; grantable: boolean }[]>(PERMISOS_DE_RELACIONES, oid);
      expect(permisos.map((f) => `${f.rel}:${f.tipo}`).sort()).toEqual(todas.map((f) => f.rel).sort());
      for (const f of permisos) expect([f.privilegio, f.grantable], `${f.rel}: solo SELECT, sin GRANT OPTION`).toEqual(["SELECT", false]);
      expect(await tx.$queryRawUnsafe(PERMISOS_DE_ESQUEMA, oid)).toEqual([{ privilegio: "USAGE", grantable: false }]);
      expect(await tx.$queryRawUnsafe(PERMISOS_POR_DEFECTO, oid)).toEqual([
        { dueno: "inv_dueno", esquema: "public", tipo: "S", privilegio: "SELECT", grantable: false },
        { dueno: "inv_dueno", esquema: "public", tipo: "r", privilegio: "SELECT", grantable: false },
      ]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_attribute t, aclexplode(t.attacl) a WHERE a.grantee = $1::oid", oid), "ningún permiso de columna").toBe(0);
      expect(await cuenta(tx, "SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE a.grantee = $1::oid", oid), "ningún permiso de función").toBe(0);
    });
  });

  it("3 · CONNECT: una sola entrada en la ACL de la base, CONNECT sin opción de re-conceder, otorgada por el dueño de la base", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      const acl = await tx.$queryRawUnsafe<Record<string, unknown>[]>(
        `SELECT a.privilege_type AS privilegio, a.is_grantable AS grantable, a.grantor = d.datdba AS otorga_el_dueno
         FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = $1::oid`,
        await oidDe(tx, "inv_respaldo"),
      );
      expect(acl).toEqual([{ privilegio: "CONNECT", grantable: false, otorga_el_dueno: true }]);
    });
  });

  it.each(ESTADOS)("4 · lectura por GRANT: un SELECT pasa sobre una tabla creada ANTES de la entrada y sobre la que cree inv_dueno DESPUÉS (privilegios por defecto), pero NO sobre una creada después por otro rol; un rol ficticio sin los GRANT recibe 42501; LOCK ACCESS SHARE pasa y ROW EXCLUSIVE da 42501; SET ROLE pg_read_all_data da 42501 (y con WITH SET TRUE pasa: control positivo) · PUBLIC: %s", async (estado) => {
    await enRollback(async (tx) => {
      // La tabla anterior existe ANTES de correr la entrada: así «pasa» no depende de que se haya creado después.
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_lectura_ficticia (id int)");
      await aplicarRol(tx);
      await precondicionPublic(tx, estado);
      // Control negativo: un rol sin los GRANT recibe 42501 en ese mismo SELECT; el «pasa» de inv_respaldo se debe a sus GRANT.
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_sin_grants NOLOGIN");
      // precondicionPublic quita el USAGE de PUBLIC sobre public: sin este GRANT el 42501 podría venir del esquema y no de la tabla.
      await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_t_sin_grants");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_t_sin_grants");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_ficticia"), "control negativo: sin los GRANT, con USAGE sobre el esquema, el 42501 viene de la tabla").toBe("42501");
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
      expect(await setRoleComoRespaldo(), "sin membresía, SET ROLE pg_read_all_data da 42501").toBe("42501");
      await tx.$executeRawUnsafe("SAVEPOINT control_set");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo WITH SET TRUE");
      expect(await setRoleComoRespaldo(), "control positivo: con WITH SET TRUE la misma secuencia pasa").toBeNull();
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT control_set");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT control_set");
      // Una tabla (con su secuencia) que cree inv_dueno DESPUÉS de la entrada se lee por los privilegios por defecto; una que cree otro rol, no.
      await comoDueno(tx, ["CREATE TABLE public.rr_lectura_del_dueno (id serial, x int)", "INSERT INTO public.rr_lectura_del_dueno (x) VALUES (1)"]);
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_lectura_de_otro_rol (id int)");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_del_dueno")).toBeNull();
      expect(await intentar(tx, "SELECT last_value, is_called FROM public.rr_lectura_del_dueno_id_seq"), "la secuencia que crea el dueño también se lee").toBeNull();
      expect(await intentar(tx, "SELECT nextval('public.rr_lectura_del_dueno_id_seq')"), "leer la secuencia no es poder avanzarla").toBe("42501");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_de_otro_rol"), "una tabla de otro rol, creada después, no se lee hasta que la entrada la vuelva a dar").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_t_sin_grants");
      expect(await intentar(tx, "SELECT count(*) FROM public.rr_lectura_del_dueno"), "control negativo: tabla posterior, sin los GRANT, el 42501 viene de la tabla").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it.each(ESTADOS)("5 · escrituras (con el SELECT de todas las relaciones): cada una da 42501 como inv_respaldo y el mismo SQL como superusuario funciona (control positivo) · PUBLIC: %s", async (estado) => {
    const escrituras = [
      "INSERT INTO public.rr_escritura_ficticia (id) SELECT 1 WHERE false",
      "UPDATE public.rr_escritura_ficticia SET id = id WHERE false",
      "DELETE FROM public.rr_escritura_ficticia WHERE false",
      "TRUNCATE public.rr_escritura_ficticia",
      "CREATE TABLE public.rr_intruso_ficticio (id int)",
      "CREATE SCHEMA rr_intruso_ficticio",
      "ALTER TABLE public.rr_escritura_ficticia DISABLE TRIGGER ALL",
      "SELECT nextval('public.rr_secuencia_ficticia')",
      "SELECT setval('public.rr_secuencia_ficticia', 5)",
    ];
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      await precondicionPublic(tx, estado);
      const crea = await tx.$queryRawUnsafe<{ crea: boolean }[]>("SELECT has_schema_privilege('inv_respaldo', 'public', 'CREATE') AS crea");
      expect(crea, "precondición: inv_respaldo no debe poder crear en public (si no, el CREATE TABLE no probaría nada)").toEqual([{ crea: false }]);
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_escritura_ficticia (id int)");
      await tx.$executeRawUnsafe("CREATE SEQUENCE public.rr_secuencia_ficticia");
      await tx.$executeRawUnsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_respaldo");
      await tx.$executeRawUnsafe("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO inv_respaldo");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      for (const sql of escrituras) expect(await intentar(tx, sql), sql).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      for (const sql of escrituras) expect(await intentar(tx, sql), `control positivo como superusuario: ${sql}`).toBeNull();
    });
  });

  it("6 · dos corridas: la segunda no cambia roles, membresías, la ACL de la base, los permisos de las relaciones, del esquema ni los privilegios por defecto", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      await tx.$executeRawUnsafe(LOGIN);
      const foto = async () => ({
        rol: await tx.$queryRawUnsafe("SELECT to_jsonb(r)::text AS j FROM pg_roles r WHERE rolname = 'inv_respaldo'"),
        miembros: await tx.$queryRawUnsafe(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo")),
        acl: await tx.$queryRawUnsafe(
          "SELECT a.grantor::regrole::text AS otorgante, a.privilege_type, a.is_grantable FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = $1::oid",
          await oidDe(tx, "inv_respaldo"),
        ),
        relaciones: await tx.$queryRawUnsafe(PERMISOS_DE_RELACIONES, await oidDe(tx, "inv_respaldo")),
        esquema: await tx.$queryRawUnsafe(PERMISOS_DE_ESQUEMA, await oidDe(tx, "inv_respaldo")),
        porDefecto: await tx.$queryRawUnsafe(PERMISOS_POR_DEFECTO, await oidDe(tx, "inv_respaldo")),
      });
      const primera = await foto();
      expect(primera.miembros).toEqual([]);
      expect(primera.relaciones as unknown[], "control positivo: la primera foto trae los SELECT de las relaciones").not.toHaveLength(0);
      expect(primera.porDefecto as unknown[], "control positivo: la primera foto trae los 2 privilegios por defecto").toHaveLength(2);
      await aplicarRol(tx);
      expect(await foto()).toEqual(primera);
    });
  });

  it("7 · quita TODAS las membresías, en los dos sentidos, y no vuelve a dar ninguna: después, 0 filas; las membresías ajenas de los roles ficticios no se tocan", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      for (const r of ["inv_t_rol_x", "inv_t_otro", "inv_t_miembro"]) await tx.$executeRawUnsafe(`CREATE ROLE ${r} NOLOGIN`);
      await tx.$executeRawUnsafe("GRANT pg_write_all_data TO inv_respaldo");
      await tx.$executeRawUnsafe("GRANT inv_t_rol_x TO inv_respaldo");
      await tx.$executeRawUnsafe("GRANT inv_respaldo TO inv_t_miembro WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT inv_t_otro TO inv_t_miembro");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo WITH SET TRUE");
      expect(await cuenta(tx, MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toBe(4);
      // Control positivo, el MISMO texto que después de la reparación: inv_t_miembro es miembro de inv_respaldo, así que antes da 1.
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo")), "control positivo: antes de la reparación inv_respaldo tiene un miembro").toBe(1);

      await aplicarRol(tx);
      expect(await tx.$queryRawUnsafe(MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toEqual([]);
      expect(await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid", await oidDe(tx, "inv_respaldo"))).toBe(0);
      // Lo de los roles ficticios sobre otros roles no es de inv_respaldo: sigue.
      expect(
        await cuenta(tx, "SELECT 1 FROM pg_auth_members WHERE member = $1::oid AND roleid = $2::oid", await oidDe(tx, "inv_t_miembro"), await oidDe(tx, "inv_t_otro")),
      ).toBe(1);
    });
  });

  it("8 · dos otorgantes: una concesión dada por otro rol (con ADMIN OPTION) deja 2 filas antes de la entrada y 0 después", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_otorgante NOLOGIN");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_t_otorgante WITH ADMIN OPTION");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo GRANTED BY inv_t_otorgante");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo");
      const SQL_CONCESIONES = "SELECT 1 FROM pg_auth_members WHERE roleid = $1::oid AND member = $2::oid";
      expect(await cuenta(tx, SQL_CONCESIONES, await oidDe(tx, "pg_read_all_data"), await oidDe(tx, "inv_respaldo"))).toBe(2);
      await aplicarRol(tx);
      expect(await cuenta(tx, SQL_CONCESIONES, await oidDe(tx, "pg_read_all_data"), await oidDe(tx, "inv_respaldo"))).toBe(0);
      expect(await cuenta(tx, MEMBRESIAS_DE_RESPALDO, await oidDe(tx, "inv_respaldo"))).toBe(0);
    });
  });

  it("9 · sin la reparación (el texto sin el bucle FOR … LOOP … END LOOP) la entrada corta con el mensaje de la membresía", async () => {
    const sinBucle = SQL_ROL.replace(/\bFOR\s+\w+\s+IN\b[\s\S]*?END LOOP;/, "NULL;");
    expect(sinBucle).not.toBe(SQL_ROL);
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      await tx.$executeRawUnsafe("GRANT pg_write_all_data TO inv_respaldo");
      const mensaje = await mensajeDelCorte(tx, sinBucle);
      expect(mensaje, "el texto mutado debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo: la membresía/);
    });
  });

  it("10 · RLS: con row_security = off el SELECT de inv_respaldo sobre una tabla con RLS y sin políticas da 42501; con row_security = on devuelve 0 filas sin error", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_rls_ficticia (id int)");
      await tx.$executeRawUnsafe("INSERT INTO public.rr_rls_ficticia (id) VALUES (1)");
      await tx.$executeRawUnsafe("ALTER TABLE public.rr_rls_ficticia ENABLE ROW LEVEL SECURITY");
      await aplicarRol(tx);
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
      await aplicarRol(tx);
      await tx.$executeRawUnsafe("DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO inv_respaldo', current_database()); END $$");
      const mensaje = await mensajeDelCorte(tx, SQL_ROL);
      expect(mensaje, "la entrada debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo[^\n]*CONNECT/);
    });
  });

  // BAJO-6 de A9: el tercer término de la comprobación de CONNECT es «NOT a.is_grantable». Un CONNECT con GRANT OPTION también corta la entrada con el mensaje de CONNECT.
  it("12b · CONNECT con GRANT OPTION: un GRANT CONNECT ON DATABASE … TO inv_respaldo WITH GRANT OPTION hace que la entrada corte con el mensaje de CONNECT", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      await tx.$executeRawUnsafe("DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_respaldo WITH GRANT OPTION', current_database()); END $$");
      const mensaje = await mensajeDelCorte(tx, SQL_ROL);
      expect(mensaje, "la entrada debía cortar").not.toBeNull();
      expect(mensaje).toMatch(/inv_respaldo[^\n]*CONNECT/);
    });
  });

  it("11 · «mismos conteos» (proxy): las relaciones que lee con los GRANT son EXACTAMENTE las que leía con la membresía de hoy, y por cada una LOCK ACCESS SHARE, count(*) y last_value dan lo mismo que como superusuario", async () => {
    await enRollback(async (tx) => {
      // Relaciones de todos los tipos y con filas: tabla, tabla con secuencia propia, partición, secuencia suelta, y una del dueño creada ANTES de la entrada.
      for (const sentencia of [
        "CREATE TABLE public.rr_conteo_a (id int, nota text)",
        "INSERT INTO public.rr_conteo_a SELECT g, 'x' FROM generate_series(1, 3) g",
        "CREATE TABLE public.rr_conteo_b (id serial, nota text)",
        "INSERT INTO public.rr_conteo_b (nota) VALUES ('a'), ('b')",
        "CREATE TABLE public.rr_conteo_particionada (id int) PARTITION BY RANGE (id)",
        "CREATE TABLE public.rr_conteo_particion_1 PARTITION OF public.rr_conteo_particionada FOR VALUES FROM (0) TO (100)",
        "INSERT INTO public.rr_conteo_particionada (id) VALUES (1), (2), (3), (4)",
        "CREATE SEQUENCE public.rr_conteo_secuencia",
        "SELECT setval('public.rr_conteo_secuencia', 7)",
        "CREATE TABLE public.rr_conteo_vacia (id int)",
      ])
        await tx.$executeRawUnsafe(sentencia);
      await asegurarDueno(tx);
      await comoDueno(tx, ["CREATE TABLE public.rr_conteo_del_dueno_antes (id serial, x int)", "INSERT INTO public.rr_conteo_del_dueno_antes (x) VALUES (1), (2)"]);
      await aplicarRol(tx);
      // Y una del dueño DESPUÉS de la entrada: la cubren los privilegios por defecto.
      await comoDueno(tx, ["CREATE TABLE public.rr_conteo_del_dueno_despues (id serial, x int)", "INSERT INTO public.rr_conteo_del_dueno_despues (x) VALUES (1), (2), (3)"]);
      // El rol de control, con la membresía de hoy, como estaba antes de M2.
      for (const sentencia of SQL_CONTROL_MEMBRESIA) await tx.$executeRawUnsafe(sentencia);

      // (A) con la membresía de hoy y (B) con los GRANT: el mismo conjunto, y no vacío (precondición).
      const todas = (await tx.$queryRawUnsafe<{ rel: string }[]>(RELACIONES_DE_PUBLIC)).map((f) => f.rel);
      const conjuntoA = (await tx.$queryRawUnsafe<{ rel: string }[]>(LEIBLES_DE, await oidDe(tx, "inv_t_control"))).map((f) => f.rel);
      const conjuntoB = (await tx.$queryRawUnsafe<{ rel: string }[]>(LEIBLES_DE, await oidDe(tx, "inv_respaldo"))).map((f) => f.rel);
      // Que B salga de los GRANT y no de una membresía: sin esto, con la membresía de hoy A y B serían trivialmente iguales.
      const hereda = await tx.$queryRawUnsafe<{ hereda: boolean }[]>("SELECT pg_has_role($1::oid, 'pg_read_all_data', 'USAGE') AS hereda", await oidDe(tx, "inv_respaldo"));
      expect(hereda, "inv_respaldo no hereda pg_read_all_data: lo que lee viene de sus GRANT").toEqual([{ hereda: false }]);
      expect(todas.length, "precondición: hay relaciones en public").toBeGreaterThan(10);
      for (const nombre of ["rr_conteo_a:r", "rr_conteo_b:r", "rr_conteo_b_id_seq:S", "rr_conteo_particionada:p", "rr_conteo_particion_1:r", "rr_conteo_secuencia:S", "rr_conteo_del_dueno_antes:r", "rr_conteo_del_dueno_despues:r", "rr_conteo_del_dueno_despues_id_seq:S"]) {
        expect(conjuntoA, `control: con la membresía se lee ${nombre}`).toContain(nombre);
      }
      expect(conjuntoA, "con la membresía de hoy se leen todas las relaciones de public").toEqual(todas);
      expect(conjuntoB, "con los GRANT se leen las mismas").toEqual(conjuntoA);

      // Lo que dice el superusuario de cada relación.
      const relaciones = await tx.$queryRawUnsafe<{ nombre: string; tipo: string }[]>(
        `SELECT quote_ident(n.nspname) || '.' || quote_ident(c.relname) AS nombre, c.relkind::text AS tipo FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S') ORDER BY 1`,
      );
      const medir = async (r: { nombre: string; tipo: string }): Promise<string> => {
        if (r.tipo === "S") return JSON.stringify(await tx.$queryRawUnsafe(`SELECT last_value::text AS ultimo, is_called AS llamada FROM ${r.nombre}`));
        return String((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${r.nombre}`))[0]!.n);
      };
      const comoSuper = new Map<string, string>();
      for (const r of relaciones) comoSuper.set(r.nombre, await medir(r));
      expect(comoSuper.get("public.rr_conteo_particionada"), "precondición: la partición aporta filas a la tabla padre").toBe("4");
      expect(comoSuper.get("public.rr_conteo_secuencia")).toBe('[{"ultimo":"7","llamada":true}]');

      // Control negativo del mismo recorrido: un rol sin los GRANT recibe 42501 en el primer LOCK, así que «sin fallos» de abajo no es vacío.
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_sin_grants NOLOGIN");
      await tx.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_t_sin_grants");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_t_sin_grants");
      expect(await intentar(tx, "LOCK TABLE public.rr_conteo_a IN ACCESS SHARE MODE"), "control negativo: sin los GRANT").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");

      // Como inv_respaldo: lo que hace pg_dump (LOCK ACCESS SHARE de cada tabla y lectura de cada tabla y secuencia).
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      const fallos: string[] = [];
      const diferencias: string[] = [];
      for (const r of relaciones) {
        if (r.tipo !== "S") {
          const lock = await intentar(tx, `LOCK TABLE ${r.nombre} IN ACCESS SHARE MODE`);
          if (lock !== null) fallos.push(`LOCK ${r.nombre}: ${lock}`);
        }
        let valor: string;
        try {
          await tx.$executeRawUnsafe("SAVEPOINT medir");
          valor = await medir(r);
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT medir");
        } catch (e) {
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT medir");
          fallos.push(`lectura ${r.nombre}: ${(e as { meta?: { code?: string } }).meta?.code ?? String(e)}`);
          continue;
        }
        if (valor !== comoSuper.get(r.nombre)) diferencias.push(`${r.nombre}: inv_respaldo ${valor} contra superusuario ${comoSuper.get(r.nombre)}`);
      }
      await tx.$executeRawUnsafe("RESET ROLE");
      expect(fallos).toEqual([]);
      expect(diferencias).toEqual([]);
      expect(comoSuper.size, "se midieron todas las relaciones").toBe(todas.length);
    });
  });

  it("13 · pg_authid: inv_respaldo recibe 42501 al leerla (también una columna), y un control positivo con la membresía de pg_read_all_data SÍ la lee", async () => {
    await enRollback(async (tx) => {
      await aplicarRol(tx);
      const lee = await tx.$queryRawUnsafe<{ lee: boolean }[]>("SELECT has_table_privilege($1::oid, 'pg_catalog.pg_authid', 'SELECT') AS lee", await oidDe(tx, "inv_respaldo"));
      expect(lee).toEqual([{ lee: false }]);
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT 1 FROM pg_catalog.pg_authid LIMIT 1")).toBe("42501");
      expect(await intentar(tx, "SELECT rolpassword FROM pg_catalog.pg_authid LIMIT 1")).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      // Control positivo, el MISMO texto: con la membresía de hoy se lee (si no, el 42501 de arriba no distinguiría nada).
      await tx.$executeRawUnsafe("SAVEPOINT control_authid");
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT 1 FROM pg_catalog.pg_authid LIMIT 1"), "control positivo: con pg_read_all_data SÍ se lee pg_authid").toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT control_authid");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT control_authid");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_respaldo");
      expect(await intentar(tx, "SELECT 1 FROM pg_catalog.pg_authid LIMIT 1"), "tras deshacer el control, otra vez 42501").toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  // Mutaciones: la entrada debe CORTAR (fail cerrado) con el mensaje de cada chequeo. Cada una, sobre la entrada ya aplicada, dentro de su SAVEPOINT.
  it("14 · mutaciones del texto: sin el GRANT ON ALL TABLES una tabla queda sin SELECT; sin el GRANT ON ALL SEQUENCES, una secuencia; sin el USAGE, el esquema; sin los privilegios por defecto, el conteo", async () => {
    const sin = (patron: RegExp): string => {
      const mutado = SQL_ROL.replace(patron, "");
      expect(mutado, `la mutación ${patron} debía cambiar el texto`).not.toBe(SQL_ROL);
      return mutado;
    };
    const mutaciones: Array<[string, string, RegExp]> = [
      ["sin GRANT ON ALL TABLES", sin(/^GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_respaldo;$/m), /cada tabla/],
      ["sin GRANT ON ALL SEQUENCES", sin(/^GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO inv_respaldo;$/m), /cada tabla/],
      ["sin GRANT USAGE ON SCHEMA", sin(/^GRANT USAGE ON SCHEMA public TO inv_respaldo;$/m), /esquema/],
      ["sin el ALTER DEFAULT PRIVILEGES de tablas", sin(/^ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON TABLES TO inv_respaldo;$/m), /por defecto/],
      ["sin el ALTER DEFAULT PRIVILEGES de secuencias", sin(/^ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON SEQUENCES TO inv_respaldo;$/m), /por defecto/],
    ];
    for (const [nombre, mutado, mensajeEsperado] of mutaciones) {
      await enRollback(async (tx) => {
        // Con un CREATE ROLE y sin ningún GRANT previo (partiendo de cero), la entrada mutada deja ese permiso sin dar y debe cortar.
        await asegurarDueno(tx);
        await tx.$executeRawUnsafe("CREATE TABLE public.rr_mutacion_ficticia (id serial)");
        const mensaje = await mensajeDelCorte(tx, mutado);
        expect(mensaje, `${nombre}: la entrada mutada debía cortar`).not.toBeNull();
        expect(mensaje, nombre).toMatch(mensajeEsperado);
        expect(mensaje, nombre).toMatch(/inv_respaldo: /);
      });
    }
    // Control positivo: el texto sin mutar, en el mismo escenario, no corta.
    await enRollback(async (tx) => {
      await asegurarDueno(tx);
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_mutacion_ficticia (id serial)");
      expect(await mensajeDelCorte(tx, SQL_ROL), "control positivo: sin mutar, la entrada no corta").toBeNull();
    });
    // Y sin el bucle queda la membresía: el caso 9.
  });

  it("15 · desvíos que la entrada NO repara y por eso corta: un privilegio de más (propio, por PUBLIC o sobre pg_authid), un GRANT OPTION, un permiso de columna, CREATE en public, USAGE con GRANT OPTION y privilegios por defecto de más", async () => {
    // El 4.º elemento (opcional) es una consulta que dice si inv_respaldo tiene el privilegio EFECTIVO que el desvío le da: false antes y true después (control positivo de que el desvío existe).
    const desvios: Array<[string, string, RegExp, string?]> = [
      ["INSERT en una tabla", "GRANT INSERT ON public.rr_desvio_ficticio TO inv_respaldo", /cada tabla/],
      ["UPDATE en una secuencia", "GRANT UPDATE ON SEQUENCE public.rr_desvio_ficticio_id_seq TO inv_respaldo", /cada tabla/],
      ["SELECT con GRANT OPTION", "GRANT SELECT ON public.rr_desvio_ficticio TO inv_respaldo WITH GRANT OPTION", /cada tabla/],
      ["permiso de columna", "GRANT UPDATE (nota) ON public.rr_desvio_ficticio TO inv_respaldo", /cada tabla/],
      ["USAGE del esquema con GRANT OPTION", "GRANT USAGE ON SCHEMA public TO inv_respaldo WITH GRANT OPTION", /esquema/],
      ["INSERT por defecto de inv_dueno", "ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT INSERT ON TABLES TO inv_respaldo", /por defecto/],
      ["EXECUTE por defecto de inv_dueno", "ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO inv_respaldo", /por defecto/],
      ["SELECT por defecto de otro rol", "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO inv_respaldo", /por defecto/],
      // Privilegio EFECTIVO por PUBLIC: no aparece en la ACL de inv_respaldo (grantee = PUBLIC), así que solo lo ve el barrido con has_*_privilege.
      ["INSERT en una tabla dado a PUBLIC", "GRANT INSERT ON public.rr_desvio_ficticio TO PUBLIC", /privilegio efectivo/, "SELECT has_table_privilege('inv_respaldo', 'public.rr_desvio_ficticio', 'INSERT') AS efecto"],
      ["UPDATE en una secuencia dado a PUBLIC", "GRANT UPDATE ON SEQUENCE public.rr_desvio_ficticio_id_seq TO PUBLIC", /privilegio efectivo/, "SELECT has_sequence_privilege('inv_respaldo', 'public.rr_desvio_ficticio_id_seq', 'UPDATE') AS efecto"],
      ["USAGE en una secuencia dado a PUBLIC", "GRANT USAGE ON SEQUENCE public.rr_desvio_ficticio_id_seq TO PUBLIC", /privilegio efectivo/, "SELECT has_sequence_privilege('inv_respaldo', 'public.rr_desvio_ficticio_id_seq', 'USAGE') AS efecto"],
      ["TRUNCATE en una tabla dado a PUBLIC", "GRANT TRUNCATE ON public.rr_desvio_ficticio TO PUBLIC", /privilegio efectivo/, "SELECT has_table_privilege('inv_respaldo', 'public.rr_desvio_ficticio', 'TRUNCATE') AS efecto"],
      ["TRIGGER en una tabla dado a PUBLIC", "GRANT TRIGGER ON public.rr_desvio_ficticio TO PUBLIC", /privilegio efectivo/, "SELECT has_table_privilege('inv_respaldo', 'public.rr_desvio_ficticio', 'TRIGGER') AS efecto"],
      ["permiso de columna dado a PUBLIC", "GRANT UPDATE (nota) ON public.rr_desvio_ficticio TO PUBLIC", /privilegio efectivo/, "SELECT has_any_column_privilege('inv_respaldo', 'public.rr_desvio_ficticio', 'UPDATE') AS efecto"],
      ["SELECT sobre pg_authid", "GRANT SELECT ON pg_catalog.pg_authid TO inv_respaldo", /pg_authid/, "SELECT has_table_privilege('inv_respaldo', 'pg_catalog.pg_authid', 'SELECT') AS efecto"],
      ["CREATE en el esquema public", "GRANT CREATE ON SCHEMA public TO inv_respaldo", /crear/, "SELECT has_schema_privilege('inv_respaldo', 'public', 'CREATE') AS efecto"],
    ];
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE TABLE public.rr_desvio_ficticio (id serial, nota text)");
      await aplicarRol(tx);
      expect(await mensajeDelCorte(tx, SQL_ROL), "control positivo: sin desvío, la segunda corrida no corta").toBeNull();
      for (const [nombre, desvio, mensajeEsperado, efecto] of desvios) {
        if (efecto !== undefined) {
          // Control positivo del desvío: sin él inv_respaldo NO tiene ese privilegio; con él, SÍ (si no, «corta» no probaría nada sobre el barrido).
          expect(await tx.$queryRawUnsafe(efecto), `${nombre}: sin el desvío no hay privilegio efectivo`).toEqual([{ efecto: false }]);
          await tx.$executeRawUnsafe("SAVEPOINT efecto");
          await tx.$executeRawUnsafe(desvio);
          expect(await tx.$queryRawUnsafe(efecto), `${nombre}: con el desvío SÍ hay privilegio efectivo`).toEqual([{ efecto: true }]);
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT efecto");
          await tx.$executeRawUnsafe("RELEASE SAVEPOINT efecto");
        }
        const mensaje = await cortaConDesvio(tx, desvio);
        expect(mensaje, `${nombre}: la entrada debía cortar`).not.toBeNull();
        expect(mensaje, nombre).toMatch(mensajeEsperado);
        expect(mensaje, nombre).toMatch(/inv_respaldo: /);
      }
      expect(await mensajeDelCorte(tx, SQL_ROL), "tras deshacer todos los desvíos, la entrada vuelve a no cortar").toBeNull();
    });
  });
});
