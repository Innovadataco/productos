// desplegar-prod.sh · paso 0 (los roles del archivo de producción se aplican en cada despliegue que migra) y chequeo de inv_respaldo antes de parar la app.
// El paso 0 usa las funciones de crear-roles-prod.sh del clon (source), bajo los candados que el despliegue ya tiene; no corre con --sin-migrar; si falla, sale sin
// parar la app y sin migrar. Aborta ANTES de cambiar nada si un rol con LOGIN hoy quedaría sin LOGIN por una línea ausente del archivo (y dice solo los nombres).
// El SELECT real de inv_respaldo se prueba contra PostgreSQL en tests/integracion/roles-previo-respaldo-local.test.ts; aquí, el flujo con los falsos.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, correr, crearFalsos, crearRepo, entorno, envProduccionFicticio, git, type Llamada } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const COPIAR = [
  "Dockerfile",
  "docker-compose.prod.yml",
  "scripts/produccion-comun.sh",
  "scripts/desplegar-prod.sh",
  "scripts/crear-roles-prod.sh",
  "scripts/crear-roles-prod.sql",
  "scripts/respaldar-base.sh",
  "scripts/medir-memoria.sh",
  "scripts/vigilar-convivencia.sh",
];
const ID = `sha256:${"d".repeat(64)}`;
const checks = JSON.stringify({
  total_count: 2,
  check_runs: [
    { name: "inv-gate", status: "completed", conclusion: "success", completed_at: "2026-11-20T10:00:00Z" },
    { name: "app-008", status: "completed", conclusion: "success", completed_at: "2026-11-20T09:59:00Z" },
  ],
});
// Claves centinela: ninguna debe aparecer jamás en la salida ni en los argumentos de ningún comando.
const CENTINELAS = {
  dueno: "CENTINELAdueno".padEnd(48, "x"),
  app: "CENTINELAapp".padEnd(48, "y"),
  respaldo: "CENTINELArespaldo".padEnd(48, "z"),
  precios: "CENTINELAprecios".padEnd(48, "p"),
  ia: "CENTINELAia".padEnd(48, "i"),
  alertas: "CENTINELAalertas".padEnd(48, "a"),
};
const url = (rol: string, clave: string) => `postgresql://${rol}:${clave}@inv-008-db:5432/inversiones`;
const LINEAS_OPCIONALES = {
  INV_PRECIOS_DATABASE_URL: url("inv_precios", CENTINELAS.precios),
  INV_IA_DATABASE_URL: url("inv_ia", CENTINELAS.ia),
  INV_ALERTAS_DATABASE_URL: url("inv_alertas", CENTINELAS.alertas),
};

function preparar(extra: Record<string, string> = {}, cambiosEnv: Record<string, string> = {}) {
  const repo = crearRepo(COPIAR);
  const base = carpetaTemporal("desplegar-roles");
  envProduccionFicticio(base, {
    INV_DUENO_DATABASE_URL: url("inv_dueno", CENTINELAS.dueno),
    INV_APP_DATABASE_URL: url("inv_app", CENTINELAS.app),
    INV_RESPALDO_DATABASE_URL: url("inv_respaldo", CENTINELAS.respaldo),
    ...cambiosEnv,
  });
  mkdirSync(path.join(base, "respaldos"), { recursive: true });
  const cgroup = path.join(base, "cgroup");
  mkdirSync(path.join(cgroup, "system.slice"), { recursive: true });
  writeFileSync(path.join(cgroup, "system.slice", "memory.events"), "oom 0\noom_kill 0\n");
  const falsos = crearFalsos(base);
  const archivoMem = path.join(base, "meminfo");
  writeFileSync(archivoMem, "MemTotal: 8000000 kB\nMemAvailable: 4000000 kB\nSwapTotal: 4194300 kB\nSwapFree: 2590000 kB\n");
  const stdin = path.join(base, "stdin-psql.txt");
  const env = entorno(falsos, {
    INV_PROYECTO: "inv-008-prueba",
    INV_BASE: base,
    INV_MEMINFO: archivoMem,
    INV_CGROUP: cgroup,
    INV_ESPERA_MEDICION_S: "0",
    FALSO_ID: ID,
    FALSO_SHA: repo.sha,
    FALSO_SALUD: JSON.stringify({ estado: "ok", version: repo.sha }),
    FALSO_SALUD_ARCHIVO: path.join(base, "salud-falsa.json"),
    FALSO_CHECKS: checks,
    FALSO_COMPARE: JSON.stringify({ status: "ahead" }),
    FALSO_RESPALDOS_DIR: path.join(base, "respaldos"),
    FALSO_TAGS: path.join(base, "tags.txt"),
    FALSO_STDIN: stdin,
    ...extra,
  });
  return { repo, base, falsos, env, stdin, script: path.join(repo.dir008, "scripts/desplegar-prod.sh") };
}

