// crear-roles-prod.sh: crea inv_dueno e inv_app leyendo sus claves del archivo de producción y se las
// pasa a psql SOLO por la entrada estándar (nunca por argumentos, que se ven en `ps`). inv_precios (el servicio
// de precios) existe SIEMPRE desde la primera corrida (decisión del CEO): sin INV_PRECIOS_DATABASE_URL en el archivo
// queda NOLOGIN y sin clave (también si antes tenía LOGIN: quitar la línea lo desactiva); con ella, recibe LOGIN y su
// clave por stdin; presente pero mal formada, aborta sin tocar Docker. Así los GRANT de inv_precios que traiga un
// respaldo siempre encuentran el rol en la restauración (pg_restore --exit-on-error).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CLAVE_RESPALDO_FICTICIA, carpetaTemporal, correr, crearFalsos, entorno, envProduccionFicticio, funcion, leer008, ruta008 } from "./falsos";

// Cada prueba corre scripts de bash con varios procesos: con la suite en paralelo puede pasar de 5 s.
vi.setConfig({ testTimeout: 60_000 });

const SCRIPT = ruta008("scripts/crear-roles-prod.sh");
const CLAVE_DUENO = "b".repeat(64);
const CLAVE_APP = "c".repeat(64);
const CLAVE_PRECIOS = "f".repeat(64);
// El formato que el CEO le dio a Jelk (ESTADO de la gestión): sin schema y con connection_limit=2.
const URL_PRECIOS = `postgresql://inv_precios:${CLAVE_PRECIOS}@inv-008-db:5432/inversiones?connection_limit=2`;

function preparar(cambios: Record<string, string> = {}) {
  const base = carpetaTemporal("roles");
  envProduccionFicticio(base, cambios);
  const falsos = crearFalsos(base);
  const stdin = path.join(base, "stdin-psql.txt");
  const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_STDIN: stdin });
  return { base, falsos, stdin, env };
}

