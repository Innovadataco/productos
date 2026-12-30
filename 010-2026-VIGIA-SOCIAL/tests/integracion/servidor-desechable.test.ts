/**
 * Las claves de omisión son públicas: antes de ponerlas, preparar-base pregunta al servidor si es desechable. Un túnel
 * a otro servidor también es «localhost». Se prueba el script real contra la base local, que sí cumple, y contra el
 * mismo servidor con una base ajena o entrando con otro usuario de sesión. Todo lo creado se borra.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { conectar, urlDe } from "./apoyo/conexiones";

const PLAZO_MS = 12 * 1e4;
const RAIZ = fileURLToPath(new URL("../..", import.meta.url));
const PROPIA = "vigia_desechable_comprobacion";
const AJENA = "ajena_inventada";
const INTRUSO = "intruso_inventado";

async function comoArranque(sentencias: string[]): Promise<void> {
  const arranque = conectar("ARRANQUE");
  try {
    for (const sentencia of sentencias) await arranque.$executeRawUnsafe(sentencia);
  } finally {
    await arranque.$disconnect();
  }
}

const borrar = [
  `DROP DATABASE IF EXISTS "${PROPIA}" WITH (FORCE)`,
  `DROP DATABASE IF EXISTS "${AJENA}" WITH (FORCE)`,
  `DROP ROLE IF EXISTS ${INTRUSO}`,
];

beforeAll(async () => {
  await comoArranque([...borrar, `CREATE DATABASE "${PROPIA}"`]);
}, PLAZO_MS);

afterAll(async () => {
  await comoArranque(borrar);
}, PLAZO_MS);

function preparar(acceso?: { usuario: string; clave: string }) {
  const url = new URL(urlDe("ARRANQUE"));
  url.pathname = `/${PROPIA}`;
  if (acceso) Object.assign(url, { username: acceso.usuario, password: acceso.clave });
  const r = spawnSync(process.execPath, ["scripts/preparar-base.mjs"], {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: PLAZO_MS,
    env: { ...process.env, VIGIA_URL_PREPARAR: url.toString(), VIGIA_ENTORNO: "desarrollo" },
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

describe("claves de omisión solo en un servidor desechable", () => {
  test("en el servidor local, que solo tiene bases propias, prepara", () => {
    const { codigo, salida } = preparar();
    expect(salida).toContain("preparada");
    expect(codigo).toBe(0);
  }, PLAZO_MS);

  test("con una base ajena en el servidor, se niega sin tocar nada", async () => {
    await comoArranque([`CREATE DATABASE "${AJENA}"`]);
    try {
      const { codigo, salida } = preparar();
      expect(salida).toMatch(/bases ajenas/);
      expect(salida).toMatch(/No se toca la base/);
      expect(codigo).toBe(1);
    } finally {
      await comoArranque([`DROP DATABASE "${AJENA}" WITH (FORCE)`]);
    }
  }, PLAZO_MS);

  test("se mira session_user: asumir el usuario de arranque no basta", async () => {
    const arranque = new URL(urlDe("ARRANQUE")).username;
    await comoArranque([
      `CREATE ROLE ${INTRUSO} LOGIN PASSWORD 'clave-inventada'`,
      `GRANT ${arranque} TO ${INTRUSO}`,
      `ALTER ROLE ${INTRUSO} SET role = '${arranque}'`,
    ]);
    const { codigo, salida } = preparar({ usuario: INTRUSO, clave: "clave-inventada" });
    await comoArranque([`DROP ROLE ${INTRUSO}`]);
    expect(salida).toMatch(/usuario de arranque desechable/);
    expect(codigo).toBe(1);
  }, PLAZO_MS);
});
