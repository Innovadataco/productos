/**
 * Volver a preparar la base deja a los roles de 010 sin ajustes ni membresías heredados: un rol puede dejarse ajustes
 * persistentes (del servidor o de una base), y lo que se le revoca se dice. Corre scripts/preparar-base.mjs de verdad.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { prepararBase, ROLES } from "../../scripts/preparar-base.mjs";
import { conectar, urlDe, type Rol } from "./apoyo/conexiones";

const PLAZO_MS = 120_000;
const DE_ROL: Record<string, Rol> = {
  vs010_migrador: "MIGRADOR",
  vs010_app: "APP",
  vs010_agente: "AGENTE",
  vs010_ingreso: "INGRESO",
};

let arranque: PrismaClient;
let base: string;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
  base = new URL(urlDe("ARRANQUE")).pathname.slice(1);
});

afterAll(async () => {
  await arranque?.$disconnect();
});

const preparar = () =>
  prepararBase({
    url: new URL(urlDe("ARRANQUE")),
    nombre: base,
    claves: new Map(ROLES.map(({ rol }) => [rol, decodeURIComponent(new URL(urlDe(DE_ROL[rol]!)).password)])),
  });

const ajustes = () =>
  arranque.$queryRaw<Array<{ rol: string; base: string; ajustes: string[] }>>`
    SELECT r.rolname::text AS rol, coalesce(d.datname::text, '') AS base,
           (SELECT array_agg(c ORDER BY c) FROM unnest(s.setconfig) AS c) AS ajustes
    FROM pg_db_role_setting AS s
    JOIN pg_roles AS r ON r.oid = s.setrole
    LEFT JOIN pg_database AS d ON d.oid = s.setdatabase
    WHERE r.rolname LIKE 'vs010\\_%'
    ORDER BY 1, 2`;

// Lo único que un rol de 010 tiene que tener: sus tres plazos, para todo el servidor. Se exige el estado exacto y no
// «como antes»: los ajustes de rol sobreviven a recrear la base, y uno heredado pasaría por limpio.
const soloPlazos = (rol: string, sentencia: string, candado: string, quieta: string) => ({
  rol,
  base: "",
  ajustes: [
    `idle_in_transaction_session_timeout=${quieta}`,
    `lock_timeout=${candado}`,
    `statement_timeout=${sentencia}`,
  ],
});
const LIMPIOS = [
  soloPlazos("vs010_agente", "30s", "5s", "60s"),
  soloPlazos("vs010_app", "15s", "5s", "30s"),
  soloPlazos("vs010_ingreso", "15s", "5s", "30s"),
  soloPlazos("vs010_migrador", "5min", "10s", "60s"),
];

/** Si la prueba falla a medias, lo sembrado no puede quedar en el servidor para las corridas siguientes. */
async function quitarLoSembrado(): Promise<void> {
  for (const sentencia of [
    "ALTER ROLE vs010_app RESET default_transaction_isolation",
    `ALTER ROLE vs010_app IN DATABASE "${base}" RESET ALL`,
    `ALTER ROLE vs010_ingreso IN DATABASE "${base}" RESET ALL`,
    "REVOKE vs010_app FROM vs010_ingreso",
  ]) {
    await arranque.$executeRawUnsafe(sentencia);
  }
}

describe("preparar la base de nuevo", () => {
  test("borra los ajustes que un rol se haya dejado y revoca sus membresías, diciéndolo", async () => {
    const avisos = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await arranque.$executeRawUnsafe("ALTER ROLE vs010_app SET default_transaction_isolation = 'repeatable read'");
      await arranque.$executeRawUnsafe(`ALTER ROLE vs010_app IN DATABASE "${base}" SET statement_timeout = '0'`);
      await arranque.$executeRawUnsafe(`ALTER ROLE vs010_ingreso IN DATABASE "${base}" SET work_mem = '1GB'`);
      await arranque.$executeRawUnsafe("GRANT vs010_app TO vs010_ingreso");
      expect(await ajustes()).not.toEqual(LIMPIOS);

      await preparar();

      expect(await ajustes()).toEqual(LIMPIOS);
      expect(avisos.mock.calls.flat().join("\n")).toContain("vs010_app de vs010_ingreso");
    } finally {
      avisos.mockRestore();
      await quitarLoSembrado();
    }
  }, PLAZO_MS);
});