const compose = (sub: string, ...mas: string[]) => (l: Llamada) => l[0] === "docker" && l[1] === "compose" && l.includes(sub) && mas.every((m) => l.includes(m));
const esPsql = (l: Llamada) => compose("exec", "psql")(l);
const sqlDe = (l: Llamada) => l[l.indexOf("-c") + 1] ?? "";
/** La entrada de los roles: psql por stdin (sin -c). */
const aplicaRoles = (l: Llamada) => esPsql(l) && !l.includes("-c");
const leeLogin = (l: Llamada) => esPsql(l) && sqlDe(l).includes("rolcanlogin");
const cuentaRoles = (l: Llamada) => esPsql(l) && sqlDe(l).includes("count(*)");
const revisaRespaldo = (l: Llamada) => esPsql(l) && sqlDe(l).includes("pg_auth_members");
const detieneApp = compose("stop", "inv-008-app");
const migra = compose("run", "inv-008-migrador");
const respaldoPrevio = compose("exec", "inv-008-respaldo");
const indice = (ll: Llamada[], p: (l: Llamada) => boolean) => ll.findIndex(p);
const sinClaves = (texto: string) => {
  for (const clave of Object.values(CENTINELAS)) expect(texto).not.toContain(clave);
};
const nadaTocado = (ll: Llamada[]) => {
  expect(ll.some(aplicaRoles), "no se aplicó ninguna sentencia de roles").toBe(false);
  expect(ll.some(detieneApp), "no se detuvo la app").toBe(false);
  expect(ll.some(migra), "no se migró").toBe(false);
  expect(ll.some(respaldoPrevio), "no se hizo el respaldo previo").toBe(false);
};

