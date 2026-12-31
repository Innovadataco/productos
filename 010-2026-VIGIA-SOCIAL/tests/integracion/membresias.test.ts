/**
 * Volver a preparar la base deja a los cuatro roles sin membresías, en los dos sentidos: con una heredada,
 * `vs010_ingreso` podría hacer `SET ROLE vs010_app`. Se siembran en el servidor, se corre el script real contra una
 * base propia y todo lo sembrado se borra, también si la prueba falla. Los roles ajenos son inventados.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { conectar, urlDe } from "./apoyo/conexiones";

const PLAZO_MS = 12 * 1e4;
const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const PROPIA = "vigia_membresias_comprobacion";
const DE_010 = ["vs010_migrador", "vs010_app", "vs010_agente", "vs010_ingreso"];
// Con comillas, espacio y mayúsculas: solo se puede revocar si el identificador va bien escapado.
const RARO = `"Ajeno ""raro"" inventado"`;
const AJENOS = [RARO, "ajeno_inventado", "tercero_inventado"];

let arranque: PrismaClient;

type Membresia = { rol: string; miembro: string; concedio: string };

/** Las membresías en las que aparece alguno de los cuatro roles, de un lado o del otro. */
const membresias = () =>
  arranque.$queryRawUnsafe<Membresia[]>(
    `SELECT r.rolname::text AS rol, m.rolname::text AS miembro, g.rolname::text AS concedio
     FROM pg_auth_members a JOIN pg_roles r ON r.oid = a.roleid JOIN pg_roles m ON m.oid = a.member
          JOIN pg_roles g ON g.oid = a.grantor
     WHERE r.rolname IN (${DE_010.map((n) => `'${n}'`).join(",")})
        OR m.rolname IN (${DE_010.map((n) => `'${n}'`).join(",")})
     ORDER BY 1, 2, 3`,
  );

async function sql(sentencias: string[]): Promise<void> {
  for (const sentencia of sentencias) await arranque.$executeRawUnsafe(sentencia);
}

/** No usa el código que se prueba: revoca a mano cada cosa sembrada y borra los roles inventados. */
async function limpiar(): Promise<void> {
  await sql([
    "REVOKE vs010_app FROM vs010_ingreso CASCADE",
    `DROP DATABASE IF EXISTS "${PROPIA}" WITH (FORCE)`,
  ]);
  const existentes = await arranque.$queryRaw<Array<{ nombre: string }>>`
    SELECT format('%I', rolname) AS nombre FROM pg_roles WHERE rolname LIKE '%inventado'`;
  const hay = new Set(existentes.map((f) => f.nombre));
  if (hay.has(RARO)) await sql([`REVOKE ${RARO} FROM vs010_app CASCADE`, `REVOKE vs010_migrador FROM ${RARO} CASCADE`]);
  if (hay.has("ajeno_inventado")) await sql(["REVOKE vs010_agente FROM ajeno_inventado CASCADE"]);
  for (const rol of AJENOS) if (hay.has(rol)) await sql([`DROP ROLE ${rol}`]);
}

function preparar(): { codigo: number | null; salida: string } {
  const url = new URL(urlDe("ARRANQUE"));
  url.pathname = `/${PROPIA}`;
  const r = spawnSync(process.execPath, ["scripts/preparar-base.mjs"], {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: PLAZO_MS,
    env: { ...process.env, VIGIA_URL_PREPARAR: url.toString(), VIGIA_ENTORNO: "desarrollo" },
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

/** Lo que pasa al asumir otro rol desde la conexión real del ingreso. */
async function asumir(rol: string): Promise<string> {
  const ingreso = conectar("INGRESO", 1);
  try {
    await ingreso.$transaction((tx) => tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`));
    return "";
  } catch (error) {
    return String(error);
  } finally {
    await ingreso.$disconnect();
  }
}

beforeAll(async () => {
  arranque = conectar("ARRANQUE");
  await limpiar();
  await sql([`CREATE DATABASE "${PROPIA}"`]);
}, PLAZO_MS);

afterAll(async () => {
  if (!arranque) return;
  try {
    await limpiar();
  } finally {
    await arranque.$disconnect();
  }
}, PLAZO_MS);

describe("membresías de los cuatro roles", () => {
  test("preparar las revoca todas: en los dos sentidos, con opciones y con quien las concedió", async () => {
    await sql([
      ...AJENOS.map((rol) => `CREATE ROLE ${rol}`),
      "GRANT vs010_app TO vs010_ingreso WITH INHERIT FALSE, SET TRUE",
      // Uno de 010 es miembro de un ajeno, y un ajeno es miembro de uno de 010.
      `GRANT ${RARO} TO vs010_app WITH ADMIN OPTION`,
      `GRANT vs010_migrador TO ${RARO} WITH INHERIT TRUE, SET FALSE`,
      // Concedida por un ajeno: depende de su ADMIN OPTION y queda anotada a su nombre.
      "GRANT vs010_agente TO ajeno_inventado WITH ADMIN OPTION",
      "GRANT vs010_agente TO tercero_inventado GRANTED BY ajeno_inventado",
    ]);
    expect(await membresias()).toHaveLength(5);
    expect((await membresias()).map((m) => m.concedio)).toContain("ajeno_inventado");
    expect(await asumir("vs010_app")).toBe("");

    const { codigo, salida } = preparar();

    expect(salida).toContain("preparada");
    expect(codigo).toBe(0);
    expect(await membresias()).toEqual([]);
    expect(await asumir("vs010_app")).toMatch(/permission denied to set role/);
  }, PLAZO_MS);
});
