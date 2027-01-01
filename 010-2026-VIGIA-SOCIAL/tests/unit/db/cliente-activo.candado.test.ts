/** Lo que se puede exigir sin base de la migración del cliente activo y de sus permisos. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const leer = (ruta: string): string => readFileSync(fileURLToPath(new URL(`../../../${ruta}`, import.meta.url)), "utf8");
const sinComentarios = (sql: string): string => sql.replace(/--.*$/gm, "");

const MIGRACION = sinComentarios(leer("prisma/migrations/0059_cliente_activo_por_sesion/migration.sql"));
const PRIVILEGIOS = sinComentarios(leer("prisma/privilegios.sql")).replace(/\s+/g, " ");

describe("la migración", () => {
  test("crea el índice con tope de espera y después de las funciones, para tener la tabla tomada lo menos posible", () => {
    const tope = MIGRACION.indexOf("SET LOCAL lock_timeout");
    const indice = MIGRACION.indexOf("CREATE UNIQUE INDEX");

    expect(tope).toBeGreaterThan(MIGRACION.lastIndexOf("CREATE OR REPLACE FUNCTION"));
    expect(indice).toBeGreaterThan(tope);
  });

  test("la función que resuelve el pase no la ejecuta nadie más", () => {
    expect(MIGRACION).toContain("REVOKE ALL ON FUNCTION vs010_sesion_del_pase() FROM PUBLIC;");
    expect(MIGRACION).not.toMatch(/GRANT/);
    expect(PRIVILEGIOS).not.toContain("vs010_sesion_del_pase");
  });

  test("las tres funciones fijan su search_path, son STABLE y las tres corren como su dueño", () => {
    expect(MIGRACION.match(/STABLE SECURITY DEFINER\s+SET search_path = pg_catalog, pg_temp/g)).toHaveLength(3);
  });

  test("no reescribe políticas", () => {
    expect(MIGRACION).not.toMatch(/POLICY/);
  });
});

describe("la web no lee el texto de las publicaciones", () => {
  test("de publicacion solo tiene estas columnas", () => {
    expect(PRIVILEGIOS).toContain(
      "GRANT SELECT (id, cliente_id, origen, autor_x_id, creada_en, leida_en, vence_en) ON TABLE publicacion TO vs010_app;",
    );
    const enteras = [...PRIVILEGIOS.matchAll(/GRANT SELECT ON TABLE ([^;]*?) TO ([^;]*);/g)].filter(
      ([, tablas, roles]) => /\bpublicacion\b/.test(tablas!) && roles!.includes("vs010_app"),
    );
    expect(enteras).toEqual([]);
  });
});
