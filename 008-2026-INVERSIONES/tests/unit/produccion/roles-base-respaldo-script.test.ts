// crear-roles-prod.sh · inv_respaldo (E3b-12, D-039 fase 2; M2 de E3b): el rol del respaldo diario (pg_dump -Fc serial). Solo lectura por GRANT EXPLÍCITOS, sin ninguna
// membresía (ni pg_read_all_data): CONNECT a la base, USAGE del esquema public, SELECT de todas las tablas y secuencias de public (las de hoy, con GRANT ... ON ALL, y las
// que cree inv_dueno, con ALTER DEFAULT PRIVILEGES), sin parámetros propios y sin BYPASSRLS. Nunca lee pg_authid. Nace NOLOGIN: el LOGIN y la clave los pone la entrada de
// psql (ALTER ROLE … WITH LOGIN PASSWORD), como en inv_precios, inv_ia e inv_alertas.
// Aquí, solo el texto de sql_rol_respaldo (nunca contra una base); la ejecución real, con ROLLBACK, es tests/integracion/rol-respaldo-local.test.ts y
// el bloque de PostgreSQL real de roles-base.test.ts (CI o INV_ROLES_PG_REAL=1). La entrada completa (orden, clave, «roles listos» con 7), en crear-roles.test.ts.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { funcion, ruta008 } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });
const SCRIPT = ruta008("scripts/crear-roles-prod.sh");

function sqlDe(nombre: string): string {
  const r = funcion(SCRIPT, nombre, { PATH: process.env.PATH });
  expect(r.status, `${nombre}: ${r.stderr}`).toBe(0);
  return r.stdout;
}

/** El texto desde el bloque DO $$ que contiene `marca` hasta el siguiente DO $$ (o el final). */
function bloqueCon(sinComentarios: string, marca: string): string {
  const bloques = sinComentarios.split(/(?=^DO \$\$)/m);
  const encontrado = bloques.filter((b) => b.includes(marca));
  expect(encontrado, `debe haber exactamente un bloque DO con «${marca}»`).toHaveLength(1);
  return encontrado[0]!;
}

