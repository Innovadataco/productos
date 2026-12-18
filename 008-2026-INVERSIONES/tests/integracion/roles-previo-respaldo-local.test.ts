// Paso 0 del despliegue contra PostgreSQL, todo en ROLLBACK:
//  (1) verificar_roles --migrando: el SELECT REAL de sql_problemas_respaldo (scripts/desplegar-prod.sh), leído del guion y corrido tal cual. Dice qué le falta o le sobra
//      a inv_respaldo ANTES de parar la app y de migrar: no existe, es miembro de pg_read_all_data o de cualquier rol, o no tiene SELECT (efectivo) sobre alguna tabla,
//      vista, vista materializada, tabla foránea o secuencia de public. Verificación MÍNIMA; solo lectura.
//  (2) la consulta de LOGIN del aviso temprano: sql_roles_con_login (scripts/crear-roles-prod.sh), con roles creados con y sin LOGIN.
//  (3) la atomicidad de la entrada del paso 0 (generar_entrada_psql --transaccion): el TEXTO real de la entrada, sin los metacomandos de psql, corrido dentro de un SAVEPOINT en
//      lugar de BEGIN/COMMIT (la prueba ya vive en una transacción que se deshace y un COMMIT de verdad la confirmaría). Un RAISE de sql_rol_respaldo, al final, deja la base como
//      estaba, y la guarda de LOGIN (primera sentencia) corta antes de cambiar nada. LÍMITE: no es psql real (no se prueba que ON_ERROR_STOP corte la sesión ni que psql cierre la
//      transacción abierta al salir); eso es semántica de psql, y con un COMMIT de verdad se cambiarían roles reales del clúster.
//
// Base: SOLO *_test y superusuario. Todo dentro de BEGIN … ROLLBACK (CREATE ROLE, GRANT y REVOKE son transaccionales): no queda ni un rol ni un permiso, y cada caso
// compara pg_roles y pg_auth_members antes y después. Solo nombres ficticios.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { carpetaTemporal, crearFalsos, entorno, envProduccionFicticio, funcion, ruta008 } from "../unit/produccion/falsos";

const db = new PrismaClient();

class Deshacer extends Error {}
type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

