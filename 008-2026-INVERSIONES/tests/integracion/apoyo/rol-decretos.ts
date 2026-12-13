// Lo que inv_app puede hacer con los decretos (D1) en la base de PRUEBAS (Mac y CI), sin crear roles: son globales del clúster
// y el del Mac tiene la base de trabajo. Un rol predefinido sin privilegios de tablas recibe EXACTAMENTE los GRANT que
// docker/migrador/privilegios.sql le da a inv_app sobre las cuatro tablas del camino único (leídos del archivo, sin comentarios),
// más el SELECT de las tablas que lee (como el SELECT general de inv_app), y un cliente de UNA conexión hace SET ROLE. La prueba
// con el rol real y el archivo entero es tests/unit/produccion/roles-base.test.ts (solo CI). No es una prueba (no termina en .test.ts).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { PERMISOS_APP_DECRETOS } from "../../unit/produccion/permisos-decretos";

const sql = readFileSync(fileURLToPath(new URL("../../../docker/migrador/privilegios.sql", import.meta.url)), "utf8").replace(/--.*$/gm, "");
const TABLAS = ["carga_archivo", "fila_fuente", "fila_de_carga", "dividendo_decretado"];
/** Lo que lee el camino único además de lo que escribe (inv_app lee todo por su SELECT general). */
const SOLO_LECTURA = ["instrumento", "usuario"];

/** Los GRANT de inv_app sobre las cuatro tablas, tal cual (columnas: solo nombres, comillas, comas y espacios). */
export const GRANTS_DECRETOS = Object.freeze(
  [...sql.matchAll(/GRANT\s+([A-Z]+\s*(?:\([A-Za-z0-9", ]*\))?)\s+ON\s+TABLE\s+public\.([a-z_]+)\s+TO\s+inv_app\s*;/g)]
    .filter((m) => TABLAS.includes(m[2]!))
    .map((m) => Object.freeze({ privilegio: m[1]!, tabla: m[2]! })),
);

const ROL = "pg_use_reserved_connections";

export interface RolDecretos {
  readonly cliente: PrismaClient;
  readonly usuario: () => Promise<string | undefined>;
  readonly soltar: () => Promise<void>;
}

async function revocar(db: PrismaClient): Promise<void> {
  for (const t of [...TABLAS, ...SOLO_LECTURA]) await db.$executeRawUnsafe(`REVOKE ALL ON TABLE public.${t} FROM ${ROL}`);
  await db.$executeRawUnsafe(`REVOKE USAGE ON SCHEMA public FROM ${ROL}`);
}

export async function conRolDecretos(db: PrismaClient): Promise<RolDecretos> {
  if (GRANTS_DECRETOS.length !== PERMISOS_APP_DECRETOS.length) throw new Error(`Se leyeron ${GRANTS_DECRETOS.length} GRANT de decretos en privilegios.sql; la lista única tiene ${PERMISOS_APP_DECRETOS.length}`);
  const base = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a dar permisos sobre «${base}»: solo bases *_test`);
  await revocar(db);
  let cliente: PrismaClient | null = null;
  try {
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${ROL}`);
    for (const t of SOLO_LECTURA) await db.$executeRawUnsafe(`GRANT SELECT ON TABLE public.${t} TO ${ROL}`);
    for (const t of TABLAS) await db.$executeRawUnsafe(`GRANT SELECT ON TABLE public.${t} TO ${ROL}`);
    for (const g of GRANTS_DECRETOS) await db.$executeRawUnsafe(`GRANT ${g.privilegio} ON TABLE public.${g.tabla} TO ${ROL}`);
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.searchParams.set("connection_limit", "1");
    cliente = new PrismaClient({ datasourceUrl: url.toString() });
    await cliente.$executeRawUnsafe(`SET ROLE ${ROL}`);
  } catch (error) {
    await cliente?.$disconnect();
    await revocar(db);
    throw error;
  }
  const abierto = cliente;
  const usuario = async (): Promise<string | undefined> => (await abierto.$queryRaw<{ u: string }[]>`SELECT current_user::text AS u`)[0]?.u;
  const soltar = async (): Promise<void> => {
    await abierto.$disconnect();
    await revocar(db);
  };
  return Object.freeze({ cliente: abierto, usuario, soltar });
}