describe("crear-roles-prod.sh · sql_rol_respaldo (el texto)", () => {
  let sql = "";
  let sinComentarios = "";
  beforeEach(() => {
    sql = sqlDe("sql_rol_respaldo");
    sinComentarios = sql.replace(/--.*$/gm, "");
  });

  it("sale tal cual, sin expandir nada (heredoc entre comillas): trae el DO $$ literal", () => {
    expect(sql).toContain("DO $$");
    expect(sql).not.toMatch(/\$\{|\$\(/);
  });

  it("lo crea solo si no existe y NOLOGIN; sin LOGIN (el LOGIN lo pone la clave), sin PASSWORD y sin metacomandos de psql", () => {
    expect(sinComentarios).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'inv_respaldo'\) THEN\s+CREATE ROLE inv_respaldo NOLOGIN;/);
    expect(sinComentarios.replace(/NOLOGIN/g, "")).not.toMatch(/LOGIN/);
    expect(sinComentarios).not.toMatch(/PASSWORD/i);
    expect(sinComentarios).not.toMatch(/^\s*\\/m);
  });

  // La prueba de integración quita los comentarios con /--.*$/gm sobre todo el texto: un «--» dentro de una cadena la rompería sin que falle el SQL.
  it("ninguna línea trae «--» dentro de una cadena entre comillas (la integración quita los comentarios con una expresión regular)", () => {
    for (const linea of sql.split("\n")) {
      const donde = linea.indexOf("--");
      if (donde < 0) continue;
      const comillasAntes = (linea.slice(0, donde).match(/'/g) ?? []).length;
      expect(comillasAntes % 2, `«--» dentro de una cadena: ${linea}`).toBe(0);
    }
  });

  it("atributos, texto exacto: sin superusuario, con INHERIT, sin crear bases ni roles, sin replicación, sin BYPASSRLS y 2 conexiones", () => {
    expect(sinComentarios).toMatch(/^ALTER ROLE inv_respaldo WITH NOSUPERUSER INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;$/m);
    expect(sinComentarios).not.toMatch(/(?<!NO)BYPASSRLS/);
    expect(sinComentarios).not.toMatch(/\bNOINHERIT\b/);
  });

  it("sin parámetros propios: ningún ALTER ROLE … SET, ni default_transaction_read_only, ni log_error_verbosity, ni RESET ALL", () => {
    expect(sinComentarios).not.toMatch(/ALTER ROLE inv_respaldo (IN DATABASE \S+ )?SET\b/);
    expect(sinComentarios).not.toMatch(/default_transaction_read_only|log_error_verbosity|statement_timeout/);
    expect(sinComentarios).not.toMatch(/RESET\s+ALL/);
  });

  it("sin membresía: ningún GRANT de rol (ni pg_read_all_data ni pg_write_all_data ni otro), sin WITH INHERIT/SET/ADMIN y sin GRANTED BY en un GRANT", () => {
    expect([...sinComentarios.matchAll(/pg_read_all_data/g)]).toHaveLength(1); // solo en la comprobación de que no la tiene
    expect(sinComentarios).not.toMatch(/\bGRANT\s+pg_/i);
    expect(sinComentarios).not.toMatch(/\bGRANT\b[^;]*\bTO\s+inv_respaldo\s+WITH\b/i);
    expect(sinComentarios).not.toMatch(/WITH SET\b|ADMIN\s+(OPTION|TRUE)|WITH INHERIT|WITH ADMIN/);
    expect(sinComentarios).not.toMatch(/\bGRANT\b[^;]*\bpg_write_all_data\b/);
    expect(sinComentarios).not.toMatch(/\bGRANT\b[^;]*GRANTED BY/);
    // Las únicas palabras GRANT del texto: CONNECT (dentro de EXECUTE format), USAGE del esquema, los dos SELECT ON ALL y los dos ALTER DEFAULT PRIVILEGES … GRANT SELECT.
    expect([...sinComentarios.matchAll(/\bGRANT\b/g)]).toHaveLength(6);
  });

  it("la reparación quita toda membresía en los dos sentidos, sin condición previa y SIN volver a dar nada: ni pg_read_all_data ni el otorgante «oid 10»", () => {
    expect(sinComentarios).not.toMatch(/grantor\s*=\s*10\b|\boid\s*=\s*10\b/);
    const reparacion = bloqueCon(sinComentarios, "REVOKE %s FROM %s GRANTED BY %s CASCADE");
    const condicion = reparacion.slice(0, reparacion.indexOf("LOOP"));
    expect(condicion).not.toMatch(/\bIF\b/);
    expect(condicion).not.toMatch(/pg_read_all_data|rolsuper|admin_option|inherit_option|set_option/);
    expect(reparacion).not.toMatch(/\bGRANT\b/);
    expect(reparacion).not.toMatch(/RAISE/);
    expect(reparacion).not.toMatch(/GRANTED BY %I/);
  });

  it("el REVOKE de la reparación lleva GRANTED BY con el otorgante del catálogo y CASCADE, y recorre los dos sentidos", () => {
    expect(sinComentarios).toMatch(/REVOKE %s FROM %s GRANTED BY %s CASCADE/);
    expect(sinComentarios).toMatch(/FROM pg_auth_members WHERE member = 'inv_respaldo'::regrole OR roleid = 'inv_respaldo'::regrole/);
    expect(sinComentarios).toMatch(/grantor::regrole::text/);
    expect(sinComentarios).not.toMatch(/REVOKE %s FROM inv_respaldo\b/);
    expect(sinComentarios).not.toMatch(/REVOKE[^;]*OPTION FOR/);
  });

  it("CONNECT explícito a la base actual y nada más en la base: ni CREATE ni TEMPORARY ni GRANT OPTION (no se tocan)", () => {
    expect(sinComentarios).toMatch(/GRANT CONNECT ON DATABASE %I TO inv_respaldo'?,\s*current_database\(\)/);
    expect([...sinComentarios.matchAll(/ON DATABASE/g)]).toHaveLength(1);
    expect(sinComentarios).not.toMatch(/REVOKE[^;]*ON DATABASE/);
    expect(sinComentarios).not.toMatch(/GRANT\s+(CREATE|TEMP)/i);
    expect(sinComentarios).not.toMatch(/WITH GRANT OPTION/i);
  });

  it("USAGE del esquema public: exactamente un GRANT, solo USAGE y sin opción de re-conceder", () => {
    expect([...sinComentarios.matchAll(/^GRANT USAGE ON SCHEMA public TO inv_respaldo;$/gm)]).toHaveLength(1);
    expect([...sinComentarios.matchAll(/ON SCHEMA/g)]).toHaveLength(1);
  });

  it("SELECT de lo que ya existe: GRANT SELECT ON ALL TABLES y ON ALL SEQUENCES IN SCHEMA public, una vez cada uno, después de quitar las membresías y sin otro privilegio", () => {
    const tablas = [...sinComentarios.matchAll(/^GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_respaldo;$/gm)];
    const secuencias = [...sinComentarios.matchAll(/^GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO inv_respaldo;$/gm)];
    expect(tablas).toHaveLength(1);
    expect(secuencias).toHaveLength(1);
    expect(tablas[0]!.index!).toBeGreaterThan(sinComentarios.indexOf("REVOKE %s FROM %s GRANTED BY %s CASCADE"));
    expect(sinComentarios).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE|TRUNCATE|REFERENCES|TRIGGER|ALL|EXECUTE|USAGE ON ALL)\b/i);
    expect(sinComentarios).not.toMatch(/ON ALL FUNCTIONS|ON ALL ROUTINES|ON ALL PROCEDURES/i);
  });

  it("SELECT de lo que cree inv_dueno: exactamente 2 ALTER DEFAULT PRIVILEGES, de inv_dueno en public, SELECT en TABLES y SELECT en SEQUENCES, sin REVOKE ni otro privilegio", () => {
    const tablas = [...sinComentarios.matchAll(/^ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON TABLES TO inv_respaldo;$/gm)];
    const secuencias = [...sinComentarios.matchAll(/^ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON SEQUENCES TO inv_respaldo;$/gm)];
    expect(tablas).toHaveLength(1);
    expect(secuencias).toHaveLength(1);
    expect([...sinComentarios.matchAll(/DEFAULT PRIVILEGES/g)]).toHaveLength(2);
    expect(sinComentarios).not.toMatch(/ALTER DEFAULT PRIVILEGES[^;]*\bREVOKE\b/);
    expect(sinComentarios).not.toMatch(/ON FUNCTIONS|ON ROUTINES|ON TYPES|ON SCHEMAS/i);
  });

  // Nueve RAISE EXCEPTION, cada uno por su texto, en este orden. Salieron del diseño: parámetros propios, VALID UNTIL y permisos propios de otros objetos (y sus consultas).
  it("exactamente 9 RAISE EXCEPTION, de inv_respaldo: atributos, membresía, CONNECT, creación, pg_authid, relaciones, privilegio efectivo, esquema y privilegios por defecto", () => {
    const mensajes = [...sinComentarios.matchAll(/RAISE EXCEPTION '([^']*)'/g)].map((m) => m[1]!);
    expect([...sinComentarios.matchAll(/RAISE EXCEPTION/g)]).toHaveLength(9);
    expect(mensajes).toHaveLength(9);
    for (const m of mensajes) expect(m).toMatch(/^inv_respaldo: /);
    expect(mensajes[0]).toMatch(/atributos/);
    expect(mensajes[1]).toMatch(/membresía/);
    expect(mensajes[2]).toMatch(/CONNECT/);
    expect(mensajes[3]).toMatch(/crear/);
    expect(mensajes[4]).toMatch(/pg_authid/);
    expect(mensajes[5]).toMatch(/cada tabla/);
    expect(mensajes[5]).toMatch(/SELECT/);
    expect(mensajes[6]).toMatch(/privilegio efectivo/);
    expect(mensajes[7]).toMatch(/esquema/);
    expect(mensajes[8]).toMatch(/por defecto/);
  });

  // Cada chequeo, su condición: el texto entre el IF y su RAISE.
  const condicionDe = (marca: string): string => {
    const comprobaciones = bloqueCon(sinComentarios, "RAISE EXCEPTION");
    const raise = comprobaciones.indexOf(marca);
    expect(raise, `debe haber un RAISE «${marca}»`).toBeGreaterThan(0);
    return comprobaciones.slice(comprobaciones.lastIndexOf("IF", raise), raise);
  };

  it("la comprobación de la membresía falla si queda CUALQUIER fila de pg_auth_members (en los dos sentidos) o si pg_has_role dice que hereda pg_read_all_data", () => {
    const condicion = condicionDe("RAISE EXCEPTION 'inv_respaldo: la membres");
    expect(condicion).toMatch(/FROM pg_auth_members WHERE member = r\.oid OR roleid = r\.oid/);
    expect(condicion).toMatch(/pg_has_role\('inv_respaldo', 'pg_read_all_data', 'USAGE'\)/);
    expect(condicion).not.toMatch(/<> 1|NOT admin_option|inherit_option|rolsuper/);
    const comprobaciones = bloqueCon(sinComentarios, "RAISE EXCEPTION");
    const mensaje = comprobaciones.slice(comprobaciones.indexOf("RAISE EXCEPTION 'inv_respaldo: la membres")).match(/RAISE EXCEPTION '([^']*)'/)![1]!;
    expect(mensaje).toMatch(/ninguna/);
    expect(mensaje).not.toMatch(/arranque|oid 10/);
  });

  it("la comprobación de pg_authid pide que NO pueda leerla: has_table_privilege('inv_respaldo', 'pg_catalog.pg_authid', 'SELECT')", () => {
    const condicion = condicionDe("RAISE EXCEPTION 'inv_respaldo: puede leer pg_authid");
    expect(condicion).toMatch(/has_table_privilege\('inv_respaldo', 'pg_catalog\.pg_authid', 'SELECT'\)/);
    expect(condicion).not.toMatch(/\bNOT has_table_privilege/);
  });

  it("la comprobación de relaciones: cada r/p/S de public tiene EXACTAMENTE SELECT de inv_respaldo (sin GRANT OPTION) y ningún permiso de columna; si no, corta", () => {
    const condicion = condicionDe("RAISE EXCEPTION 'inv_respaldo: cada tabla");
    expect(condicion).toMatch(/c\.relnamespace = 'public'::regnamespace/);
    expect(condicion).toMatch(/c\.relkind IN \('r', 'p', 'S'\)/);
    expect(condicion).toMatch(/aclexplode\(c\.relacl\)/);
    expect(condicion).toMatch(/array_agg\(a\.privilege_type ORDER BY a\.privilege_type\)/);
    expect(condicion).toMatch(/IS DISTINCT FROM ARRAY\['SELECT'\]/);
    expect(condicion).toMatch(/a\.is_grantable/);
    expect(condicion).toMatch(/aclexplode\(t\.attacl\)/);
    expect(condicion).toMatch(/t\.attrelid = c\.oid/);
  });

  // La ACL de inv_respaldo (grantee = r.oid) no ve lo que llega por PUBLIC (ni por una membresía): el barrido por privilegio EFECTIVO sí.
  it("la comprobación del privilegio efectivo: sobre cada r/p de public, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES y TRIGGER deben ser false, y sobre cada S, USAGE y UPDATE (has_*_privilege, no la ACL)", () => {
    const condicion = condicionDe("RAISE EXCEPTION 'inv_respaldo: privilegio efectivo");
    expect(condicion).toMatch(/c\.relnamespace = 'public'::regnamespace/);
    expect(condicion).not.toMatch(/aclexplode/);
    const tablas = condicion.match(/c\.relkind IN \('r', 'p'\)[^]*?(?=c\.relkind = 'S'|$)/)?.[0] ?? "";
    expect(tablas, "el barrido de r/p").not.toBe("");
    for (const privilegio of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
      expect(tablas, privilegio).toMatch(new RegExp(`has_table_privilege\\('inv_respaldo', c\\.oid, '${privilegio}'\\)`));
    }
    const secuencias = condicion.slice(condicion.indexOf("c.relkind = 'S'"));
    expect(secuencias, "el barrido de S").toMatch(/^c\.relkind = 'S'/);
    for (const privilegio of ["USAGE", "UPDATE"]) expect(secuencias, privilegio).toMatch(new RegExp(`has_sequence_privilege\\('inv_respaldo', c\\.oid, '${privilegio}'\\)`));
    // Un permiso de columna dado a PUBLIC tampoco se ve en la ACL de inv_respaldo: has_any_column_privilege lo suma (los tres privilegios que admiten columna).
    for (const privilegio of ["INSERT", "UPDATE", "REFERENCES"]) expect(tablas, privilegio).toMatch(new RegExp(`has_any_column_privilege\\('inv_respaldo', c\\.oid, '${privilegio}'\\)`));
    // Es un barrido de lo que NO debe tener: ningún término pide un privilegio positivo (SELECT) ni lo niega con NOT.
    expect(condicion).not.toMatch(/\bNOT has_(table|sequence)_privilege/);
    expect(condicion).not.toMatch(/'SELECT'/);
    // Un solo término de CREATE en public: el de la comprobación de creación (no se duplica).
    expect([...sinComentarios.matchAll(/has_schema_privilege\('inv_respaldo', 'public', 'CREATE'\)/g)]).toHaveLength(1);
  });

  it("la comprobación del esquema: en public solo USAGE de inv_respaldo, sin GRANT OPTION; la de los privilegios por defecto: exactamente 2 (r SELECT y S SELECT, de inv_dueno, en public)", () => {
    const esquema = condicionDe("RAISE EXCEPTION 'inv_respaldo: en el esquema");
    expect(esquema).toMatch(/aclexplode\(n\.nspacl\)/);
    expect(esquema).toMatch(/n\.nspname = 'public'/);
    expect(esquema).toMatch(/IS DISTINCT FROM ARRAY\['USAGE'\]/);
    expect(esquema).toMatch(/a\.is_grantable/);
    const porDefecto = condicionDe("RAISE EXCEPTION 'inv_respaldo: los privilegios por defecto");
    expect(porDefecto).toMatch(/FROM pg_default_acl d, aclexplode\(d\.defaclacl\) a WHERE a\.grantee = r\.oid\) <> 2/);
    expect(porDefecto).toMatch(/defaclobjtype = 'r'/);
    expect(porDefecto).toMatch(/defaclobjtype = 'S'/);
    expect(porDefecto).toMatch(/d\.defaclrole = 'inv_dueno'::regrole/);
    expect(porDefecto).toMatch(/d\.defaclnamespace = 'public'::regnamespace/);
    expect(porDefecto).toMatch(/a\.privilege_type = 'SELECT'/);
    expect(porDefecto).toMatch(/NOT a\.is_grantable/);
  });

  it("la comprobación de CONNECT solo comprueba (no concede) y mira la ACL de la base; la de creación mira CREATE en la base y en public", () => {
    const comprobaciones = bloqueCon(sinComentarios, "RAISE EXCEPTION");
    expect(comprobaciones).not.toMatch(/\bGRANT\b/);
    expect(comprobaciones).not.toMatch(/\bREVOKE\b/);
    expect(comprobaciones).toMatch(/has_database_privilege\('inv_respaldo', current_database\(\), 'CONNECT'\)/);
    expect(comprobaciones).toMatch(/aclexplode\(d\.datacl\)/);
    expect(comprobaciones).toMatch(/NOT a\.is_grantable/);
    expect(comprobaciones).toMatch(/has_database_privilege\('inv_respaldo', current_database\(\), 'CREATE'\)/);
    expect(comprobaciones).toMatch(/has_schema_privilege\('inv_respaldo', 'public', 'CREATE'\)/);
  });

  it("las comprobaciones que salieron del diseño no están: ni VALID UNTIL, ni pg_db_role_setting, ni pg_write_all_data, ni permisos propios sobre funciones", () => {
    expect(sinComentarios).not.toMatch(/rolvaliduntil|VALID UNTIL/i);
    expect(sinComentarios).not.toMatch(/pg_db_role_setting/);
    expect(sinComentarios).not.toMatch(/proacl|pg_proc|pg_write_all_data/);
  });

  it("sin RLS dentro de la entrada de roles: que haya RLS no es un defecto del rol (lo mide la corrida)", () => {
    expect(sinComentarios).not.toMatch(/relrowsecurity|relforcerowsecurity|pg_policy|row_security/);
  });
});