const SQL = (() => {
  const r = funcion(ruta008("scripts/desplegar-prod.sh"), "sql_problemas_respaldo", { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`sql_problemas_respaldo: ${r.stderr}`);
  return r.stdout;
})();
// psql -c las corre juntas; Prisma, de a una: la primera es el SET search_path.
const [SET_PATH, CONSULTA] = (() => {
  const i = SQL.indexOf(";");
  return [SQL.slice(0, i), SQL.slice(i + 1)] as const;
})();
const TABLA = "t_previo_ficticia";
const SECUENCIA = "s_previo_ficticia";

async function problemas(tx: Tx): Promise<string[]> {
  await tx.$executeRawUnsafe(SET_PATH);
  try {
    return (await tx.$queryRawUnsafe<{ problema: string }[]>(`SELECT * FROM (${CONSULTA.trim().replace(/;$/, "")}) q(problema)`)).map((f) => f.problema);
  } finally {
    await tx.$executeRawUnsafe("RESET search_path");
  }
}

/** Un inv_respaldo como el del diseño (sin membresías y con SELECT sobre todo public), más una tabla y una secuencia propias de la prueba. */
async function respaldoEnRegla(tx: Tx): Promise<void> {
  await tx.$executeRawUnsafe("CREATE ROLE inv_respaldo NOLOGIN");
  await tx.$executeRawUnsafe(`CREATE TABLE public.${TABLA} (id integer)`);
  await tx.$executeRawUnsafe(`CREATE SEQUENCE public.${SECUENCIA}`);
  await tx.$executeRawUnsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_respaldo");
  await tx.$executeRawUnsafe("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO inv_respaldo");
}

const instantanea = async (): Promise<string> =>
  JSON.stringify(
    await db.$queryRawUnsafe(
      `SELECT (SELECT array_agg(rolname ORDER BY rolname) FROM pg_roles) AS roles,
              (SELECT array_agg(roleid::text || ':' || member::text ORDER BY roleid, member) FROM pg_auth_members) AS membresias`,
    ),
  );

async function enRollback(pasos: (tx: Tx) => Promise<void>): Promise<void> {
  const antes = await instantanea();
  try {
    await db.$transaction(
      async (tx) => {
        await pasos(tx as unknown as Tx);
        throw new Deshacer();
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  expect(await instantanea(), "pg_roles o pg_auth_members quedaron distintos").toBe(antes);
}

// Los roles son del clúster: si alguno de los seis ya existe (otro agente, otra prueba), estas pruebas se OMITEN en vez de fallar o de pisarlo.
let omitir = "";
beforeAll(async () => {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
  const previos = await db.$queryRawUnsafe<{ rolname: string }[]>(
    "SELECT rolname FROM pg_roles WHERE rolname IN ('inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_respaldo', 'inv_lectura', 'inv_t_otro', 'inv_t_extra') ORDER BY rolname",
  );
  if (previos.length > 0) omitir = `ya existen en el clúster: ${previos.map((r) => r.rolname).join(", ")}`;
});
afterAll(async () => {
  await db.$disconnect();
});

/** Como `it`, pero se omite si el clúster ya tiene alguno de los roles de la prueba. */
const prueba = (nombre: string, cuerpo: () => Promise<void>) =>
  it(nombre, async (ctx) => {
    if (omitir) ctx.skip();
    await cuerpo();
  });

describe("sql_problemas_respaldo en PostgreSQL real, todo en ROLLBACK", () => {
  prueba("inv_respaldo en regla: ningún problema (control positivo)", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      expect(await problemas(tx)).toEqual([]);
    });
  });

  prueba("inv_respaldo ausente: lo dice, y nada más", async () => {
    await enRollback(async (tx) => {
      expect(await problemas(tx)).toEqual(["inv_respaldo no existe"]);
    });
  });

  prueba("miembro de pg_read_all_data: lo nombra", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      await tx.$executeRawUnsafe("GRANT pg_read_all_data TO inv_respaldo");
      expect(await problemas(tx)).toEqual(["inv_respaldo es miembro de pg_read_all_data (lee toda la base)"]);
    });
  });

  prueba("miembro de otro rol cualquiera: nombra ese rol", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_otro NOLOGIN");
      await tx.$executeRawUnsafe("GRANT inv_t_otro TO inv_respaldo");
      expect(await problemas(tx)).toEqual(["inv_respaldo es miembro del rol inv_t_otro"]);
    });
  });

  prueba("sin SELECT en una tabla: nombra la tabla; sin SELECT en una secuencia: nombra la secuencia", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      await tx.$executeRawUnsafe(`REVOKE SELECT ON public.${TABLA} FROM inv_respaldo`);
      expect(await problemas(tx)).toEqual([`a inv_respaldo le falta SELECT en la tabla public.${TABLA}`]);
      await tx.$executeRawUnsafe(`GRANT SELECT ON public.${TABLA} TO inv_respaldo`);
      await tx.$executeRawUnsafe(`REVOKE SELECT ON SEQUENCE public.${SECUENCIA} FROM inv_respaldo`);
      expect(await problemas(tx)).toEqual([`a inv_respaldo le falta SELECT en la secuencia public.${SECUENCIA}`]);
    });
  });

  prueba("una vista o una vista materializada sin SELECT cuentan como faltantes (relkind v, m)", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      await tx.$executeRawUnsafe("CREATE VIEW public.v_previo_ficticia AS SELECT 1 AS uno");
      await tx.$executeRawUnsafe("CREATE MATERIALIZED VIEW public.m_previo_ficticia AS SELECT 1 AS uno");
      expect((await problemas(tx)).sort()).toEqual([
        "a inv_respaldo le falta SELECT en la tabla public.m_previo_ficticia",
        "a inv_respaldo le falta SELECT en la tabla public.v_previo_ficticia",
      ]);
      await tx.$executeRawUnsafe("GRANT SELECT ON public.v_previo_ficticia, public.m_previo_ficticia TO inv_respaldo");
      expect(await problemas(tx)).toEqual([]);
    });
  });

  prueba("una tabla creada después del GRANT (sin default privileges) cuenta como faltante", async () => {
    await enRollback(async (tx) => {
      await respaldoEnRegla(tx);
      await tx.$executeRawUnsafe("CREATE TABLE public.t_previo_nueva (id integer)");
      expect(await problemas(tx)).toEqual(["a inv_respaldo le falta SELECT en la tabla public.t_previo_nueva"]);
    });
  });

  prueba("SELECT efectivo por PUBLIC cuenta (privilegio efectivo, no la ACL propia del rol)", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE ROLE inv_respaldo NOLOGIN");
      await tx.$executeRawUnsafe(`CREATE TABLE public.${TABLA} (id integer)`);
      await tx.$executeRawUnsafe(`CREATE SEQUENCE public.${SECUENCIA}`);
      expect((await problemas(tx)).length).toBeGreaterThan(0);
      await tx.$executeRawUnsafe("GRANT SELECT ON ALL TABLES IN SCHEMA public TO PUBLIC");
      await tx.$executeRawUnsafe("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO PUBLIC");
      expect(await problemas(tx)).toEqual([]);
    });
  });

  it("no lee pg_authid: el SQL no la nombra", () => {
    expect(SQL).not.toMatch(/pg_authid/);
  });
});

