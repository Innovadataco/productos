// Lo que inv_app, inv_lectura y los servicios (inv_ia, inv_precios, inv_alertas) pueden hacer con simulacion_guardada (D-038, R1) en la base
// de PRUEBAS (Mac y CI), sin crear roles: son globales del clúster y el del Mac tiene la base de trabajo. Un rol predefinido sin privilegios
// de tablas recibe EXACTAMENTE los GRANT que docker/migrador/privilegios.sql le da al rol real (leídos del archivo, sin comentarios), y un
// cliente de UNA conexión hace SET ROLE. La prueba con los roles reales y el archivo entero es tests/unit/produccion/roles-base.test.ts
// (solo CI). Mismo patrón que rol-decretos.ts. No es una prueba (no termina en .test.ts).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const sql = readFileSync(fileURLToPath(new URL("../../../docker/migrador/privilegios.sql", import.meta.url)), "utf8").replace(/--.*$/gm, "");

/** ¿El texto trae `GRANT USAGE ON SCHEMA public TO <rol>;`? Para inv_lectura el USAGE del esquema sale de aquí (D-038 R1b, ALTO-1), no se da en bloque. */
export function daUsageDelEsquema(rol: RolReal, texto: string = sql): boolean {
  return new RegExp(`GRANT\\s+USAGE\\s+ON\\s+SCHEMA\\s+public\\s+TO\\s+${rol}\\s*;`).test(texto);
}

/** Qué rol real se emula y con qué rol predefinido (ninguno de estos trae privilegios de tablas; ningún otro archivo de integración los usa). */
const EMULADOS = {
  inv_app: "pg_use_reserved_connections",
  inv_lectura: "pg_checkpoint",
  inv_ia: "pg_stat_scan_tables",
  inv_precios: "pg_read_all_settings",
  inv_alertas: "pg_read_all_stats",
} as const;
export type RolReal = keyof typeof EMULADOS;

/** Los GRANT de tabla de un rol real, tal cual (columnas: solo nombres, comillas, comas y espacios). */
export function grantsDe(rol: RolReal): ReadonlyArray<{ privilegio: string; tabla: string }> {
  const re = new RegExp(`GRANT\\s+([A-Z]+\\s*(?:\\([A-Za-z0-9", ]*\\))?)\\s+ON\\s+TABLE\\s+public\\.([a-z_]+)\\s+TO\\s+${rol}\\s*;`, "g");
  return Object.freeze([...sql.matchAll(re)].map((m) => Object.freeze({ privilegio: m[1]!, tabla: m[2]! })));
}

/** Los GRANT del rol real sobre cualquier tabla MENOS los GRANT generales ON ALL (inv_app: SELECT de todas y USAGE de las secuencias, que se dan aparte). */
const SELECT_DE_APP = ["usuario"];

export interface RolEmulado {
  readonly rol: RolReal;
  readonly emulado: string;
  readonly cliente: PrismaClient;
  readonly usuario: () => Promise<string | undefined>;
  readonly soltar: () => Promise<void>;
}

async function revocar(db: PrismaClient, emulado: string): Promise<void> {
  const tablas = await db.$queryRaw<{ relname: string }[]>`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')`;
  for (const t of tablas) await db.$executeRawUnsafe(`REVOKE ALL ON TABLE public."${t.relname}" FROM ${emulado}`);
  await db.$executeRawUnsafe(`REVOKE USAGE ON SCHEMA public FROM ${emulado}`);
}

/** `textoSql`: solo para el control de mutación (privilegios.sql sin una línea); por defecto, el archivo real. */
export async function conRol(db: PrismaClient, rol: RolReal, textoSql?: string): Promise<RolEmulado> {
  const emulado = EMULADOS[rol];
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a dar permisos sobre «${base}»: solo bases *_test`);
  const propios = grantsDe(rol);
  if (propios.length === 0 && rol !== "inv_lectura" && rol !== "inv_app") throw new Error(`privilegios.sql no trae GRANT para ${rol}`);
  await revocar(db, emulado);
  let cliente: PrismaClient | null = null;
  try {
    // inv_lectura: el USAGE solo si el TEXTO de privilegios.sql lo da; los demás roles lo traen de crear-roles-prod.sql/.sh y se emulan como siempre.
    if (rol !== "inv_lectura" || daUsageDelEsquema(rol, textoSql)) await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${emulado}`);
    if (rol === "inv_app") {
      // inv_app: SELECT de las tablas (GRANT SELECT ON ALL TABLES) y USAGE de las secuencias; aquí las de simulacion_guardada y las que lee su disparador.
      for (const t of ["simulacion_guardada", ...SELECT_DE_APP]) await db.$executeRawUnsafe(`GRANT SELECT ON TABLE public.${t} TO ${emulado}`);
      await db.$executeRawUnsafe(`GRANT USAGE ON SEQUENCE public.simulacion_guardada_numero_seq TO ${emulado}`);
    }
    for (const g of propios) {
      if (rol === "inv_app" && g.tabla !== "simulacion_guardada") continue;
      await db.$executeRawUnsafe(`GRANT ${g.privilegio} ON TABLE public.${g.tabla} TO ${emulado}`);
    }
    // Control positivo de los servicios: lo suyo, y un SELECT de otra tabla (instrumento) que sí leen todos.
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.searchParams.set("connection_limit", "1");
    cliente = new PrismaClient({ datasourceUrl: url.toString() });
    await cliente.$executeRawUnsafe(`SET ROLE ${emulado}`);
  } catch (error) {
    await cliente?.$disconnect();
    await revocar(db, emulado);
    throw error;
  }
  const abierto = cliente;
  const usuario = async (): Promise<string | undefined> => (await abierto.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`)[0]?.u;
  const soltar = async (): Promise<void> => {
    await abierto.$disconnect();
    await revocar(db, emulado);
  };
  return Object.freeze({ rol, emulado, cliente: abierto, usuario, soltar });
}

export const conRolSimulaciones = (db: PrismaClient): Promise<RolEmulado> => conRol(db, "inv_app");
export const conRolLectura = (db: PrismaClient): Promise<RolEmulado> => conRol(db, "inv_lectura");
