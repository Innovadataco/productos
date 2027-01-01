/** El pase de lectura: lo que la web le presenta a la base en vez de decir quién es y de qué cliente. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { huellaDeToken, nuevoToken, paseDeHuella, paseDeToken, PREFIJO_DEL_PASE } from "@/sesion/token";

const MIGRACION = readFileSync(
  fileURLToPath(new URL("../../../prisma/migrations/0059_cliente_activo_por_sesion/migration.sql", import.meta.url)),
  "utf8",
);

describe("el pase", () => {
  test("es el sha256 del prefijo propio y la huella, en 64 hexadecimales en minúscula", () => {
    const huella = Buffer.alloc(32, 7);
    const esperado = createHash("sha256").update(Buffer.concat([Buffer.from("vs010|pase|"), huella])).digest("hex");

    expect(paseDeHuella(huella)).toBe(esperado);
    expect(esperado).toMatch(/^[0-9a-f]{64}$/);
  });

  test("no es el token ni la huella, y de un token sale el de su huella", () => {
    const token = nuevoToken();
    const huella = huellaDeToken(token)!;

    expect(paseDeToken(token)).toBe(paseDeHuella(huella));
    expect(paseDeToken(token)).not.toBe(huella.toString("hex"));
    expect(paseDeToken(token)).not.toContain(token);
  });

  test("un token mal formado no tiene pase", () => {
    expect(paseDeToken("mal formado")).toBeNull();
    expect(paseDeToken("")).toBeNull();
  });

  test("la base usa el mismo prefijo, como bytea literal, en el índice y en la función que resuelve el pase", () => {
    const literal = `pg_catalog.sha256('\\x${PREFIJO_DEL_PASE.toString("hex")}'::bytea || `;

    expect(MIGRACION.split(literal)).toHaveLength(3);
    expect(MIGRACION).toContain(`ON sesion ((${literal}huella)))`);
    expect(MIGRACION).toContain(`${literal}s.huella) = pg_catalog.decode(v_pase, 'hex')`);
    // Ningún otro cálculo de sha256 con un prefijo distinto.
    expect(MIGRACION.match(/sha256\('/g)).toHaveLength(2);
  });
});