// ── (2) La consulta de LOGIN del aviso temprano (sql_roles_con_login) ───────────────────────────────────────────────────────────────────────────────────────────────

const SCRIPT_ROLES = ruta008("scripts/crear-roles-prod.sh");
const SQL_LOGIN = (() => {
  const r = funcion(SCRIPT_ROLES, "sql_roles_con_login", { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`sql_roles_con_login: ${r.stderr}`);
  return r.stdout;
})();
const [SET_LOGIN, CONSULTA_LOGIN] = (() => {
  const i = SQL_LOGIN.indexOf(";");
  return [SQL_LOGIN.slice(0, i), SQL_LOGIN.slice(i + 1).trim().replace(/;$/, "")] as const;
})();

describe("sql_roles_con_login en PostgreSQL real, todo en ROLLBACK", () => {
  prueba("devuelve solo los roles de los seis CON LOGIN, ordenados; ni los NOLOGIN ni otros con LOGIN", async () => {
    await enRollback(async (tx) => {
      for (const rol of ["inv_dueno", "inv_precios", "inv_ia", "inv_respaldo"]) await tx.$executeRawUnsafe(`CREATE ROLE ${rol} LOGIN`);
      for (const rol of ["inv_app", "inv_alertas", "inv_lectura"]) await tx.$executeRawUnsafe(`CREATE ROLE ${rol} NOLOGIN`);
      await tx.$executeRawUnsafe("CREATE ROLE inv_t_otro LOGIN"); // con LOGIN pero fuera de los seis
      await tx.$executeRawUnsafe(SET_LOGIN);
      const filas = await tx.$queryRawUnsafe<{ rolname: string }[]>(CONSULTA_LOGIN);
      expect(filas.map((f) => f.rolname)).toEqual(["inv_dueno", "inv_ia", "inv_precios", "inv_respaldo"]);
      // Cada uno de los seis, uno a uno: el único con LOGIN es el que sale (ni uno falta en la lista del IN).
      for (const rol of ["inv_dueno", "inv_app", "inv_precios", "inv_ia", "inv_alertas", "inv_respaldo"]) {
        for (const otro of ["inv_dueno", "inv_app", "inv_precios", "inv_ia", "inv_alertas", "inv_respaldo"]) {
          await tx.$executeRawUnsafe(`ALTER ROLE ${otro} ${otro === rol ? "LOGIN" : "NOLOGIN"}`);
        }
        expect((await tx.$queryRawUnsafe<{ rolname: string }[]>(CONSULTA_LOGIN)).map((f) => f.rolname), rol).toEqual([rol]);
      }
    });
  });

  prueba("sin ningún rol (primera instalación): ninguna fila", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe(SET_LOGIN);
      expect(await tx.$queryRawUnsafe(CONSULTA_LOGIN)).toEqual([]);
    });
  });
});

// ── (3) La entrada del paso 0 (generar_entrada_psql --transaccion): atomicidad y guarda de LOGIN ─────────────────────────────────────────────────────────────────────

/** El texto REAL de la entrada del paso 0, generado por el guion con un archivo de producción ficticio (`cambios` lo ajusta). */
function entradaDelPaso0(cambios: Record<string, string> = {}): string {
  const base = carpetaTemporal("roles-integracion");
  envProduccionFicticio(base, cambios);
  const env = entorno(crearFalsos(base), { INV_PROYECTO: "inv-008-prueba", INV_BASE: base });
  const r = funcion(
    SCRIPT_ROLES,
    "preparar_entorno; revisar_arbol; armar_compose --sin-respaldos; validar_claves_roles --sin-bajar-login; generar_entrada_psql --transaccion",
    env,
  );
  if (r.status !== 0) throw new Error(`entrada del paso 0: ${r.stderr}`);
  return r.stdout;
}

