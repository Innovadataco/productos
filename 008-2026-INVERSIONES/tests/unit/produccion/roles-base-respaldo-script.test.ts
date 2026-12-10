// crear-roles-prod.sh · inv_respaldo (E3b-12, D-039 fase 2): el rol del respaldo diario (pg_dump -Fc serial). Solo lectura de TODA la base por la membresía
// en pg_read_all_data (INHERIT sí, SET no, ADMIN no), CONNECT explícito y nada más: sin USAGE de esquema, sin privilegios por defecto, sin parámetros propios,
// sin BYPASSRLS. Nace NOLOGIN: el LOGIN y la clave los pone la entrada de psql (ALTER ROLE … WITH LOGIN PASSWORD), como en inv_precios, inv_ia e inv_alertas.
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

  it("la membresía: dos GRANT, uno solo cada uno y en este orden, SIN GRANTED BY: primero WITH INHERIT TRUE y después WITH SET FALSE", () => {
    const inherit = [...sinComentarios.matchAll(/GRANT pg_read_all_data TO inv_respaldo WITH INHERIT TRUE(?!\s+GRANTED\b)/g)];
    const sinSet = [...sinComentarios.matchAll(/GRANT pg_read_all_data TO inv_respaldo WITH SET FALSE(?!\s+GRANTED\b)/g)];
    expect(inherit).toHaveLength(1);
    expect(sinSet).toHaveLength(1);
    expect(inherit[0]!.index!).toBeLessThan(sinSet[0]!.index!);
    // Ningún otro GRANT del rol: ni SET TRUE, ni ADMIN, ni las dos opciones juntas, ni pg_write_all_data, ni GRANTED BY en un GRANT.
    expect([...sinComentarios.matchAll(/GRANT pg_read_all_data TO inv_respaldo/g)]).toHaveLength(2);
    expect(sinComentarios).not.toMatch(/WITH SET TRUE|ADMIN\s+(OPTION|TRUE)|WITH INHERIT TRUE,\s*SET FALSE|WITH ADMIN/);
    expect(sinComentarios).not.toMatch(/\bGRANT\b[^;]*\bpg_write_all_data\b/);
    expect(sinComentarios).not.toMatch(/\bGRANT\b[^;]*GRANTED BY/);
  });

  it("la reparación de la membresía y su comprobación piden que el otorgante sea un SUPERUSUARIO, no el oid 10", () => {
    expect(sinComentarios).not.toMatch(/grantor\s*=\s*10\b|\boid\s*=\s*10\b/);
    const reparacion = bloqueCon(sinComentarios, "REVOKE %s FROM %s GRANTED BY %s CASCADE");
    const condicion = reparacion.slice(0, reparacion.indexOf("LOOP"));
    expect(condicion).toMatch(/pg_read_all_data/);
    expect(condicion).toMatch(/NOT admin_option AND inherit_option AND NOT set_option/);
    expect(condicion).toMatch(/rolsuper/);
    expect(condicion).toMatch(/grantor/);
    expect(reparacion).not.toMatch(/GRANTED BY %I/);
  });

  it("el REVOKE de la reparación lleva GRANTED BY con el otorgante del catálogo y CASCADE, y recorre los dos sentidos", () => {
    expect(sinComentarios).toMatch(/REVOKE %s FROM %s GRANTED BY %s CASCADE/);
    expect(sinComentarios).toMatch(/FROM pg_auth_members WHERE member = 'inv_respaldo'::regrole OR roleid = 'inv_respaldo'::regrole/);
    expect(sinComentarios).toMatch(/grantor::regrole::text/);
    expect(sinComentarios).not.toMatch(/REVOKE %s FROM inv_respaldo\b/);
    expect(sinComentarios).not.toMatch(/REVOKE[^;]*OPTION FOR/);
  });

  it("CONNECT explícito a la base actual y nada más: ni CREATE ni TEMPORARY ni GRANT OPTION (no se tocan), ni USAGE de esquema, ni privilegios por defecto, ni SELECT", () => {
    expect(sinComentarios).toMatch(/GRANT CONNECT ON DATABASE %I TO inv_respaldo'?,\s*current_database\(\)/);
    expect([...sinComentarios.matchAll(/ON DATABASE/g)]).toHaveLength(1);
    expect(sinComentarios).not.toMatch(/REVOKE[^;]*ON DATABASE/);
    expect(sinComentarios).not.toMatch(/GRANT\s+(CREATE|TEMP)/i);
    expect(sinComentarios).not.toMatch(/GRANT USAGE ON SCHEMA|DEFAULT PRIVILEGES|GRANT\s+(SELECT|INSERT|UPDATE|DELETE|TRUNCATE|ALL)\b/i);
  });

  // Cuatro RAISE EXCEPTION, cada uno por su texto. Salieron del diseño: parámetros propios, VALID UNTIL y permisos propios (y sus consultas).
  it("exactamente 4 RAISE EXCEPTION, de inv_respaldo: atributos, membresía, CONNECT y creación", () => {
    const mensajes = [...sinComentarios.matchAll(/RAISE EXCEPTION '([^']*)'/g)].map((m) => m[1]!);
    expect([...sinComentarios.matchAll(/RAISE EXCEPTION/g)]).toHaveLength(4);
    expect(mensajes).toHaveLength(4);
    for (const m of mensajes) expect(m).toMatch(/^inv_respaldo: /);
    expect(mensajes[0]).toMatch(/atributos/);
    expect(mensajes[1]).toMatch(/membresía/);
    expect(mensajes[2]).toMatch(/CONNECT/);
    expect(mensajes[3]).toMatch(/crear/);
  });

  it("la comprobación de la membresía exige UNA fila (en los dos sentidos), pg_read_all_data sin ADMIN ni SET, con INHERIT y otorgada por un superusuario; el RAISE lo dice sin el «oid 10»", () => {
    const comprobaciones = bloqueCon(sinComentarios, "RAISE EXCEPTION");
    const raise = comprobaciones.indexOf("RAISE EXCEPTION 'inv_respaldo: la membres");
    expect(raise).toBeGreaterThan(0);
    const condicion = comprobaciones.slice(comprobaciones.lastIndexOf("IF", raise), raise);
    expect(condicion).toMatch(/count\(\*\) FROM pg_auth_members WHERE member = r\.oid OR roleid = r\.oid\) <> 1|<> 1/);
    expect(condicion).toMatch(/pg_read_all_data/);
    expect(condicion).toMatch(/NOT admin_option AND inherit_option AND NOT set_option/);
    expect(condicion).toMatch(/rolsuper/);
    const mensaje = comprobaciones.slice(raise).match(/RAISE EXCEPTION '([^']*)'/)![1]!;
    expect(mensaje).toMatch(/superusuario/);
    expect(mensaje).not.toMatch(/arranque|oid 10/);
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

  it("las comprobaciones que salieron del diseño no están: ni VALID UNTIL, ni pg_db_role_setting, ni permisos propios de objetos, ni miembros de los roles predefinidos", () => {
    expect(sinComentarios).not.toMatch(/rolvaliduntil|VALID UNTIL/i);
    expect(sinComentarios).not.toMatch(/pg_db_role_setting/);
    expect(sinComentarios).not.toMatch(/relacl|attacl|proacl|nspacl|defaclacl|pg_default_acl/);
    expect(sinComentarios).not.toMatch(/pg_write_all_data/);
  });

  it("sin RLS ni pg_has_role dentro de la entrada de roles: que haya RLS no es un defecto del rol (lo mide la corrida)", () => {
    expect(sinComentarios).not.toMatch(/relrowsecurity|relforcerowsecurity|pg_policy|row_security/);
    expect(sinComentarios).not.toMatch(/pg_has_role/);
  });
});
