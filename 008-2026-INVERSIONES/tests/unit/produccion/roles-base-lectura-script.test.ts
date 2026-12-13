// crear-roles-prod.sh · inv_lectura (D-038, el rol de lectura del Líder; VB del Líder 04-12). NOLOGIN y sin clave SIEMPRE (no hay secreto que
// le dé LOGIN: el Líder lo usa con SET ROLE desde una sesión suya), NOINHERIT y miembro de ningún rol. Los roles son de TODO el clúster:
// se crea idempotente. Sus permisos (SELECT solo de simulacion_guardada) los da privilegios.sql. Aquí, solo el texto y los falsos de Docker
// (nunca contra una base); contra PostgreSQL real, roles-base.test.ts (solo CI).
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { carpetaTemporal, correr, crearFalsos, entorno, envProduccionFicticio, funcion, leer008, ruta008 } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });
const SCRIPT = ruta008("scripts/crear-roles-prod.sh");

function sqlDe(nombre: string): string {
  const r = funcion(SCRIPT, nombre, { PATH: process.env.PATH });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

describe("crear-roles-prod.sh · inv_lectura", () => {
  let sql = "";
  let sinComentarios = "";
  beforeAll(() => {
    sql = sqlDe("sql_rol_lectura");
    sinComentarios = sql.replace(/--.*$/gm, "");
  });

  it("sale tal cual, sin expandir nada (heredoc entre comillas)", () => {
    expect(sql).toContain("DO $$");
    expect(sql).not.toMatch(/\$\{|\$\(/);
  });

  it("lo crea solo si no existe (idempotente: el clúster de desarrollo comparte roles entre bases), NOLOGIN y sin clave", () => {
    expect(sinComentarios).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura'\) THEN\s+CREATE ROLE inv_lectura NOLOGIN;/);
    expect(sinComentarios).not.toMatch(/\bLOGIN\b(?<!NOLOGIN)/);
    expect(sinComentarios).toMatch(/ALTER ROLE inv_lectura WITH NOLOGIN PASSWORD NULL\b/);
    expect(sinComentarios).not.toMatch(/PASSWORD\s+'|PASSWORD\s+:/);
  });

  it("sin superusuario, sin crear bases ni roles, sin replicación, sin BYPASSRLS y NOINHERIT", () => {
    expect(sinComentarios).toMatch(/NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT/);
  });

  // BAJO-3 (D-038 R1b): en PG16 un REVOKE sin GRANTED BY solo quita la concesión hecha por el superusuario de arranque.
  it("no es miembro de ningún rol: quita cada membresía con GRANTED BY tomado de pg_auth_members.grantor", () => {
    expect(sinComentarios).toMatch(/pg_auth_members/);
    expect(sinComentarios).toMatch(/grantor/);
    expect(sinComentarios).toMatch(/REVOKE %s FROM %s GRANTED BY %s/);
    expect(sinComentarios).not.toMatch(/REVOKE %s FROM inv_lectura\b/);
  });

  it("quita también inv_lectura a TODOS sus miembros (las filas con roleid = inv_lectura)", () => {
    expect(sinComentarios).toMatch(/roleid = 'inv_lectura'::regrole/);
    expect(sinComentarios).toMatch(/member = 'inv_lectura'::regrole/);
  });

  it("termina con RAISE EXCEPTION si queda cualquier fila de membresía, en los dos sentidos", () => {
    const fin = sinComentarios.slice(sinComentarios.lastIndexOf("REVOKE %s FROM %s GRANTED BY %s"));
    expect(fin).toMatch(/IF EXISTS \(SELECT 1 FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole\) THEN\s+RAISE EXCEPTION '[^']*inv_lectura[^']*';/);
  });

  it("del esquema solo USAGE: ni CREATE, ni CONNECT de la base, ni privilegios de tablas, secuencias o por defecto", () => {
    expect(sinComentarios).toMatch(/GRANT USAGE ON SCHEMA public TO inv_lectura;/);
    expect([...sinComentarios.matchAll(/\bGRANT\b[^;]*;/g)]).toHaveLength(1); // \b: el «GRANTED BY» del REVOKE de membresías no es un GRANT
    expect(sinComentarios).not.toMatch(/DEFAULT PRIVILEGES/);
    expect(sinComentarios).not.toMatch(/GRANT[^;]*ON\s+(TABLE|ALL TABLES|SEQUENCE|DATABASE)/);
  });

  it("ningún ALTER DEFAULT PRIVILEGES del repo le da algo de rebote (ni nombra a inv_lectura ni a PUBLIC sobre tablas o secuencias)", () => {
    const roles = leer008("scripts/crear-roles-prod.sql").replace(/--.*$/gm, "");
    const defecto = [...roles.matchAll(/ALTER DEFAULT PRIVILEGES[^;]*;/g)].map((m) => m[0]);
    expect(defecto.length).toBeGreaterThan(0);
    for (const d of defecto) {
      expect(d).not.toMatch(/inv_lectura/);
      if (/ON (TABLES|SEQUENCES)/.test(d)) expect(d).toMatch(/TO inv_app;$/);
    }
    for (const archivo of ["scripts/crear-roles-prod.sh", "docker/migrador/privilegios.sql"]) {
      expect(leer008(archivo).replace(/--.*$/gm, "")).not.toMatch(/ALTER DEFAULT PRIVILEGES[^;]*inv_lectura/);
    }
  });

  it("no pone ningún tope de conexiones: no abre sesiones propias (NOLOGIN)", () => {
    expect(sinComentarios).not.toMatch(/CONNECTION LIMIT [1-9]/);
  });
});

describe("crear-roles-prod.sh · inv_lectura en la entrada de psql", () => {
  const preparar = () => {
    const base = carpetaTemporal("roles-lectura");
    envProduccionFicticio(base, {});
    const falsos = crearFalsos(base);
    const stdin = path.join(base, "stdin-psql.txt");
    return { falsos, stdin, env: entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_STDIN: stdin }) };
  };

  it("se crea siempre, después de inv_alertas y antes del «roles listos», sin clave y sin tocar Docker de más", async () => {
    const { falsos, stdin, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    const entrada = readFileSync(stdin, "utf8");
    const a = entrada.indexOf(sqlDe("sql_rol_alertas"));
    const l = entrada.indexOf(sqlDe("sql_rol_lectura"));
    const listos = entrada.indexOf("SELECT 'roles listos: '");
    expect(a).toBeGreaterThan(0);
    expect(l).toBeGreaterThan(a);
    expect(listos).toBeGreaterThan(l);
    expect(entrada).not.toContain("clave_lectura");
    expect(falsos.llamadas().filter((x) => x[0] === "docker")).toHaveLength(2);
  });

  it("el «roles listos» nombra a inv_lectura", async () => {
    const { stdin, env } = preparar();
    expect((await correr(SCRIPT, [], env)).status).toBe(0);
    const listos = readFileSync(stdin, "utf8").split("\n").find((x) => x.startsWith("SELECT 'roles listos: '")) ?? "";
    expect(listos).toContain("'inv_lectura'");
  });
});

describe("crear-roles-prod.sh · el comentario de sql_rol_lectura no promete una prueba que no existe (MEDIO-1)", () => {
  const comentario = leer008("scripts/crear-roles-prod.sh").split("sql_rol_lectura() {")[0]!.split("\n").slice(-6).join("\n");

  it("nombra las dos pruebas reales: roles-base.test.ts (solo CI) y la ejecución local con ROLLBACK", () => {
    expect(comentario).toMatch(/roles-base\.test\.ts[^\n]*solo CI/);
    expect(comentario).toMatch(/tests\/integracion\/roles-lectura-local\.test\.ts/);
    expect(comentario).not.toMatch(/Lo prueba el CI contra una PostgreSQL 16 real/);
  });
});