describe("crear-roles-prod.sh", () => {
  it("levanta solo la base del proyecto y le pasa el SQL y las claves por stdin", async () => {
    const { falsos, stdin, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    const llamadas = falsos.llamadas().filter((l) => l[0] === "docker");
    expect(llamadas.map((l) => l.slice(1, 4))).toEqual([
      ["compose", "-p", "inv-008-prueba"],
      ["compose", "-p", "inv-008-prueba"],
    ]);
    expect(llamadas[0]).toEqual(expect.arrayContaining(["up", "-d", "--wait", "inv-008-db"]));
    expect(llamadas[1]).toEqual(expect.arrayContaining(["exec", "-T", "inv-008-db", "psql", "-U", "postgres", "-d", "inversiones"]));
    const sql = readFileSync(stdin, "utf8");
    expect(sql).toContain(leer008("scripts/crear-roles-prod.sql"));
    expect(sql).toContain(`\\set clave_dueno '${CLAVE_DUENO}'`);
    expect(sql).toContain("ALTER ROLE inv_dueno PASSWORD :'clave_dueno';");
    expect(sql).toContain("ALTER ROLE inv_app PASSWORD :'clave_app';");
  });

  it("las claves nunca aparecen en los argumentos de ningún comando ni en la salida", async () => {
    const { falsos, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    const todo = readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr;
    expect(todo).not.toContain(CLAVE_DUENO);
    expect(todo).not.toContain(CLAVE_APP);
  });

  it("silencia el registro de errores de la base antes de fijar las claves", async () => {
    const { stdin, env } = preparar();
    await correr(SCRIPT, [], env);
    const sql = readFileSync(stdin, "utf8");
    const silencio = sql.indexOf("SET log_min_error_statement = 'panic';");
    expect(silencio).toBeGreaterThanOrEqual(0);
    expect(sql.indexOf("\\set VERBOSITY terse")).toBeLessThan(sql.indexOf("\\set clave_dueno"));
    expect(silencio).toBeLessThan(sql.indexOf("\\set clave_dueno"));
  });

  // La entrada corre como superusuario (-U postgres): con el search_path por omisión, un public.format(text, name) del dueño ganaría a pg_catalog.format dentro de los DO.
  // Es la entrada ÚNICA de todos los bloques de roles (sql_rol_* y el .sql), así que basta fijarlo una vez, antes de cualquier sentencia.
  it("fija SET search_path = pg_catalog, pg_temp como PRIMERA sentencia de la entrada (antes de todo bloque de roles) y ninguna otra sentencia lo cambia", async () => {
    const { stdin, env } = preparar();
    expect((await correr(SCRIPT, [], env)).status).toBe(0);
    const sql = readFileSync(stdin, "utf8");
    const sinComentarios = sql.replace(/--.*$/gm, "");
    const lineas = sinComentarios.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("\\"));
    expect(lineas[0]).toBe("SET search_path = pg_catalog, pg_temp;");
    expect([...sinComentarios.matchAll(/search_path/gi)], "una sola mención de search_path en toda la entrada").toHaveLength(1);
    expect(sinComentarios).not.toMatch(/set_config\s*\(|RESET\s+ALL|\bRESET\s+search_path|\bDISCARD\b|\bRESET\s+SESSION/i);
    // Va antes de los bloques de TODOS los roles, no solo del de inv_respaldo.
    const buscapath = sql.indexOf("SET search_path = pg_catalog, pg_temp;");
    for (const marca of [leer008("scripts/crear-roles-prod.sql").trim().slice(0, 20), "inv_precios", "inv_ia", "inv_alertas", "inv_lectura", "CREATE ROLE inv_respaldo"]) {
      expect(buscapath, marca).toBeLessThan(sql.indexOf(marca));
    }
  });

  const malas: Array<[string, Record<string, string>]> = [
    ["clave corta", { INV_APP_DATABASE_URL: "postgresql://inv_app:corta@inv-008-db:5432/inversiones?schema=public" }],
    ["clave con comilla", { INV_APP_DATABASE_URL: `postgresql://inv_app:${"c".repeat(40)}'x@inv-008-db:5432/inversiones` }],
    ["usuario cambiado", { INV_APP_DATABASE_URL: `postgresql://inv_dueno:${"c".repeat(64)}@inv-008-db:5432/inversiones` }],
    ["otro host", { INV_DUENO_DATABASE_URL: `postgresql://inv_dueno:${"b".repeat(64)}@pi-db:5432/inversiones` }],
    ["otra base", { INV_DUENO_DATABASE_URL: `postgresql://inv_dueno:${"b".repeat(64)}@inv-008-db:5432/proteccion_infantil` }],
    ["misma clave en los dos roles", { INV_APP_DATABASE_URL: `postgresql://inv_app:${"b".repeat(64)}@inv-008-db:5432/inversiones` }],
  ];
  for (const [nombre, cambios] of malas) {
    it(`aborta sin tocar Docker con ${nombre}`, async () => {
      const { falsos, env } = preparar(cambios);
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
    });
  }

  it("aborta si falta una URL en el archivo de producción", async () => {
    const { base, falsos, env } = preparar();
    envProduccionFicticio(base, { INV_DUENO_DATABASE_URL: "" });
    expect((await correr(SCRIPT, [], env)).status).not.toBe(0);
    expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
  });

  it("con la marca de pausa se niega, sin tocar Docker", async () => {
    const { base, falsos, env } = preparar();
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "pausado"), "pausa\n");
    const r = await correr(SCRIPT, [], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/pausa/);
    expect(falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
  });

  it("toma el candado propio y el común sin esperar; con el común ocupado dice «PI desplegando»", async () => {
    const { falsos, env } = preparar();
    expect((await correr(SCRIPT, [], env)).status).toBe(0);
    expect(falsos.llamadas().filter((l) => l[0] === "flock")).toHaveLength(2);
    for (const fd of ["8", "9"]) {
      const p = preparar({});
      const r = await correr(SCRIPT, [], { ...p.env, FALSO_FLOCK_OCUPADO: fd });
      expect(r.status).not.toBe(0);
      if (fd === "9") expect(r.stderr).toMatch(/PI desplegando/);
      expect(p.falsos.llamadas().filter((l) => l[0] === "docker")).toEqual([]);
    }
  });

  it("nunca corre contra el proyecto de desarrollo inv-008", async () => {
    const { falsos, env } = preparar();
    const r = await correr(SCRIPT, [], { ...env, INV_PROYECTO: "inv-008" });
    expect(r.status).not.toBe(0);
    expect(falsos.llamadas()).toEqual([]);
  });
});

describe("crear-roles-prod.sql (SQL puro, sin claves)", () => {
  const sql = leer008("scripts/crear-roles-prod.sql");
  const sinComentarios = sql.replace(/--.*$/gm, "");

  it("no trae claves ni metacomandos de psql", async () => {
    expect(sinComentarios).not.toMatch(/PASSWORD/i);
    expect(sinComentarios).not.toMatch(/^\s*\\/m);
  });

  it("inv_dueno e inv_app sin superusuario, sin crear bases ni roles, sin replicación ni BYPASSRLS", async () => {
    for (const rol of ["inv_dueno", "inv_app"]) {
      expect(sinComentarios).toMatch(new RegExp(`ALTER ROLE ${rol} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`));
    }
    expect(sinComentarios).toMatch(/ALTER ROLE inv_app WITH [^;]*NOINHERIT/);
  });

  it("inv_dueno es dueño de la base y del esquema; PUBLIC no conecta ni crea", async () => {
    expect(sinComentarios).toMatch(/ALTER DATABASE %I OWNER TO inv_dueno/);
    expect(sinComentarios).toMatch(/REVOKE ALL ON DATABASE %I FROM PUBLIC/);
    expect(sinComentarios).toMatch(/ALTER SCHEMA public OWNER TO inv_dueno/);
    expect(sinComentarios).toMatch(/REVOKE ALL ON SCHEMA public FROM PUBLIC/);
  });

  // MEDIO-2 (D-038 R1b): como inv_ia e inv_alertas; un INSERT que viola un CHECK traería la fila entera («Failing row contains…») al log.
  it("el registro de errores de la sesión de inv_app es terse: el DETAIL de una fila rechazada (la simulación guardada) no llega al log de PostgreSQL", async () => {
    expect(sinComentarios).toMatch(/^ALTER ROLE inv_app SET log_error_verbosity = 'terse';$/m);
  });

  it("las funciones nuevas de inv_dueno no son ejecutables por PUBLIC", async () => {
    expect(sinComentarios).toMatch(/ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;/);
  });

  it("por defecto inv_app solo LEE las tablas nuevas: nunca TRUNCATE ni DDL", async () => {
    expect(sinComentarios).toMatch(/ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON TABLES TO inv_app;/);
    expect(sinComentarios).not.toMatch(/TRUNCATE|GRANT ALL|GRANT CREATE|REFERENCES|TRIGGER ON/i);
  });
});

/** El SQL del rol inv_precios tal como lo emite el script (función sql_rol_precios), con un entorno sin INV_*. */
function sqlRolPrecios(): string {
  const r = funcion(SCRIPT, "sql_rol_precios", { PATH: process.env.PATH });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}

describe("crear-roles-prod.sh · inv_precios (existe siempre; LOGIN solo con su secreto)", () => {
  const sinDocker = (falsos: ReturnType<typeof preparar>["falsos"]) => falsos.llamadas().filter((l) => l[0] === "docker");
  const SIN_LOGIN = "ALTER ROLE inv_precios WITH NOLOGIN PASSWORD NULL;";
  const CON_LOGIN = "ALTER ROLE inv_precios WITH LOGIN PASSWORD :'clave_precios';";
  /** Las posiciones de los trozos en el SQL, en el orden dado: todas presentes y crecientes. */
  const enOrden = (sql: string, trozos: readonly string[]) => {
    const posiciones = trozos.map((trozo) => sql.indexOf(trozo));
    expect(posiciones.every((p) => p >= 0), JSON.stringify(posiciones)).toBe(true);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
  };

  it("sin INV_PRECIOS_DATABASE_URL crea inv_precios NOLOGIN y sin clave (después de los otros dos) y lo avisa", async () => {
    const { falsos, stdin, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/INV_PRECIOS_DATABASE_URL/);
    expect(r.stderr).toMatch(/inv_precios queda sin LOGIN y sin clave/);
    expect(r.stderr).not.toMatch(/se omite inv_precios/);
    const sql = readFileSync(stdin, "utf8");
    enOrden(sql, ["ALTER ROLE inv_app PASSWORD :'clave_app';", sqlRolPrecios(), SIN_LOGIN]);
    expect(sql).not.toContain("clave_precios");
    expect(sql).not.toContain(CON_LOGIN);
    expect(sinDocker(falsos)).toHaveLength(2);
  });

  it("la línea comentada de la plantilla cuenta como ausente: NOLOGIN y sin clave", async () => {
    const { base, stdin, env } = preparar();
    appendFileSync(path.join(base, ".env.inversiones.production"), "# INV_PRECIOS_DATABASE_URL=postgresql://inv_precios:<clave>@inv-008-db:5432/inversiones?connection_limit=2\n");
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/inv_precios queda sin LOGIN y sin clave/);
    const sql = readFileSync(stdin, "utf8");
    expect(sql).toContain(SIN_LOGIN);
    expect(sql).not.toContain("clave_precios");
  });

  it("con la URL (formato del ESTADO) le da LOGIN y la clave en una sola sentencia, por stdin, después de los otros dos", async () => {
    const { falsos, stdin, env } = preparar({ INV_PRECIOS_DATABASE_URL: URL_PRECIOS });
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toMatch(/queda sin LOGIN/);
    const sql = readFileSync(stdin, "utf8");
    enOrden(sql, ["ALTER ROLE inv_app PASSWORD :'clave_app';", sqlRolPrecios(), `\\set clave_precios '${CLAVE_PRECIOS}'`, CON_LOGIN, "\\unset clave_precios"]);
    expect(sql).not.toContain(SIN_LOGIN);
    expect(sql.indexOf("SET log_min_error_statement = 'panic';")).toBeLessThan(sql.indexOf("\\set clave_precios"));
    expect(sinDocker(falsos)).toHaveLength(2);
  });

  it("con o sin la URL, el aviso y el «roles listos» nombran a inv_precios y dicen si quedó sin LOGIN", async () => {
    const casos: ReadonlyArray<Record<string, string>> = [{}, { INV_PRECIOS_DATABASE_URL: URL_PRECIOS }];
    for (const cambios of casos) {
      const { stdin, env } = preparar(cambios);
      const r = await correr(SCRIPT, [], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toMatch(/creando o actualizando inv_dueno, inv_app e inv_precios/);
      const listos = readFileSync(stdin, "utf8").split("\n").find((l) => l.startsWith("SELECT 'roles listos: '")) ?? "";
      expect(listos).toContain("'inv_precios'");
      expect(listos).toMatch(/NOT rolcanlogin THEN ' \(sin LOGIN\)'/);
    }
  });

  it("la clave de inv_precios nunca aparece en los argumentos de ningún comando ni en la salida", async () => {
    const { falsos, env } = preparar({ INV_PRECIOS_DATABASE_URL: URL_PRECIOS });
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr).not.toContain(CLAVE_PRECIOS);
  });

  const malasPrecios: Array<[string, string]> = [
    ["vacía", ""],
    ["marcador <clave> sin llenar", "postgresql://inv_precios:<clave>@inv-008-db:5432/inversiones?connection_limit=2"],
    ["clave corta", "postgresql://inv_precios:corta@inv-008-db:5432/inversiones?connection_limit=2"],
    ["clave con comilla", `postgresql://inv_precios:${"f".repeat(40)}'x@inv-008-db:5432/inversiones?connection_limit=2`],
    ["usuario cambiado", `postgresql://inv_app:${CLAVE_PRECIOS}@inv-008-db:5432/inversiones?connection_limit=2`],
    ["otro host", `postgresql://inv_precios:${CLAVE_PRECIOS}@pi-db:5432/inversiones?connection_limit=2`],
    ["otra base", `postgresql://inv_precios:${CLAVE_PRECIOS}@inv-008-db:5432/proteccion_infantil?connection_limit=2`],
    ["la misma clave de inv_dueno", `postgresql://inv_precios:${CLAVE_DUENO}@inv-008-db:5432/inversiones?connection_limit=2`],
    ["la misma clave de inv_app", `postgresql://inv_precios:${CLAVE_APP}@inv-008-db:5432/inversiones?connection_limit=2`],
  ];
  for (const [nombre, url] of malasPrecios) {
    it(`con INV_PRECIOS_DATABASE_URL ${nombre}: aborta sin tocar Docker y dice que es por inv_precios`, async () => {
      const { falsos, env } = preparar({ INV_PRECIOS_DATABASE_URL: url });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/inv_precios/);
      expect(r.stderr).not.toContain(CLAVE_PRECIOS);
      expect(sinDocker(falsos)).toEqual([]);
    });
  }
});