/** La entrada como SQL que Prisma puede correr: sin metacomandos de psql, las claves puestas, y BEGIN/COMMIT hechos SAVEPOINT/RELEASE (el COMMIT de verdad confirmaría roles). */
function comoSqlEjecutable(entrada: string): string {
  const claves = new Map<string, string>();
  const lineas: string[] = [];
  for (const l of entrada.split("\n")) {
    const m = /^\\set (clave_\w+) '(.*)'$/.exec(l);
    if (m) {
      claves.set(m[1]!, m[2]!);
      continue;
    }
    if (l.startsWith("\\")) continue;
    if (l === "BEGIN;") lineas.push("SAVEPOINT entrada;");
    else if (l === "COMMIT;") lineas.push("RELEASE SAVEPOINT entrada;");
    else if (!l.startsWith("SELECT 'roles listos")) lineas.push(l);
  }
  return lineas.join("\n").replace(/:'(clave_\w+)'/g, (_, n: string) => `'${claves.get(n)}'`);
}

/** Corre la entrada como lo haría psql con ON_ERROR_STOP: si una sentencia falla, devuelve su mensaje y la sesión «se cierra» (ROLLBACK de la transacción abierta). */
async function aplicarEntrada(tx: Tx, entrada: string): Promise<string | null> {
  try {
    for (const sentencia of sentencias(comoSqlEjecutable(entrada))) await tx.$executeRawUnsafe(sentencia);
    return null;
  } catch (e) {
    const mensaje = (e as { meta?: { message?: string } }).meta?.message ?? (e instanceof Error ? e.message : String(e));
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT entrada"); // si la entrada ya hubiera confirmado (COMMIT antes del fallo), este savepoint ya no existe y la prueba cae
    return mensaje;
  }
}

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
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

const ROLES_DE_LA_ENTRADA = "('inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_lectura', 'inv_respaldo')";
const cuantosRoles = async (tx: Tx): Promise<number> =>
  Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM pg_roles WHERE rolname IN ${ROLES_DE_LA_ENTRADA}`))[0]!.n);

describe("la entrada del paso 0 (--transaccion) en PostgreSQL real, todo en ROLLBACK", () => {
  prueba("control positivo: la entrada completa se aplica y deja los 7 roles", async () => {
    await enRollback(async (tx) => {
      expect(await aplicarEntrada(tx, entradaDelPaso0())).toBeNull();
      expect(await cuantosRoles(tx)).toBe(7);
    });
  });

  prueba("el RAISE de sql_rol_respaldo, al final, revierte TODO lo anterior: no queda ningún rol (ni inv_lectura, ni las claves de inv_dueno e inv_app)", async () => {
    await enRollback(async (tx) => {
      // Un INSERT dado a PUBLIC en una tabla: inv_respaldo lo heredaría (privilegio efectivo de más) y el bloque de sql_rol_respaldo corta, ya al final de la entrada.
      await tx.$executeRawUnsafe("CREATE TABLE public.t_atomica_ficticia (id integer)");
      await tx.$executeRawUnsafe("GRANT INSERT ON public.t_atomica_ficticia TO PUBLIC");
      const mensaje = await aplicarEntrada(tx, entradaDelPaso0());
      expect(mensaje).toMatch(/privilegio efectivo de más/);
      expect(await cuantosRoles(tx), "ni un rol de la entrada quedó creado").toBe(0);
    });
  });

  prueba("la guarda de LOGIN corta primero: un rol sin línea que hoy tiene LOGIN aborta, con SOLO su nombre, y no queda ningún rol de la entrada", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE ROLE inv_precios LOGIN"); // el archivo de prueba no trae INV_PRECIOS_DATABASE_URL
      const mensaje = await aplicarEntrada(tx, entradaDelPaso0());
      expect(mensaje).toMatch(/el despliegue dejaría sin LOGIN a: inv_precios\. El archivo de producción no trae su línea\. No se cambió ningún rol/);
      expect(mensaje).not.toMatch(/inv_ia|inv_alertas|inv_dueno|inv_respaldo|PASSWORD|clave/i);
      expect(await cuantosRoles(tx), "solo queda el inv_precios que puso la prueba").toBe(1);
    });
  });

  prueba("la guarda deja pasar a un rol sin línea que HOY no tiene LOGIN (y la entrada lo deja NOLOGIN)", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("CREATE ROLE inv_precios NOLOGIN");
      expect(await aplicarEntrada(tx, entradaDelPaso0())).toBeNull();
      expect(await cuantosRoles(tx)).toBe(7);
    });
  });
});