describe("desplegar-prod.sh · paso 0: los roles se aplican antes de verificar, de parar la app y de migrar", () => {
  it("orden: candados → lectura de LOGIN → aplicación de roles → conteo de roles → chequeo de inv_respaldo → app detenida → respaldo → migrador", async () => {
    const { falsos, env, script } = preparar();
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    const ll = falsos.llamadas();
    const pasos = [
      indice(ll, (l) => l[0] === "flock"),
      indice(ll, compose("up", "inv-008-db", "inv-008-respaldo")),
      indice(ll, leeLogin),
      indice(ll, aplicaRoles),
      indice(ll, cuentaRoles),
      indice(ll, revisaRespaldo),
      indice(ll, detieneApp),
      indice(ll, respaldoPrevio),
      indice(ll, migra),
    ];
    for (const p of pasos) expect(p).toBeGreaterThanOrEqual(0);
    expect([...pasos].sort((a, b) => a - b)).toEqual(pasos);
  });

  it("aplica las claves del archivo de producción por stdin, con el SQL de crear-roles-prod.sql del clon, y ninguna clave sale en argumentos ni en la salida", async () => {
    const { falsos, env, stdin, script } = preparar();
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    const sql = readFileSync(stdin, "utf8");
    expect(sql).toContain(`\\set clave_dueno '${CENTINELAS.dueno}'`);
    expect(sql).toContain("ALTER ROLE inv_app PASSWORD :'clave_app';");
    expect(sql).toContain(`\\set clave_respaldo '${CENTINELAS.respaldo}'`);
    expect(sql).toContain("CREATE ROLE inv_respaldo NOLOGIN");
    sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
  });

  it("no pide los candados una segunda vez: exactamente dos flock en todo el despliegue", async () => {
    const { falsos, env, script } = preparar();
    expect((await correr(script, [ID], env)).status).toBe(0);
    expect(falsos.llamadas().filter((l) => l[0] === "flock")).toHaveLength(2);
  });

  it("los mensajes del paso 0 llevan el rótulo de desplegar-prod, no el de crear-roles-prod", async () => {
    const { env, script } = preparar();
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/\[desplegar-prod\] paso 0/);
    expect(r.stderr).toMatch(/\[desplegar-prod\] creando o actualizando inv_respaldo/);
    expect(r.stderr).not.toContain("[crear-roles-prod]");
  });

  it("con --sin-migrar (la reversa) no corre el paso 0 ni el chequeo de inv_respaldo: solo el conteo de roles de siempre", async () => {
    const { repo, base, falsos, env, script } = preparar({ FALSO_PROBLEMAS_RESPALDO: "inv_respaldo es miembro de pg_read_all_data (lee toda la base)", FALSO_ROLES_CON_LOGIN: "inv_ia\\n" });
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${repo.sha}\n`);
    writeFileSync(path.join(base, "estado", "imagen-actual"), `${ID}\n`);
    const r = await correr(script, [ID, "--sin-migrar"], env);
    expect(r.status, r.stderr).toBe(0);
    const ll = falsos.llamadas();
    expect(ll.some(aplicaRoles)).toBe(false);
    expect(ll.some(leeLogin)).toBe(false);
    expect(ll.some(revisaRespaldo)).toBe(false);
    expect(ll.some(cuentaRoles), "el chequeo de n roles sigue en ambos modos").toBe(true);
    expect(existsSync(path.join(base, "stdin-psql.txt"))).toBe(false);
  });

  it("con --sin-migrar el chequeo n=3 sigue abortando si faltan roles", async () => {
    const { repo, base, env, script } = preparar({ FALSO_ROLES: "2" });
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${repo.sha}\n`);
    writeFileSync(path.join(base, "estado", "imagen-actual"), `${ID}\n`);
    const r = await correr(script, [ID, "--sin-migrar"], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/faltan los roles/);
  });

  it("si la aplicación de los roles falla, sale sin DEPLOY VERIFICADO, sin parar la app, sin respaldo y sin migrar", async () => {
    const { falsos, env, script } = preparar({ FALSO_PSQL_RC: "1" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    const ll = falsos.llamadas();
    expect(ll.some(aplicaRoles), "control: sí intentó aplicar los roles").toBe(true);
    expect(ll.some(detieneApp)).toBe(false);
    expect(ll.some(migra)).toBe(false);
    expect(ll.some(respaldoPrevio)).toBe(false);
    expect(ll.some(cuentaRoles), "no llegó a verificar_roles").toBe(false);
  });

  it("una clave mal formada en el archivo de producción aborta en el paso 0 sin ninguna sentencia de roles ni parar la app", async () => {
    const { falsos, env, script } = preparar({}, { INV_APP_DATABASE_URL: "postgresql://inv_app:corta@inv-008-db:5432/inversiones" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    nadaTocado(falsos.llamadas());
    sinClaves(r.stdout + r.stderr);
  });
});

describe("desplegar-prod.sh · paso 0: no deja sin LOGIN a un rol que hoy lo tiene", () => {
  it("un opcional con LOGIN hoy y sin línea en el archivo: aborta, nombra el rol, no cambia nada y no imprime ninguna clave", async () => {
    const { falsos, env, script } = preparar({ FALSO_ROLES_CON_LOGIN: "inv_precios\\n" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    expect(r.stderr).toMatch(/dejaría sin LOGIN a: inv_precios\./);
    const ll = falsos.llamadas();
    expect(ll.some(leeLogin), "control: sí leyó los LOGIN").toBe(true);
    nadaTocado(ll);
    sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
  });

  it("varios roles afectados: los nombra a todos, solo a los que no traen línea", async () => {
    const { falsos, env, script } = preparar(
      { FALSO_ROLES_CON_LOGIN: "inv_alertas\\ninv_app\\ninv_dueno\\ninv_ia\\ninv_precios\\ninv_respaldo\\n" },
      { INV_ALERTAS_DATABASE_URL: LINEAS_OPCIONALES.INV_ALERTAS_DATABASE_URL },
    );
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/dejaría sin LOGIN a: inv_ia, inv_precios\./);
    expect(r.stderr).not.toMatch(/dejaría sin LOGIN a:[^.]*inv_(alertas|app|dueno|respaldo)/);
    nadaTocado(falsos.llamadas());
    sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
  });

  it("inv_respaldo con la línea vacía en el archivo (y LOGIN hoy): aborta sin cambiar nada y sin imprimir claves", async () => {
    const { falsos, env, script } = preparar({ FALSO_ROLES_CON_LOGIN: "inv_respaldo\\n" }, { INV_RESPALDO_DATABASE_URL: "" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/inv_respaldo/);
    nadaTocado(falsos.llamadas());
    sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
  });

  it("sin LOGIN previo en ningún rol, la ausencia de las líneas opcionales pasa (los crea NOLOGIN, como siempre)", async () => {
    const { env, stdin, script } = preparar({ FALSO_ROLES_CON_LOGIN: "" });
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(stdin, "utf8")).toContain("ALTER ROLE inv_precios WITH NOLOGIN PASSWORD NULL;");
  });

  it("con LOGIN hoy y con su línea en el archivo, pasa y le reescribe la clave", async () => {
    const { env, stdin, script } = preparar({ FALSO_ROLES_CON_LOGIN: "inv_alertas\\ninv_app\\ninv_dueno\\ninv_ia\\ninv_precios\\ninv_respaldo\\n" }, LINEAS_OPCIONALES);
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    const sql = readFileSync(stdin, "utf8");
    expect(sql).toContain("ALTER ROLE inv_precios WITH LOGIN PASSWORD :'clave_precios';");
    expect(sql).toContain("ALTER ROLE inv_ia WITH LOGIN PASSWORD :'clave_ia';");
    expect(sql).toContain("ALTER ROLE inv_alertas WITH LOGIN PASSWORD :'clave_alertas';");
  });

  it("si no puede leer qué roles tienen LOGIN, aborta sin cambiar nada (falla cerrado)", async () => {
    const { falsos, env, script } = preparar({ FALSO_PSQL_LOGIN_RC: "1" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no pude leer qué roles tienen LOGIN/);
    nadaTocado(falsos.llamadas());
  });
});

describe("desplegar-prod.sh · verificar_roles: inv_respaldo listo ANTES de parar la app y de migrar", () => {
  const casos: Array<[string, string]> = [
    ["inv_respaldo ausente", "inv_respaldo no existe"],
    ["miembro de pg_read_all_data", "inv_respaldo es miembro de pg_read_all_data (lee toda la base)"],
    ["miembro de otro rol", "inv_respaldo es miembro del rol inv_otro"],
    ["falta SELECT en una tabla", "a inv_respaldo le falta SELECT en la tabla public.alerta"],
    ["falta SELECT en una secuencia", "a inv_respaldo le falta SELECT en la secuencia public.alerta_id_seq"],
  ];
  for (const [nombre, problema] of casos) {
    it(`${nombre}: aborta sin parar la app ni migrar, y el mensaje dice qué falta`, async () => {
      const { falsos, env, script } = preparar({ FALSO_PROBLEMAS_RESPALDO: `${problema}\\n` });
      const r = await correr(script, [ID], env);
      expect(r.status).not.toBe(0);
      expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
      expect(r.stderr).toContain(problema);
      expect(r.stderr).toMatch(/crear-roles-prod\.sh/);
      const ll = falsos.llamadas();
      expect(ll.some(revisaRespaldo), "control: sí hizo el chequeo").toBe(true);
      expect(ll.some(detieneApp)).toBe(false);
      expect(ll.some(migra)).toBe(false);
      expect(ll.some(respaldoPrevio)).toBe(false);
    });
  }

  it("varios problemas: el mensaje los trae todos", async () => {
    const { env, script } = preparar({ FALSO_PROBLEMAS_RESPALDO: "inv_respaldo es miembro del rol inv_otro\\na inv_respaldo le falta SELECT en la tabla public.x\\n" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("inv_respaldo es miembro del rol inv_otro; a inv_respaldo le falta SELECT en la tabla public.x");
  });

  it("si la revisión de inv_respaldo falla (psql con error), no se migra (falla cerrado)", async () => {
    const { falsos, env, script } = preparar({ FALSO_PSQL_RESPALDO_RC: "1" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no pude revisar los permisos de inv_respaldo/);
    const ll = falsos.llamadas();
    expect(ll.some(detieneApp)).toBe(false);
    expect(ll.some(migra)).toBe(false);
  });

  it("sin problemas, el despliegue sigue (control positivo)", async () => {
    const { env, script } = preparar({ FALSO_PROBLEMAS_RESPALDO: "" });
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/DEPLOY VERIFICADO/);
  });

  it("el SELECT es de solo lectura, fija el search_path, mira privilegio efectivo y no lee pg_authid", async () => {
    const { falsos, env, script } = preparar();
    expect((await correr(script, [ID], env)).status).toBe(0);
    const consulta = falsos.llamadas().find(revisaRespaldo);
    expect(consulta).toBeDefined();
    const sql = sqlDe(consulta!);
    expect(sql).toMatch(/^SET search_path = pg_catalog, pg_temp;/);
    for (const necesario of ["pg_auth_members", "pg_read_all_data", "has_table_privilege", "has_sequence_privilege", "'public'::regnamespace"]) expect(sql).toContain(necesario);
    expect(sql).not.toMatch(/pg_authid/);
    expect(sql.replace(/^SET search_path[^;]*;/, "")).not.toMatch(/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|GRANT|REVOKE|TRUNCATE)\b/i);
  });
});

// Vuelta 2: transacción, guarda dentro del SQL, xtrace, search_path, vuelta atrás con un sha anterior corriendo y el hueco «el paso 0 corrió y el chequeo falla».
describe("desplegar-prod.sh · paso 0, vuelta 2", () => {
  const sqlConsultas = (ll: Llamada[]) => ll.filter((l) => esPsql(l) && l.includes("-c")).map(sqlDe);

  it("la entrada de los roles va en UNA transacción: BEGIN; antes de todo cambio, la guarda de LOGIN primero y COMMIT; al final", async () => {
    const { env, stdin, script } = preparar();
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    const sql = readFileSync(stdin, "utf8");
    expect(sql.match(/^BEGIN;$/gm)).toHaveLength(1);
    expect(sql.match(/^COMMIT;$/gm)).toHaveLength(1);
    expect(sql.indexOf("BEGIN;")).toBeLessThan(sql.indexOf("dejaría sin LOGIN"));
    expect(sql.indexOf("dejaría sin LOGIN")).toBeLessThan(sql.indexOf("CREATE ROLE inv_dueno"));
    expect(sql.indexOf("COMMIT;")).toBeGreaterThan(sql.indexOf("ALTER ROLE inv_respaldo WITH LOGIN PASSWORD"));
  });

  it("las dos consultas de solo lectura de los roles (conteo y LOGIN) fijan el search_path", async () => {
    const { falsos, env, script } = preparar();
    expect((await correr(script, [ID], env)).status).toBe(0);
    const consultas = sqlConsultas(falsos.llamadas());
    const conteo = consultas.find((q) => q.includes("count(*)"));
    const login = consultas.find((q) => q.includes("rolcanlogin"));
    expect(conteo).toMatch(/^SET search_path = pg_catalog, pg_temp; SELECT count\(\*\) FROM pg_roles WHERE rolname IN \('inv_dueno', 'inv_app', 'inv_respaldo'\)$/);
    expect(login).toMatch(/^SET search_path = pg_catalog, pg_temp; SELECT rolname FROM pg_roles WHERE rolcanlogin AND/);
  });

  it("el conteo n=3 sigue mordiendo con el search_path (1 de 3 roles aborta)", async () => {
    const { env, script } = preparar({ FALSO_ROLES: "1" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/faltan los roles inv_dueno, inv_app e inv_respaldo/);
  });

  it("los avisos del paso 0 hablan en condicional («quedaría»), no «queda sin LOGIN»", async () => {
    const { env, script } = preparar();
    const r = await correr(script, [ID], env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toMatch(/inv_precios quedaría sin LOGIN y sin clave/);
    expect(r.stderr).not.toMatch(/queda sin LOGIN/);
  });

  describe("xtrace: el paso 0 se niega a correr con bash -x o SHELLOPTS=xtrace", () => {
    const casos: Array<[string, (script: string, env: ReturnType<typeof preparar>["env"]) => Promise<Awaited<ReturnType<typeof correr>>>]> = [
      ["bash -x", (script, env) => correr("-x", [script, ID], env)],
      ["SHELLOPTS=xtrace", (script, env) => correr(script, [ID], { ...env, SHELLOPTS: "xtrace" })],
    ];
    for (const [nombre, lanzar] of casos) {
      it(`${nombre}: aborta con el mensaje, sin leer ni imprimir claves y sin tocar roles, app ni migración`, async () => {
        const { falsos, env, script } = preparar({}, {});
        const r = await lanzar(script, env);
        expect(r.status).not.toBe(0);
        expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
        expect(r.stderr).toMatch(/el paso 0 maneja las claves de los roles y no corre con xtrace/);
        nadaTocado(falsos.llamadas());
        // Con xtrace activo NINGUNA clave sale en la traza: avisar_pool_app (anterior al paso 0) silencia el xtrace mientras maneja la URL de la app.
        sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
      });
    }

    it("el aviso del pool de la app (anterior al paso 0) sigue saliendo con xtrace, y el xtrace sigue activo después (se restaura)", async () => {
      const { falsos, env, script } = preparar({}, { INV_APP_DATABASE_URL: `${url("inv_app", CENTINELAS.app)}?connection_limit=99` });
      const r = await correr("-x", [script, ID], env);
      expect(r.stderr).toMatch(/la URL de la app no trae un único connection_limit/);
      // El xtrace volvió: después del aviso aún hay líneas de traza (el paso 0 llega a su guarda de xtrace, que se ve en la traza).
      expect(r.stderr).toMatch(/\+ \[\[ .*x.* != \*x\* \]\]/);
      sinClaves(readFileSync(falsos.registro, "utf8") + r.stdout + r.stderr);
    });

    it("sin xtrace el aviso del pool no cambia (control)", async () => {
      const { env, script } = preparar({}, { INV_APP_DATABASE_URL: `${url("inv_app", CENTINELAS.app)}?connection_limit=99` });
      const r = await correr(script, [ID], env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toMatch(/la URL de la app no trae un único connection_limit/);
      expect(r.stderr).not.toMatch(/^\+/m);
    });

    it("sin xtrace (control positivo) el mismo despliegue pasa", async () => {
      const { env, script } = preparar();
      expect((await correr(script, [ID], env)).status).toBe(0);
    });

    it("con --sin-migrar el xtrace no estorba (el paso 0 no corre)", async () => {
      const { repo, base, env, script } = preparar();
      mkdirSync(path.join(base, "estado"), { recursive: true });
      writeFileSync(path.join(base, "estado", "sha-actual"), `${repo.sha}\n`);
      writeFileSync(path.join(base, "estado", "imagen-actual"), `${ID}\n`);
      const r = await correr(script, [ID, "--sin-migrar"], { ...env, SHELLOPTS: "xtrace" });
      expect(r.status, r.stderr.slice(-500)).toBe(0);
    });
  });

  describe("abort del paso 0 con un sha anterior corriendo: la vuelta atrás vuelve a levantar su imagen (los roles no cambian)", () => {
    /** Un clon con un sha anterior (el que corre) y uno nuevo (la imagen a desplegar). */
    function conShaAnterior(extra: Record<string, string>) {
      const p = preparar(extra);
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "segundo"]);
      const nuevo = git(p.repo.dir, ["rev-parse", "HEAD"]);
      mkdirSync(path.join(p.base, "estado"), { recursive: true });
      writeFileSync(path.join(p.base, "estado", "sha-actual"), `${p.repo.sha}\n`);
      writeFileSync(path.join(p.base, "estado", "imagen-actual"), `sha256:${"a".repeat(64)}\n`);
      return { ...p, viejo: p.repo.sha, nuevo, env: { ...p.env, FALSO_SHA: nuevo, FALSO_SALUD: JSON.stringify({ estado: "ok", version: nuevo }) } };
    }

    it("el abort por LOGIN dice «no se cambió ningún rol» (no «nada»), hace la vuelta atrás y no toca roles, app ni migración", async () => {
      const { base, falsos, env, script, viejo } = conShaAnterior({ FALSO_ROLES_CON_LOGIN: "inv_precios\\n" });
      const r = await correr(script, [ID], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/dejaría sin LOGIN a: inv_precios\./);
      expect(r.stderr).toContain("No se cambió ningún rol");
      expect(r.stderr).not.toMatch(/No se cambió nada/);
      expect(r.stderr).toMatch(/vuelta atrás: levantando de nuevo la imagen que corría/);
      expect(r.stderr).toMatch(/vuelta atrás hecha/);
      const ll = falsos.llamadas();
      nadaTocado(ll);
      const ups = readFileSync(path.join(base, "tags.txt"), "utf8").trim().split("\n");
      expect(ups.at(-1)).toMatch(new RegExp(`^up ${viejo} .*inv-008-app`));
      expect(readFileSync(path.join(base, "estado", "sha-actual"), "utf8").trim()).toBe(viejo);
    });

    it("sin sha anterior (primer despliegue) el mismo abort no hace vuelta atrás", async () => {
      const { base, env, script } = preparar({ FALSO_ROLES_CON_LOGIN: "inv_precios\\n" });
      const r = await correr(script, [ID], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).not.toMatch(/vuelta atrás: levantando/);
      const ups = readFileSync(path.join(base, "tags.txt"), "utf8").trim().split("\n");
      expect(ups.every((l) => !l.includes("inv-008-app"))).toBe(true);
    });
  });

  it("el paso 0 corrió (roles aplicados) y verificar_roles --migrando falla: aborta sin parar la app, sin respaldo previo y sin migrar", async () => {
    const { falsos, env, script } = preparar({ FALSO_PROBLEMAS_RESPALDO: "a inv_respaldo le falta SELECT en la tabla public.alerta\\n" });
    const r = await correr(script, [ID], env);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    const ll = falsos.llamadas();
    const aplicada = indice(ll, aplicaRoles);
    const chequeo = indice(ll, revisaRespaldo);
    expect(aplicada, "control: el paso 0 sí aplicó los roles").toBeGreaterThanOrEqual(0);
    expect(chequeo).toBeGreaterThan(aplicada);
    expect(ll.some(detieneApp)).toBe(false);
    expect(ll.some(respaldoPrevio)).toBe(false);
    expect(ll.some(migra)).toBe(false);
    expect(r.stderr).toMatch(/inv_respaldo no está listo para el respaldo previo/);
  });
});