describe("sql_rol_precios (SQL puro, sin claves)", () => {
  let sql = "";
  let sinComentarios = "";
  beforeAll(() => {
    sql = sqlRolPrecios();
    sinComentarios = sql.replace(/--.*$/gm, "");
  });

  it("sale tal cual, sin expandir nada (heredoc entre comillas): trae el DO $$ literal", () => {
    expect(sql).toContain("DO $$");
    expect(sql).not.toMatch(/\$\{|\$\(/);
  });

  it("crea inv_precios solo si no existe, NOLOGIN y sin clave; nunca le da LOGIN (eso va solo con su secreto)", () => {
    expect(sinComentarios).toMatch(/IF NOT EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = 'inv_precios'\) THEN\s+CREATE ROLE inv_precios NOLOGIN;/);
    expect(sinComentarios.replace(/NOLOGIN/g, "")).not.toMatch(/LOGIN/);
    expect(sinComentarios).not.toMatch(/PASSWORD/i);
    expect(sinComentarios).not.toMatch(/^\s*\\/m);
  });

  // 4 conexiones: el pool de su URL (connection_limit=2) dos veces, p. ej. precios:actualizar y actualizar-fondo a la
  // vez (revisión de base, M2). Con inv_dueno (5) e inv_app (10) suman 19 de las 30 de la base.
  it("sin superusuario, sin crear bases ni roles, sin replicación, sin BYPASSRLS, NOINHERIT y 4 conexiones", () => {
    expect(sinComentarios).toMatch(/ALTER ROLE inv_precios WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 4;/);
  });

  // Revisión de base del servicio de precios (M3): si el servicio mata a un hijo a mitad (plazo o SIGTERM), su backend
  // no ocupa el CONNECTION LIMIT 4 más de lo que dure su sentencia (60 s) o su transacción quieta (30 s).
  it("topes por sesión del rol: statement_timeout 60s e idle_in_transaction_session_timeout 30s", () => {
    expect(sinComentarios).toMatch(/^ALTER ROLE inv_precios SET statement_timeout = '60s';$/m);
    expect(sinComentarios).toMatch(/^ALTER ROLE inv_precios SET idle_in_transaction_session_timeout = '30s';$/m);
  });

  it("sql_precios_sin_login (sin el secreto) le quita el LOGIN y la clave, también si ya los tenía", () => {
    const r = funcion(SCRIPT, "sql_precios_sin_login", { PATH: process.env.PATH });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("ALTER ROLE inv_precios WITH NOLOGIN PASSWORD NULL;\n");
  });

  it("solo se conecta a la base y usa el esquema: los privilegios de tablas los da privilegios.sql", () => {
    expect(sinComentarios).toMatch(/EXECUTE format\('GRANT CONNECT ON DATABASE %I TO inv_precios', current_database\(\)\);/);
    expect(sinComentarios).toMatch(/GRANT USAGE ON SCHEMA public TO inv_precios;/);
    expect(sinComentarios).not.toMatch(/ALTER DEFAULT PRIVILEGES/);
    expect(sinComentarios).not.toMatch(/GRANT\s+(SELECT|INSERT|UPDATE|DELETE|TRUNCATE|ALL|CREATE|TEMP)/i);
    expect(sinComentarios).not.toMatch(/GRANT\s+inv_/);
  });
});

// ---- E3b-12 · inv_respaldo (el rol del respaldo diario): la línea INV_RESPALDO_DATABASE_URL es OBLIGATORIA (el compose la exige con :?) ----
// A diferencia de inv_precios, inv_ia e inv_alertas, que sin su línea quedan NOLOGIN. El LOGIN llega en dos pasos, como en esos tres: sql_rol_respaldo
// nace NOLOGIN y el ALTER ROLE … WITH LOGIN PASSWORD de la entrada lo fija después. El SQL del rol, en roles-base-respaldo-script.test.ts.
describe("crear-roles-prod.sh · inv_respaldo (línea obligatoria, LOGIN en dos pasos, 7 roles)", () => {
  const sinDocker = (falsos: ReturnType<typeof preparar>["falsos"]) => falsos.llamadas().filter((l) => l[0] === "docker");
  const LOGIN_RESPALDO = "ALTER ROLE inv_respaldo WITH LOGIN PASSWORD :'clave_respaldo';";
  const urlDe = (usuario: string, clave: string) => `postgresql://${usuario}:${clave}@inv-008-db:5432/inversiones?connection_limit=2`;
  const enOrden = (sql: string, trozos: readonly string[]) => {
    const posiciones = trozos.map((trozo) => sql.indexOf(trozo));
    expect(posiciones.every((p) => p >= 0), JSON.stringify(posiciones)).toBe(true);
    expect([...posiciones].sort((a, b) => a - b)).toEqual(posiciones);
  };
  const sqlDe = (nombre: string): string => {
    const r = funcion(SCRIPT, nombre, { PATH: process.env.PATH });
    expect(r.status, `${nombre}: ${r.stderr}`).toBe(0);
    return r.stdout;
  };
  /** Quita la línea del archivo de producción (no la deja vacía: la quita). */
  const sinLinea = (base: string, nombre: string) => {
    const archivo = path.join(base, ".env.inversiones.production");
    const antes = readFileSync(archivo, "utf8");
    expect(antes, `control: ${nombre} debe estar en el archivo ficticio antes de quitarla`).toContain(`${nombre}=`);
    writeFileSync(archivo, antes.split("\n").filter((l) => !l.startsWith(`${nombre}=`)).join("\n"), { mode: 0o600 });
  };

  it("con el archivo ficticio completo: la entrada lleva sql_rol_respaldo, después la clave y el LOGIN, y todo después de inv_lectura; el LOGIN va después de silenciar el registro", async () => {
    const { falsos, stdin, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    const sql = readFileSync(stdin, "utf8");
    enOrden(sql, [
      "ALTER ROLE inv_app PASSWORD :'clave_app';",
      sqlDe("sql_rol_alertas"),
      sqlDe("sql_rol_lectura"),
      sqlDe("sql_rol_respaldo"),
      `\\set clave_respaldo '${CLAVE_RESPALDO_FICTICIA}'`,
      LOGIN_RESPALDO,
      "\\unset clave_respaldo",
      "SELECT 'roles listos: '",
    ]);
    expect(sql.indexOf("SET log_min_error_statement = 'panic';")).toBeLessThan(sql.indexOf("\\set clave_respaldo"));
    expect(sinDocker(falsos)).toHaveLength(2);
  });

  it("el «roles listos» nombra los 7 roles y dice cuáles quedaron sin LOGIN", async () => {
    const { stdin, env } = preparar();
    expect((await correr(SCRIPT, [], env)).status).toBe(0);
    const listos = readFileSync(stdin, "utf8").split("\n").find((l) => l.startsWith("SELECT 'roles listos: '")) ?? "";
    expect(listos).toContain("IN ('inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_lectura', 'inv_respaldo')");
    expect(listos).toMatch(/NOT rolcanlogin THEN ' \(sin LOGIN\)'/);
  });

  it("el aviso dice que crea o actualiza inv_respaldo con su clave por stdin", async () => {
    const { env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/creando o actualizando inv_respaldo/);
  });

  it("la cabecera del script dice que crea los 7 roles, con inv_respaldo", () => {
    const cabecera = leer008("scripts/crear-roles-prod.sh").split("\n").slice(0, 3).join("\n");
    expect(cabecera).toContain("inv_respaldo");
  });

  it("sin la línea INV_RESPALDO_DATABASE_URL: aborta, dice cuál falta, no toca Docker y no arma ninguna entrada", async () => {
    const { base, falsos, stdin, env } = preparar();
    sinLinea(base, "INV_RESPALDO_DATABASE_URL");
    const r = await correr(SCRIPT, [], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/falta INV_RESPALDO_DATABASE_URL/);
    expect(sinDocker(falsos)).toEqual([]);
    expect(existsSync(stdin)).toBe(false);
  });

  it("con la línea vacía o con el marcador <clave> sin llenar: aborta sin tocar Docker", async () => {
    for (const valor of ["", "postgresql://inv_respaldo:<clave>@inv-008-db:5432/inversiones"]) {
      const { falsos, env } = preparar({ INV_RESPALDO_DATABASE_URL: valor });
      const r = await correr(SCRIPT, [], env);
      expect(r.status, `valor «${valor}»`).not.toBe(0);
      expect(r.stderr).toMatch(/inv_respaldo/);
      expect(sinDocker(falsos)).toEqual([]);
    }
  });

  // Ausentes las URL de los otros tres servicios (sus claves quedan vacías), la de respaldo se exige igual y no se compara contra una clave vacía.
  it("con las URL de precios, IA y alertas ausentes, la de respaldo se exige y la entrada lleva su clave", async () => {
    const { falsos, stdin, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/INV_PRECIOS_DATABASE_URL/);
    expect(readFileSync(stdin, "utf8")).toContain(`\\set clave_respaldo '${CLAVE_RESPALDO_FICTICIA}'`);
    expect(sinDocker(falsos)).toHaveLength(2);
  });

  const CLAVE_IA = "1".repeat(64);
  const CLAVE_ALERTAS = "2".repeat(64);
  const igualesA: Array<[string, Record<string, string>, string]> = [
    ["inv_dueno", {}, "b".repeat(64)],
    ["inv_app", {}, "c".repeat(64)],
    ["inv_precios", { INV_PRECIOS_DATABASE_URL: URL_PRECIOS }, CLAVE_PRECIOS],
    ["inv_ia", { INV_IA_DATABASE_URL: urlDe("inv_ia", CLAVE_IA) }, CLAVE_IA],
    ["inv_alertas", { INV_ALERTAS_DATABASE_URL: urlDe("inv_alertas", CLAVE_ALERTAS) }, CLAVE_ALERTAS],
  ];
  for (const [rol, cambios, clave] of igualesA) {
    it(`con la misma clave que ${rol}: aborta sin tocar Docker y dice que inv_respaldo debe tener una clave distinta`, async () => {
      const { falsos, env } = preparar({ ...cambios, INV_RESPALDO_DATABASE_URL: urlDe("inv_respaldo", clave) });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/inv_respaldo debe tener una clave distinta/);
      expect(r.stderr).not.toContain(clave);
      expect(sinDocker(falsos)).toEqual([]);
    });
  }

  const malasRespaldo: Array<[string, string, RegExp]> = [
    ["con otro usuario", urlDe("inv_app", CLAVE_RESPALDO_FICTICIA), /trae otro usuario/],
    ["con una clave de 31 caracteres", urlDe("inv_respaldo", "d".repeat(31)), /32 caracteres o más/],
    ["con otro host", `postgresql://inv_respaldo:${CLAVE_RESPALDO_FICTICIA}@pi-db:5432/inversiones`, /no tiene la forma/],
    ["con otra base", `postgresql://inv_respaldo:${CLAVE_RESPALDO_FICTICIA}@inv-008-db:5432/proteccion_infantil`, /no tiene la forma/],
  ];
  for (const [nombre, url, mensaje] of malasRespaldo) {
    it(`INV_RESPALDO_DATABASE_URL ${nombre}: aborta sin tocar Docker y lo dice`, async () => {
      const { falsos, env } = preparar({ INV_RESPALDO_DATABASE_URL: url });
      const r = await correr(SCRIPT, [], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(mensaje);
      expect(sinDocker(falsos)).toEqual([]);
    });
  }

  it("la clave de inv_respaldo nunca aparece en los argumentos de ningún comando ni en la salida; las llamadas a docker siguen siendo 2", async () => {
    const { falsos, env } = preparar();
    const r = await correr(SCRIPT, [], env);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr).not.toContain(CLAVE_RESPALDO_FICTICIA);
    expect(sinDocker(falsos)).toHaveLength(2);
  });

  // Topes de conexión: 5 + 10 + 4 + 2 + 2 + 2 = 25 de las 30 de la base; un pg_dump serial usa 1 y el tope de 2 deja una de margen.
  it("los topes de la entrada son 5, 10, 4, 2, 2 y 2 (25 de 30), con el de inv_respaldo en 2", async () => {
    const { stdin, env } = preparar();
    expect((await correr(SCRIPT, [], env)).status).toBe(0);
    const sinComentarios = readFileSync(stdin, "utf8").replace(/--.*$/gm, "");
    const topes = [...sinComentarios.matchAll(/ALTER ROLE (inv_\w+) WITH [^;]*CONNECTION LIMIT (\d+)/g)].map((m) => [m[1], Number(m[2])]);
    expect(topes).toEqual([
      ["inv_dueno", 5],
      ["inv_app", 10],
      ["inv_precios", 4],
      ["inv_ia", 2],
      ["inv_alertas", 2],
      ["inv_respaldo", 2],
    ]);
    expect(topes.reduce((suma, [, n]) => suma + (n as number), 0)).toBe(25);
  });

  it("los comentarios del script suman 25 de las 30 y ya no dicen 19, 21 ni 23", () => {
    const script = leer008("scripts/crear-roles-prod.sh");
    expect(script).not.toMatch(/\b(19|21|23) de las 30\b/);
    expect([...script.matchAll(/suman\s+(?:#\s*)?25 de las 30/g)].length).toBeGreaterThanOrEqual(3);
  });
});
